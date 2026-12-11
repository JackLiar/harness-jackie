/**
 * Pure-format fixtures for the GNOME notifier. Run with the nodenv Node:
 *   node --test plugins/dsh/gnome-notifier/test/format.test.mjs
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  approvalDetail, buildCloseArgs, buildFocusArgs, buildFocusUrl, buildNotifyArgs, createMonitorParser, escapeMarkup,
  formatNotification, gvariantString, isCritical, oneLine, parseFocusHash, parseFocusResult, parseNotifyResult,
  planHeading, questionNotice, truncate, typeLabel,
} from '../format.js'

test('type labels follow the configured language', () => {
  assert.equal(typeLabel('approval', 'zh'), '需要审批')
  assert.equal(typeLabel('approval', 'en'), 'Approval needed')
  assert.equal(typeLabel('plan-review', 'zh'), '计划待审')
  assert.equal(typeLabel('completed', 'en'), 'Turn completed')
})

test('approval notifications carry the type, location, and detail', () => {
  const payload = formatNotification({
    kind: 'approval', language: 'zh', appName: 'DSH', workspace: 'harness-jackie',
    session: '命令策略插件', detail: 'bash：是否允许执行该命令？', open: true, maxBodyChars: 180,
  })
  assert.equal(payload.summary, 'DSH · 需要审批')
  assert.match(payload.body, /harness-jackie · 命令策略插件/)
  assert.match(payload.body, /bash：是否允许执行该命令？/)
  assert.deepEqual(payload.actions, ['default', '打开', 'open', '打开'])
})

test('completion notifications offer View result and keep their own label', () => {
  const payload = formatNotification({
    kind: 'completed', language: 'zh', appName: 'DSH', workspace: 'harness-jackie',
    session: '会话标题', open: true,
  })
  assert.equal(payload.summary, 'DSH · 任务完成')
  assert.match(payload.body, /本轮已完成，可查看结果/)
  assert.deepEqual(payload.actions, ['default', '查看结果', 'open', '查看结果'])
})

test('click actions disappear when open is disabled', () => {
  const payload = formatNotification({ kind: 'question', language: 'en', open: false })
  assert.equal(payload.summary, 'DSH · Answer needed')
  assert.deepEqual(payload.actions, [])
})

test('plan reviews use the plan heading as their summary', () => {
  assert.equal(planHeading('# 第二个插件：GNOME 通知\n\n正文'), '第二个插件：GNOME 通知')
  assert.equal(planHeading('no heading here'), undefined)
  assert.equal(planHeading(undefined), undefined)
  const payload = formatNotification({
    kind: 'plan-review', language: 'zh', workspace: 'harness-jackie', session: '通知插件',
    detail: planHeading('# 第二个插件：GNOME 通知'), open: true,
  })
  assert.equal(payload.summary, 'DSH · 计划待审')
  assert.match(payload.body, /第二个插件：GNOME 通知/)
  assert.deepEqual(payload.actions, ['default', '打开', 'open', '打开'])
})

test('approval details join with the configured language colon', () => {
  assert.equal(approvalDetail({ toolName: 'bash', displayReason: { en: 'allow?', zh: '是否允许？' } }, 'zh'), 'bash：是否允许？')
  assert.equal(approvalDetail({ toolName: 'bash', displayReason: { en: 'allow?' } }, 'en'), 'bash: allow?')
  assert.equal(approvalDetail({ toolName: 'bash', reason: 'why' }, 'en'), 'bash: why')
  assert.equal(approvalDetail({}, 'en'), '')
})

test('question notices classify intents and summarize the first question', () => {
  const plan = questionNotice([{
    header: 'Plan review',
    question: 'Approve this plan?',
    detail: '# 我的计划\n\n正文',
    intent: { kind: 'plan-review' },
  }], 'zh')
  assert.equal(plan.kind, 'plan-review')
  assert.equal(plan.detail, '我的计划：Plan review：Approve this plan?')
  const sameHeader = questionNotice([{ header: 'Pick one', question: 'Pick one' }], 'en')
  assert.deepEqual(sameHeader, { kind: 'question', detail: 'Pick one' })
  const approval = questionNotice([{ question: 'Allow access?', intent: { kind: 'approval' } }], 'en')
  assert.equal(approval.kind, 'approval')
  assert.equal(approval.detail, 'Allow access?')
  const multi = questionNotice([{ question: 'First?' }, { question: 'Second?' }], 'en')
  assert.equal(multi.detail, 'First? (+1)')
  assert.deepEqual(questionNotice(undefined, 'en'), { kind: 'question', detail: '' })
})

test('markup is escaped before the body reaches the notification server', () => {
  const payload = formatNotification({
    kind: 'question', language: 'en', workspace: 'w', session: 's', detail: '<b>a & b</b>', open: false,
  })
  assert.match(payload.body, /&lt;b&gt;a &amp; b&lt;\/b&gt;/)
  assert.equal(escapeMarkup('<x> &'), '&lt;x&gt; &amp;')
})

test('detail keeps one line and respects the body budget', () => {
  assert.equal(oneLine('a\n\n b   c'), 'a · b c')
  assert.equal(truncate('abcdefghij', 6), 'abcde…')
  assert.equal(truncate('abcdefghij', 50), 'abcdefghij')
  const payload = formatNotification({
    kind: 'error', language: 'en', workspace: 'w', session: 's', detail: 'x'.repeat(400), open: false, maxBodyChars: 40,
  })
  assert.ok(payload.body.split('\n')[1].length <= 40)
  assert.ok(payload.body.split('\n')[1].endsWith('…'))
})

test('GVariant strings escape quotes, backslashes, and newlines', () => {
  assert.equal(gvariantString("a'b\\c\nd"), "'a\\'b\\\\c\\nd'")
  assert.equal(gvariantString('plain'), "'plain'")
})

test('Notify argv names the method, arguments, actions, and timeout', () => {
  const args = buildNotifyArgs({
    appName: 'DSH', replacesId: 7, icon: 'file:///x/icon.svg', summary: 'sum', body: 'body',
    actions: ['default', '打开'], expireTimeout: -1,
  })
  assert.deepEqual(args.slice(0, 8), [
    'call', '--session', '--dest', 'org.freedesktop.Notifications',
    '--object-path', '/org/freedesktop/Notifications', '--method',
    'org.freedesktop.Notifications.Notify',
  ])
  assert.equal(args[8], "'DSH'")
  assert.equal(args[9], 'uint32 7')
  assert.equal(args[10], "'file:///x/icon.svg'")
  assert.equal(args[11], "'sum'")
  assert.equal(args[12], "'body'")
  assert.equal(args[13], "['default', '打开']")
  assert.equal(args[14], '@a{sv} {}')
  assert.equal(args[15], 'int32 -1')
})

test('critical urgency requests the persistent GNOME banner', () => {
  const critical = buildNotifyArgs({ appName: 'DSH', summary: 's', body: 'b', critical: true })
  assert.equal(critical[14], "@a{sv} {'urgency': <byte 2>}")
  const normal = buildNotifyArgs({ appName: 'DSH', summary: 's', body: 'b', critical: false })
  assert.equal(normal[14], '@a{sv} {}')
})

test('critical urgency mode maps notification kinds', () => {
  assert.equal(isCritical('approval', 'all'), true)
  assert.equal(isCritical('completed', 'all'), true)
  assert.equal(isCritical('approval', 'decisions'), true)
  assert.equal(isCritical('plan-review', 'decisions'), true)
  assert.equal(isCritical('question', 'decisions'), true)
  assert.equal(isCritical('completed', 'decisions'), false)
  assert.equal(isCritical('error', 'decisions'), false)
  assert.equal(isCritical('approval', 'none'), false)
  assert.equal(isCritical('approval', 'bogus'), false)
})

test('close argv targets CloseNotification', () => {
  const args = buildCloseArgs(9)
  assert.equal(args[args.length - 1], 'uint32 9')
  assert.ok(args.includes('org.freedesktop.Notifications.CloseNotification'))
})

test('Notify results and monitor lines parse defensively', () => {
  assert.equal(parseNotifyResult('(uint32 12,)'), 12)
  assert.equal(parseNotifyResult(''), undefined)
  const parse = createMonitorParser()
  assert.equal(parse("signal time=1.0 sender=:1.30 -> destination=(null destination) serial=1 path=/org/freedesktop/Notifications; interface=org.freedesktop.Notifications; member=ActionInvoked"), undefined)
  assert.equal(parse('   uint32 12'), undefined)
  assert.deepEqual(parse('   string "open"'), { type: 'action', id: 12, action: 'open' })
  assert.equal(parse("signal time=2.0 sender=:1.30 -> destination=(null destination) serial=2 path=/org/freedesktop/Notifications; interface=org.freedesktop.Notifications; member=NotificationClosed"), undefined)
  assert.equal(parse('   uint32 12'), undefined)
  assert.deepEqual(parse('   uint32 2'), { type: 'closed', id: 12, reason: 2 })
  assert.equal(parse('signal time=3.0 path=/org/freedesktop/Notifications; interface=org.freedesktop.Notifications; member=ActionInvoked'), undefined)
  assert.equal(parse('   uint32 13'), undefined)
  assert.deepEqual(parse('   string "default"'), { type: 'action', id: 13, action: 'default' })
  const ignored = createMonitorParser()
  assert.equal(ignored('signal time=4.0 path=/x; interface=org.freedesktop.Notifications; member=OtherSignal'), undefined)
  assert.equal(ignored('   uint32 14'), undefined)
  assert.equal(parse('Monitoring signals on the session bus'), undefined)
})

test('focus extension calls carry the title and browser id', () => {
  const args = buildFocusArgs('DeepSeek Harness', 'com.microsoft.Edge.desktop')
  assert.deepEqual(args.slice(0, 8), [
    'call', '--session', '--dest', 'org.jackie.DshFocus',
    '--object-path', '/org/jackie/DshFocus', '--method', 'org.jackie.DshFocus.Activate',
  ])
  assert.equal(args[8], "'DeepSeek Harness'")
  assert.equal(args[9], "'com.microsoft.Edge.desktop'")
  assert.equal(parseFocusResult("('window',)"), 'window')
  assert.equal(parseFocusResult("('app',)"), 'app')
  assert.equal(parseFocusResult("('none',)"), 'none')
  assert.equal(parseFocusResult(''), undefined)
  assert.equal(parseFocusResult('(error)'), undefined)
})

test('focus URLs and fragments round-trip', () => {
  assert.equal(buildFocusUrl('http://127.0.0.1:3080', 'abc-123'), 'http://127.0.0.1:3080/#dsh-focus=abc-123')
  assert.equal(buildFocusUrl('http://127.0.0.1:3080/prefix/', 'a b'), 'http://127.0.0.1:3080/prefix/#dsh-focus=a%20b')
  assert.equal(parseFocusHash('#dsh-focus=abc-123'), 'abc-123')
  assert.equal(parseFocusHash('#x=1&dsh-focus=a%20b&y=2'), 'a b')
  assert.equal(parseFocusHash('#other=1'), undefined)
  assert.equal(parseFocusHash('#dsh-focus='), undefined)
  assert.equal(parseFocusHash('#dsh-focus=%E0%A4%A'), undefined)
})
