import assert from 'node:assert/strict'
import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { test } from 'node:test'
import { apply, inject } from '../index.js'
import { DELETE_MARKER } from '../session-path.js'

function createHarness({ deleteSession = async () => [], archivedSessionIds = [], snapshots = [] } = {}) {
  const listeners = new Map()
  const events = []
  const calls = []
  let route
  let parallelCalls = 0
  const ctx = {
    webServer: {
      register(value) {
        route = value
        return () => {}
      },
    },
    workspaceRegistry: {
      archivedSessionIds,
      async deleteSession(id) {
        calls.push(id)
        return deleteSession(id)
      },
    },
    sessionPersistence: { list: async () => snapshots },
    logger: { warn() {}, info() {} },
    get() { return undefined },
    effect(fn) { return fn() },
    on(event, listener) {
      listeners.set(event, listener)
      return () => {}
    },
    emit(event, ...args) { events.push([event, ...args]) },
    parallel() {
      parallelCalls += 1
      throw new Error('unexpected workspace/session-stop dispatch')
    },
  }
  return {
    ctx,
    getRoute: () => route,
    listeners,
    events,
    calls,
    getParallelCalls: () => parallelCalls,
  }
}

function request(body) {
  const req = Readable.from([Buffer.from(JSON.stringify(body))])
  req.method = 'POST'
  return req
}

function response() {
  let status
  let body
  return {
    res: {
      writeHead(value) { status = value },
      end(value) { body = value },
    },
    read() {
      return { status, payload: JSON.parse(body) }
    },
  }
}

test('host injects only the DSH 0.4 deletion services', () => {
  assert.deepEqual(inject, ['webServer', 'workspaceRegistry', 'sessionPersistence'])
})

test('delete route uses workspaceRegistry.deleteSession and returns all deleted ids', async () => {
  const harness = createHarness({ deleteSession: async () => ['session-1', 'child-1'] })
  await apply(harness.ctx)
  const route = harness.getRoute()
  assert.equal(route.auth, 'required')
  const out = response()
  await route.handler(request({ sessionId: 'session-1', currentSessionId: 'session-2' }), out.res)
  assert.deepEqual(harness.calls, ['session-1'])
  assert.equal(harness.getParallelCalls(), 0)
  assert.deepEqual(out.read(), {
    status: 200,
    payload: { ok: true, deleted: ['session-1', 'child-1'] },
  })
})

test('delete route rejects the current Session without calling the registry', async () => {
  const harness = createHarness()
  await apply(harness.ctx)
  const out = response()
  await harness.getRoute().handler(
    request({ sessionId: 'session-1', currentSessionId: 'session-1' }),
    out.res,
  )
  assert.deepEqual(harness.calls, [])
  assert.equal(out.read().status, 409)
  assert.equal(out.read().payload.ok, false)
})

test('delete route rejects a root whose deletion set includes the current subagent', async () => {
  const snapshots = [
    { header: { id: 'root' } },
    { header: { id: 'child', parentSession: 'root', origin: 'subagent' } },
  ]
  const harness = createHarness({ snapshots })
  await apply(harness.ctx)
  const out = response()
  await harness.getRoute().handler(
    request({ sessionId: 'root', currentSessionId: 'child' }),
    out.res,
  )
  assert.deepEqual(harness.calls, [])
  assert.equal(out.read().status, 409)
  assert.equal(out.read().payload.ok, false)
})

test('workspace deletion events reach the API Session list', async () => {
  const harness = createHarness()
  await apply(harness.ctx)
  harness.listeners.get('workspace/session-deleted')({ sessionIds: ['a', 'b'] })
  assert.deepEqual(harness.events, [
    ['api-session/removed', 'a'],
    ['api-session/removed', 'b'],
  ])
})

test('registry deletion failures map to route statuses', async () => {
  const cases = [
    ['WorkspaceUnknownSessionError', 404],
    ['WorkspaceSessionDeleteOriginError', 409],
    ['WorkspaceSessionDeleteUnsupportedError', 409],
    ['WorkspaceSessionReleaseTimeoutError', 409],
    ['SessionAlreadyOwnedError', 409],
    ['WorkspaceSessionDeleteFailedError', 500],
    ['UnexpectedError', 500],
  ]
  for (const [name, status] of cases) {
    const harness = createHarness({
      deleteSession: async () => {
        const error = new Error('failure')
        error.name = name
        throw error
      },
    })
    await apply(harness.ctx)
    const out = response()
    await harness.getRoute().handler(
      request({ sessionId: 'session-1', currentSessionId: 'session-2' }),
      out.res,
    )
    const result = out.read()
    assert.equal(result.status, status, name)
    assert.equal(result.payload.ok, false, name)
    assert.equal(typeof result.payload.error, 'string', name)
  }
})

test('legacy markers delete archived Sessions and cancel unarchived ones', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-session-delete-'))
  const archivedId = 'archived-session'
  const unarchivedId = 'unarchived-session'
  const snapshots = []
  try {
    for (const id of [archivedId, unarchivedId]) {
      const directory = join(root, id)
      await mkdir(directory, { recursive: true })
      await writeFile(join(directory, DELETE_MARKER), '1\n', 'utf8')
      snapshots.push({
        header: { id },
        location: { kind: 'jsonl', path: join(directory, 'session.v4.jsonl.zstd') },
      })
    }
    const harness = createHarness({
      deleteSession: async () => [archivedId],
      archivedSessionIds: [archivedId],
      snapshots,
    })
    await apply(harness.ctx)
    assert.deepEqual(harness.calls, [archivedId])
    await assert.rejects(access(join(root, unarchivedId, DELETE_MARKER)))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
