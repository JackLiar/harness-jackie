import assert from 'node:assert/strict'
import { test } from 'node:test'
import { installAgentHandleTracker } from '../agents.js'

function createAgents() {
  return new (class FakeAgents {
    constructor() {
      this.live = new Map()
      this.disposed = []
      this.calls = []
    }

    open(id) {
      const agent = { id }
      this.live.set(id, agent)
      return {
        agent,
        dispose: async () => {
          if (this.live.get(id) !== agent) return
          this.live.delete(id)
          this.disposed.push(id)
        },
      }
    }

    async create(options = {}) {
      this.calls.push(['create', this, options])
      return this.open(options.sessionId)
    }

    async resume(options = {}) {
      this.calls.push(['resume', this, options])
      return this.open(options.resumeSessionId)
    }

    async createFromData(data, options) {
      this.calls.push(['createFromData', this, data, options])
      return this.open(data?.header?.id)
    }

    get(id) {
      return this.live.get(id)
    }
  })()
}

test('records handles from create, resume, and createFromData and preserves their calls', async () => {
  const agents = createAgents()
  const tracker = installAgentHandleTracker(agents, {})
  assert.equal(tracker.installed, true)

  const created = await agents.create({ sessionId: 'create' })
  const resumed = await agents.resume({ resumeSessionId: 'resume' })
  const forked = await agents.createFromData({ header: { id: 'fork' } }, { setup: 'kept' })
  assert.equal(created.agent.id, 'create')
  assert.equal(resumed.agent.id, 'resume')
  assert.equal(forked.agent.id, 'fork')
  assert.equal(tracker.pending(), 3)
  for (const [method, receiver, first, second] of agents.calls) {
    assert.equal(receiver, agents, method)
    if (method === 'create') assert.deepEqual(first, { sessionId: 'create' })
    if (method === 'resume') assert.deepEqual(first, { resumeSessionId: 'resume' })
    if (method === 'createFromData') {
      assert.deepEqual(first, { header: { id: 'fork' } })
      assert.deepEqual(second, { setup: 'kept' })
    }
  }
  tracker.restore()
})

test('releases only the listed, still-live handles', async () => {
  const agents = createAgents()
  const tracker = installAgentHandleTracker(agents, {})
  await agents.create({ sessionId: 'listed' })
  await agents.resume({ resumeSessionId: 'kept' })
  await agents.createFromData({ header: { id: 'stale' } })
  agents.live.delete('stale')

  assert.deepEqual(await tracker.release(['listed', 'stale', 'unknown']), { disposed: 1, failed: 0 })
  assert.deepEqual(agents.disposed, ['listed'])
  assert.ok(agents.get('kept'))
  assert.equal(tracker.pending(), 1)

  assert.deepEqual(await tracker.release(['kept']), { disposed: 1, failed: 0 })
  assert.deepEqual(agents.disposed, ['listed', 'kept'])
  assert.equal(tracker.pending(), 0)
  tracker.restore()
})

test('a failing disposal is logged and does not stop the other releases', async () => {
  const agents = createAgents()
  const warnings = []
  const tracker = installAgentHandleTracker(agents, { warn: (...args) => warnings.push(args) })
  const bad = await agents.create({ sessionId: 'bad' })
  await agents.resume({ resumeSessionId: 'good' })
  bad.dispose = async () => { throw new Error('dispose failed') }

  assert.deepEqual(await tracker.release(['bad', 'good']), { disposed: 1, failed: 1 })
  assert.deepEqual(agents.disposed, ['good'])
  assert.equal(warnings.length, 1)
  tracker.restore()
})

test('forget drops a handle whose Agent was disposed elsewhere', async () => {
  const agents = createAgents()
  const tracker = installAgentHandleTracker(agents, {})
  const handle = await agents.resume({ resumeSessionId: 'forgotten' })
  tracker.forget(handle.agent)
  assert.equal(tracker.pending(), 0)
  assert.deepEqual(await tracker.release(['forgotten']), { disposed: 0, failed: 0 })
  assert.ok(agents.get('forgotten'))
  tracker.restore()
})

test('restore returns the prototype methods and stops tracking new handles', async () => {
  const agents = createAgents()
  const proto = Object.getPrototypeOf(agents)
  const before = Object.getOwnPropertyDescriptor(proto, 'resume')
  const tracker = installAgentHandleTracker(agents, {})
  assert.notEqual(Object.getOwnPropertyDescriptor(proto, 'resume').value, before.value)
  tracker.restore()
  assert.equal(Object.getOwnPropertyDescriptor(proto, 'resume').value, before.value)

  const handle = await agents.resume({ resumeSessionId: 'after-restore' })
  assert.equal(tracker.pending(), 0)
  assert.deepEqual(await tracker.release(['after-restore']), { disposed: 0, failed: 0 })
  assert.ok(agents.get(handle.agent.id))
})

test('a plain-object service is left untouched', () => {
  const plain = { async resume() {} }
  const before = Object.getOwnPropertyDescriptor(Object.prototype, 'resume')
  const warnings = []
  const tracker = installAgentHandleTracker(plain, { warn: (...args) => warnings.push(args) })
  assert.equal(tracker.installed, false)
  assert.equal(Object.getOwnPropertyDescriptor(Object.prototype, 'resume'), before)
  assert.equal(Object.getOwnPropertyDescriptor(plain, 'resume').value, plain.resume)
  assert.equal(warnings.length, 1)
})

test('a partially shaped service warns about the methods it could not wrap', async () => {
  const agents = new (class OnlyResume {
    constructor() { this.live = new Map() }
    async resume(options) {
      const agent = { id: options.resumeSessionId }
      this.live.set(agent.id, agent)
      return { agent, dispose: async () => { this.live.delete(agent.id) } }
    }
    get(id) { return this.live.get(id) }
  })()
  const warnings = []
  const tracker = installAgentHandleTracker(agents, { warn: (...args) => warnings.push(args.map(String).join(' ')) })
  assert.equal(tracker.installed, true)
  assert.match(warnings[0], /create, createFromData/)
  await agents.resume({ resumeSessionId: 'tracked' })
  assert.deepEqual(await tracker.release(['tracked']), { disposed: 1, failed: 0 })
  tracker.restore()
})
