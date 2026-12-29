/**
 * Host half of the Session delete bundle: a same-origin authenticated route
 * that permanently removes one Session through DSH's Workspace registry, plus
 * a compatibility release for Agent handles that DSH 0.4.0-rc.1's Session
 * controller keeps without disposing.
 */
import { access, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { installAgentHandleTracker } from './agents.js'
import { DeleteError, DELETE_MARKER, deletionIncludesSession, parseDeleteRequest, sessionDirectory } from './session-path.js'

/** Services the delete endpoint, legacy-marker cleanup, and list bridge need. */
export const inject = ['webServer', 'workspaceRegistry', 'sessionPersistence', 'agents']

/** Exact same-origin endpoint the Client half calls. */
const ROUTE_PATH = '/__jackie/session-delete'

/** Body cap for the delete request. */
const MAX_BODY_BYTES = 4096

/**
 * Install the delete route and keep the API Session list in sync with
 * permanent deletions.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host plugin context.
 */
export async function apply(ctx) {
  const tracker = installAgentHandleTracker(ctx.agents, ctx.logger)
  ctx.effect(() => tracker.restore, 'session-delete: Agent handle release')
  ctx.on('agent/disposed', ({ agent }) => { tracker.forget(agent) })
  const activeDeletions = new Set()
  // DSH 0.4.0-rc.1's Session controller keeps the write lock of idle Agents it
  // resumed. Release only the handles of the deletion this plugin started.
  ctx.on('workspace/session-stop', async ({ sessionIds } = {}) => {
    if (!Array.isArray(sessionIds) || !sessionIds.some(id => activeDeletions.has(id))) return
    await tracker.release(sessionIds)
  })

  // Cold Sessions have no session/disposed event; DSH announces their
  // permanent deletion on the Workspace registry instead.
  ctx.on('workspace/session-deleted', ({ sessionIds }) => {
    if (!Array.isArray(sessionIds)) return
    for (const sessionId of sessionIds) ctx.emit('api-session/removed', sessionId)
  })

  await cleanupLegacyMarkers(ctx)
  const inFlight = new Set()

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: ROUTE_PATH,
    auth: 'required',
    handler: async (req, res) => {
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
        const deleted = await deleteSession(ctx, target.sessionId, target.currentSessionId, activeDeletions)
        send(res, 200, { ok: true, deleted })
      } catch (error) {
        sendError(res, error)
      } finally {
        inFlight.delete(target.sessionId)
      }
    },
  }), 'session-delete: delete route')
}

/**
 * Permanently delete one Session through DSH's Workspace registry. The
 * registry stops and releases live holders, removes the stored history, and
 * also deletes the Session's subagent and side-conversation descendants.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host context.
 * @param {string} sessionId - target Session.
 * @param {string} currentSessionId - caller's current Session.
 * @param {Set<string>} activeDeletions - deletions currently inside the official flow.
 * @returns {Promise<readonly string[]>} deleted Session ids, root first.
 */
async function deleteSession(ctx, sessionId, currentSessionId, activeDeletions) {
  if (await deletionTouchesCurrent(ctx, sessionId, currentSessionId)) {
    throw new DeleteError('不能删除当前正在查看的会话，或包含它的会话', 409)
  }
  activeDeletions.add(sessionId)
  try {
    const deleted = await ctx.workspaceRegistry.deleteSession(sessionId)
    return Array.isArray(deleted) ? deleted : []
  } catch (error) {
    throw deletionError(error)
  } finally {
    activeDeletions.delete(sessionId)
  }
}

/**
 * Whether the deletion set of `rootId` includes the Session the user is
 * viewing. The registry does not expose its deletion-set helper, so read the
 * known headers and apply the same documented child rule.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host context.
 * @param {string} rootId - Session the delete request targets.
 * @param {string} currentId - Session the user is currently viewing.
 * @returns {Promise<boolean>} whether the current Session would be deleted too.
 */
async function deletionTouchesCurrent(ctx, rootId, currentId) {
  if (rootId === currentId) return true
  const headers = []
  try {
    for (const snapshot of await ctx.sessionPersistence.list()) headers.push(snapshot.header)
  } catch (error) {
    ctx.logger.warn('session-delete: listing stored Sessions for the current-Session guard failed: %s', String(error))
  }
  try {
    for (const session of ctx.get('sessions')?.list() ?? []) headers.push(session.header)
  } catch {}
  return deletionIncludesSession(rootId, currentId, headers)
}

/**
 * Map a Workspace registry deletion failure to the route's HTTP status.
 * Class identity cannot be shared across plugin bundles, so the error name
 * decides.
 * @param {unknown} error - failure from `workspaceRegistry.deleteSession()`.
 * @returns {DeleteError} user-facing failure.
 */
function deletionError(error) {
  const name = error !== null && typeof error === 'object' ? error.name : undefined
  switch (name) {
    case 'WorkspaceUnknownSessionError':
      return new DeleteError('会话不存在', 404)
    case 'WorkspaceSessionDeleteOriginError':
      return new DeleteError('子代理会话只能随创建它的会话一起删除', 409)
    case 'WorkspaceSessionDeleteUnsupportedError':
      return new DeleteError('当前会话存储后端不支持永久删除', 409)
    case 'WorkspaceSessionReleaseTimeoutError':
      return new DeleteError('会话仍在停止中，请稍后重试', 409)
    case 'SessionAlreadyOwnedError':
      return new DeleteError('会话仍被占用，无法删除。请关闭其他打开它的 DSH 进程；如果只有当前 DSH，请在重启后再删除', 409)
    case 'WorkspaceSessionDeleteFailedError':
      return new DeleteError('删除未完成，部分会话可能仍然存在', 500)
    default:
      return new DeleteError('删除失败，请稍后重试', 500)
  }
}

/**
 * Finish a cancellation that older plugin versions deferred with a marker
 * file. An archived Session is deleted through the same official API; an
 * unarchived one only loses its marker.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host context.
 */
async function cleanupLegacyMarkers(ctx) {
  let snapshots
  try {
    snapshots = await ctx.sessionPersistence.list()
  } catch (error) {
    ctx.logger.warn('session-delete: legacy marker listing failed: %s', String(error))
    return
  }
  for (const snapshot of snapshots) {
    const id = snapshot?.header?.id
    let directory
    try {
      directory = sessionDirectory(snapshot)
    } catch {
      continue
    }
    const marker = join(directory, DELETE_MARKER)
    if (!(await exists(marker))) continue
    try {
      if (!ctx.workspaceRegistry.archivedSessionIds.includes(id)) {
        await rm(marker, { force: true })
        continue
      }
      await ctx.workspaceRegistry.deleteSession(id)
      ctx.logger.info('session-delete: migrated queued deletion of Session "%s"', id)
    } catch (error) {
      ctx.logger.warn('session-delete: migrating queued deletion of "%s" failed: %s', id, String(error))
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
