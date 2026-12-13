/**
 * Host half of the Session delete bundle: a same-origin authenticated route
 * that permanently removes one Session's JSONL directory, with a restart-time
 * cleanup path for Sessions whose Agent is still resident.
 */
import { access, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DeleteError, DELETE_MARKER, parseDeleteRequest, sessionDirectory } from './session-path.js'

/** Services the delete endpoint and startup cleanup need. */
export const inject = ['agents', 'connection', 'sessionPersistence', 'webServer', 'workspaceRegistry']

/** Exact same-origin endpoint the Client half calls. */
const ROUTE_PATH = '/__jackie/session-delete'

/** Body cap for the delete request. */
const MAX_BODY_BYTES = 4096

/**
 * Install startup cleanup and the delete route.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host plugin context.
 */
export async function apply(ctx) {
  await cleanupQueuedDeletions(ctx)
  const inFlight = new Set()

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: ROUTE_PATH,
    auth: 'required',
    handler: async (req, res, peer) => {
      // DSH 0.3+ authenticates the route before dispatch and passes the Peer
      // here; calling connection.admit() with the IncomingMessage would throw.
      // Older carriers pass no Peer, so keep the legacy self-admission path.
      if (peer === undefined) {
        try {
          const admission = ctx.connection.admit(req)
          if ('rejection' in admission) {
            res.writeHead(admission.rejection)
            res.end(admission.rejection === 401 ? 'unauthorized' : 'forbidden')
            return
          }
        } catch {
          res.writeHead(401, { 'cache-control': 'no-store' })
          res.end('unauthorized')
          return
        }
      }
      if (req.method !== 'POST') {
        send(res, 405, { ok: false, error: 'method not allowed' })
        return
      }
      let target
      try {
        target = parseDeleteRequest(await readJson(req))
      } catch (error) {
        sendError(res, error)
        return
      }

      if (inFlight.has(target.sessionId)) {
        send(res, 409, { ok: false, error: '该会话正在删除中' })
        return
      }
      inFlight.add(target.sessionId)
      try {
        const result = await deleteSession(ctx, target.sessionId, target.currentSessionId)
        send(res, 200, { ok: true, ...result })
      } catch (error) {
        sendError(res, error)
      } finally {
        inFlight.delete(target.sessionId)
      }
    },
  }), 'session-delete: delete route')
}

/**
 * Permanently delete one Session, or queue its directory cleanup when its Agent
 * is still resident (DSH exposes no public disposer from a plugin).
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host context.
 * @param {string} sessionId - target Session.
 * @param {string} currentSessionId - caller's current Session.
 * @returns {Promise<{ deferred: boolean }>} whether disk cleanup was deferred.
 */
async function deleteSession(ctx, sessionId, currentSessionId) {
  if (sessionId === currentSessionId) {
    throw new DeleteError('不能删除当前正在查看的会话', 409)
  }
  const snapshot = await ctx.sessionPersistence.stat(sessionId)
  if (snapshot === undefined) {
    throw new DeleteError('会话不存在', 404)
  }
  const directory = sessionDirectory(snapshot)

  // Archive first: it stops reported activity and runs worktree cleanup, and
  // the durable archive set blocks later model steps.
  await ctx.workspaceRegistry.archiveSession(sessionId, { stopActivity: true })

  if (ctx.agents.get(sessionId) !== undefined) {
    await stopActivity(ctx, sessionId)
    return deferDeletion(ctx, sessionId, directory)
  }

  // Re-check immediately before rm: a Client could have opened the Session
  // while archive was settling.
  if (ctx.agents.get(sessionId) !== undefined) {
    await stopActivity(ctx, sessionId)
    return deferDeletion(ctx, sessionId, directory)
  }

  await rm(directory, { recursive: true, force: true })
  await ctx.workspaceRegistry.unarchiveSession(sessionId)
  ctx.emit('api-session/removed', sessionId)
  return { deferred: false }
}

/**
 * Stop every archived Session activity family through its registered providers.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host context.
 * @param {string} sessionId - target Session.
 */
async function stopActivity(ctx, sessionId) {
  try {
    await ctx.parallel('workspace/session-stop', { sessionId })
  } catch (error) {
    ctx.logger.warn('session-delete: stopping "%s" failed: %s', sessionId, String(error))
  }
}

/**
 * Keep the Session archived and write a marker the next startup consumes.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host context.
 * @param {string} sessionId - target Session.
 * @param {string} directory - materialized Session directory.
 * @returns {Promise<{ deferred: true }>} deferred deletion result.
 */
async function deferDeletion(ctx, sessionId, directory) {
  await writeFile(join(directory, DELETE_MARKER), `${Date.now()}\n`, 'utf8')
  ctx.emit('api-session/removed', sessionId)
  return { deferred: true }
}

/**
 * Delete Session directories whose previous request deferred cleanup. If the
 * Session was unarchived in the meantime, keep it and only clear the marker.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host context.
 */
async function cleanupQueuedDeletions(ctx) {
  let snapshots
  try {
    snapshots = await ctx.sessionPersistence.list()
  } catch (error) {
    ctx.logger.warn('session-delete: startup persistence listing failed: %s', String(error))
    return
  }
  for (const snapshot of snapshots) {
    const id = snapshot.header.id
    let directory
    try {
      directory = sessionDirectory(snapshot)
    } catch {
      continue
    }
    if (!(await exists(join(directory, DELETE_MARKER)))) continue
    try {
      if (!ctx.workspaceRegistry.archivedSessionIds.includes(id)) {
        await rm(join(directory, DELETE_MARKER), { force: true })
        continue
      }
      await rm(directory, { recursive: true, force: true })
      await ctx.workspaceRegistry.unarchiveSession(id)
      ctx.emit('api-session/removed', id)
      ctx.logger.info('session-delete: removed queued Session "%s"', id)
    } catch (error) {
      ctx.logger.warn('session-delete: queued cleanup for "%s" failed: %s', id, String(error))
    }
  }
}

/** @param {string} path - path to probe. @returns {Promise<boolean>} existence. */
async function exists(path) {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

/**
 * Read one small JSON request body.
 * @param {import('node:http').IncomingMessage} req - request stream.
 * @returns {Promise<unknown>} parsed JSON body.
 */
async function readJson(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) throw new DeleteError('请求体过大', 413)
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new DeleteError('请求体不是合法 JSON', 400)
  }
}

/**
 * Write one JSON response.
 * @param {import('node:http').ServerResponse} res - response.
 * @param {number} status - HTTP status.
 * @param {unknown} payload - JSON payload.
 */
function send(res, status, payload) {
  res.writeHead(status, {
    'cache-control': 'no-store',
    'content-type': 'application/json; charset=utf-8',
  })
  res.end(JSON.stringify(payload))
}

/**
 * Map a failure to a JSON response without leaking internals.
 * @param {import('node:http').ServerResponse} res - response.
 * @param {unknown} error - failure.
 */
function sendError(res, error) {
  if (error instanceof DeleteError) {
    send(res, error.status, { ok: false, error: error.message })
    return
  }
  send(res, 500, { ok: false, error: '删除失败，请稍后重试' })
}
