/**
 * Event-source fixtures for the Windows notifier, using a fake context and
 * notifier so no Cordis services are needed. Run with:
 *   node --test plugins/dsh/windows-notifier/test/sources.test.mjs
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createSources } from '../sources.js'

const config = {
  language: 'zh',
  appName: 'DSH',
  notifyApprovals: true,
  notifyQuestions: true,
  notifyCompletions: true,
  openOnClick: false,
  sticky: 'all',
  maxBodyChars: 180,
}

const session = { id: 'session-1', header: { cwd: 'C:\\repo' } }
const subagent = { id: 'sub-1', header: { origin: 'subagent' } }

function harness(overrides = {}, services = {}, host = undefined) {
  const handlers = {}
  const warnings = []
  const logger = { warn: (...args) => warnings.push(args) }
  const ctx = {
    logger,
    on(name, handler) { handlers[name] = handler },
    get(name) { return services[name] },
  }
  const notifier = {
    shows: [],
    closes: [],
    async show(payload) { this.shows.push(payload); return true },
    async close(payload) { this.closes.push(payload); return true },
  }
  const sources = createSources(ctx, { ...config, ...overrides }, notifier, host)
  return { handlers, notifier, sources, warnings }
}

const settle = () => new Promise(resolve => setTimeout(resolve, 10))

test('approval shows a toast and closes it when the decision resolves', async () => {
  const { handlers, notifier, sources } = harness()
  const request = { agent: { session }, toolName: 'pwsh', displayReason: { zh: '执行命令？' } }
  let proceeded = false
  const result = await handlers['approval/request'](request, async () => {
    proceeded = true
    return 'ok'
  })
  assert.equal(result, 'ok')
  assert.equal(proceeded, true)
  await settle()
  assert.equal(notifier.shows.length, 1)
  assert.equal(notifier.closes.length, 1)
  assert.equal(notifier.shows[0].tag.length, 16)
  assert.equal(notifier.shows[0].tag, notifier.closes[0].tag)
  assert.equal(notifier.shows[0].group, 'dsh')
  assert.ok(notifier.shows[0].xml.includes('需要审批'))
  assert.ok(notifier.shows[0].xml.includes('pwsh：执行命令？'))
  await sources.dispose()
})

test('approval notifications respect the switch and skip subagents', async () => {
  const disabled = harness({ notifyApprovals: false })
  await disabled.handlers['approval/request']({ agent: { session } }, async () => 'ok')
  await settle()
  assert.equal(disabled.notifier.shows.length, 0)

  const skipped = harness()
  await skipped.handlers['approval/request']({ agent: { session: subagent } }, async () => 'ok')
  await settle()
  assert.equal(skipped.notifier.shows.length, 0)
})

test('plan-review questions use the plan-review label and close after answering', async () => {
  const { handlers, notifier, sources } = harness()
  const request = {
    agent: { session },
    questions: [{ intent: { kind: 'plan-review' }, detail: '# 发布计划', question: '批准吗？' }],
  }
  await handlers['user-questions/request'](request, async () => 'ok')
  await settle()
  assert.equal(notifier.shows.length, 1)
  assert.ok(notifier.shows[0].xml.includes('计划待审'))
  assert.ok(notifier.shows[0].xml.includes('发布计划'))
  assert.equal(notifier.closes.length, 1)
  await sources.dispose()
})

test('turn endings notify, replace by session, and skip aborted or subagent turns', async () => {
  const { handlers, notifier, sources } = harness()
  handlers['session/event'](session, { type: 'turn/end', data: { reason: { kind: 'completed' } } })
  await settle()
  assert.equal(notifier.shows.length, 1)
  assert.ok(notifier.shows[0].xml.includes('任务完成'))

  handlers['session/event'](session, {
    type: 'turn/end',
    data: { reason: { kind: 'error', error: { message: 'boom' } } },
  })
  await settle()
  assert.equal(notifier.shows.length, 2)
  assert.equal(notifier.shows[0].tag, notifier.shows[1].tag)
  assert.ok(notifier.shows[1].xml.includes('任务出错'))
  assert.ok(notifier.shows[1].xml.includes('boom'))

  handlers['session/event'](session, { type: 'turn/end', data: { reason: { kind: 'aborted' } } })
  handlers['session/event'](subagent, { type: 'turn/end', data: { reason: { kind: 'completed' } } })
  await settle()
  assert.equal(notifier.shows.length, 2)

  await sources.dispose()
  assert.equal(notifier.closes.length, 1)
  assert.equal(notifier.closes[0].tag, notifier.shows[0].tag)
})

test('notifyCompletions switches completion toasts off', async () => {
  const { handlers, notifier } = harness({ notifyCompletions: false })
  handlers['session/event'](session, { type: 'turn/end', data: { reason: { kind: 'completed' } } })
  await settle()
  assert.equal(notifier.shows.length, 0)
})

test('approval resolves the Session through sessions.get when the Agent has only an id', async () => {
  const child = { id: 'sub-2', header: { origin: 'subagent' } }
  const { handlers, notifier } = harness({}, {
    sessions: {
      get(id) {
        if (id === session.id) return session
        if (id === child.id) return child
        return undefined
      },
    },
  })
  await handlers['approval/request']({ agent: { id: session.id }, toolName: 'pwsh' }, async () => 'ok')
  await settle()
  assert.equal(notifier.shows.length, 1)
  assert.ok(notifier.shows[0].xml.includes('repo'))
  await handlers['approval/request']({ agent: { id: child.id }, toolName: 'pwsh' }, async () => 'ok')
  await settle()
  assert.equal(notifier.shows.length, 1)
})

test('an old close finishes before a replacement show for the same key', async () => {
  const { handlers, notifier, sources } = harness()
  const order = []
  let releaseFirst
  let releaseSecond
  let showCalls = 0
  const show = notifier.show.bind(notifier)
  notifier.show = async payload => {
    showCalls += 1
    const index = showCalls
    order.push(`show${index}:start`)
    if (index === 1) await new Promise(resolve => { releaseFirst = resolve })
    const result = await show(payload)
    order.push(`show${index}:end`)
    return result
  }
  const close = notifier.close.bind(notifier)
  notifier.close = async payload => {
    order.push('close')
    return close(payload)
  }

  const first = handlers['approval/request']({ agent: { session }, toolName: 'pwsh' }, async () => 'ok')
  await first
  await settle()
  assert.deepEqual(order, ['show1:start'])

  const second = handlers['approval/request']({ agent: { session }, toolName: 'pwsh' }, async () => {
    await new Promise(resolve => { releaseSecond = resolve })
    return 'ok'
  })
  await settle()
  // The replacement waits while the first show and its queued close finish.
  assert.deepEqual(order, ['show1:start'])

  releaseFirst()
  await settle()
  assert.deepEqual(order, ['show1:start', 'show1:end', 'close', 'show2:start', 'show2:end'])
  assert.equal(notifier.closes[0].tag, notifier.shows[0].tag)
  assert.equal(notifier.shows[1].tag, notifier.shows[0].tag)

  releaseSecond()
  await second
  await settle()
  await sources.dispose()
  assert.equal(notifier.closes.length, 2)
})

test('a desktop toast focuses the app through its protocol instead of a browser URL', async () => {
  const services = {
    webApp: { getAdvertisedUrl: () => 'http://127.0.0.1:6196/' },
  }
  const { handlers, notifier, sources } = harness(
    { openOnClick: true },
    services,
    { desktop: true },
  )
  handlers['session/event'](session, { type: 'turn/end', data: { reason: { kind: 'completed' } } })
  await settle()
  assert.equal(notifier.shows.length, 1)
  const xml = notifier.shows[0].xml
  assert.ok(xml.includes('launch="dsh://open" activationType="protocol"'))
  assert.ok(xml.includes('arguments="dsh://open" activationType="protocol"'))
  assert.ok(!xml.includes('127.0.0.1'))
  assert.ok(!xml.includes('#dsh-focus'))
  await sources.dispose()
})

test('a web toast keeps the Session focus fragment', async () => {
  const services = {
    webApp: { getAdvertisedUrl: () => 'http://127.0.0.1:6196/' },
  }
  const { handlers, notifier, sources } = harness(
    { openOnClick: true },
    services,
    { desktop: false },
  )
  handlers['session/event'](session, { type: 'turn/end', data: { reason: { kind: 'completed' } } })
  await settle()
  assert.equal(notifier.shows.length, 1)
  const xml = notifier.shows[0].xml
  assert.ok(xml.includes('launch="http://127.0.0.1:6196/#dsh-focus=session-1"'))
  assert.ok(xml.includes('arguments="http://127.0.0.1:6196/#dsh-focus=session-1"'))
  await sources.dispose()
})
