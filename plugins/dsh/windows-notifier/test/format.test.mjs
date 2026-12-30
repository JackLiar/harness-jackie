/**
 * Formatting fixtures for the Windows notifier. Run with:
 *   node --test plugins/dsh/windows-notifier/test/format.test.mjs
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  DSH_OPEN_URL,
  TOAST_GROUP,
  actionLabel,
  approvalDetail,
  buildFocusUrl,
  buildLaunchTarget,
  buildToastXml,
  formatNotification,
  isDesktopHost,
  isSticky,
  oneLine,
  questionNotice,
  toastTag,
  truncate,
  typeLabel,
  xmlEscape,
} from '../format.js'

test('formats localized titles with workspace, session, and detail lines', () => {
  const zh = formatNotification({
    kind: 'completed',
    language: 'zh',
    appName: 'DSH',
    workspace: 'harness-jackie',
    session: '修复登录',
    maxBodyChars: 180,
  })
  assert.equal(zh.title, 'DSH · 任务完成')
  assert.deepEqual(zh.lines, ['harness-jackie · 修复登录', '本轮已完成，可查看结果'])

  const en = formatNotification({
    kind: 'approval',
    language: 'en',
    workspace: 'repo',
    session: 'Task',
    detail: 'pwsh: run tests',
    maxBodyChars: 180,
  })
  assert.equal(en.title, 'DSH · Approval needed')
  assert.deepEqual(en.lines, ['repo · Task', 'pwsh: run tests'])
})

test('collapses multi-line text and bounds the detail', () => {
  assert.equal(oneLine('first\n  second  third'), 'first · second third')
  assert.equal(truncate('abcdefgh', 5), 'abcd…')
  const notice = formatNotification({
    kind: 'completed',
    language: 'zh',
    workspace: 'repo',
    session: 'task',
    detail: 'x'.repeat(400),
    maxBodyChars: 50,
  })
  assert.equal(notice.lines[1].length, 50)
  assert.ok(notice.lines[1].endsWith('…'))
})

test('approval and question summaries match the GNOME notifier', () => {
  assert.equal(
    approvalDetail({ toolName: 'pwsh', displayReason: { zh: '执行这个命令？', en: 'Run it?' } }, 'zh'),
    'pwsh：执行这个命令？',
  )
  assert.equal(approvalDetail({ toolName: 'pwsh', reason: 'run it?' }, 'en'), 'pwsh: run it?')

  const plan = questionNotice([{
    intent: { kind: 'plan-review' },
    detail: '# 发布计划\n...',
    header: '评审',
    question: '可以吗？',
  }], 'zh')
  assert.equal(plan.kind, 'plan-review')
  assert.equal(plan.detail, '发布计划：评审：可以吗？')

  const many = questionNotice([{ header: 'Header', question: 'First?' }, { question: 'Second?' }], 'en')
  assert.equal(many.kind, 'question')
  assert.equal(many.detail, 'Header: First? (+1)')
})

test('type labels, action labels, and sticky modes', () => {
  assert.equal(typeLabel('max-tokens', 'en'), 'Output limit')
  assert.equal(actionLabel('completed', 'zh'), '查看结果')
  assert.equal(actionLabel('question', 'en'), 'Open')
  assert.equal(isSticky('completed', 'all'), true)
  assert.equal(isSticky('completed', 'decisions'), false)
  assert.equal(isSticky('approval', 'decisions'), true)
  assert.equal(isSticky('question', 'none'), false)
})

test('toast XML escapes text and carries the protocol action', () => {
  const url = 'http://127.0.0.1:4123/?a=1&b=2#dsh-focus=session-1'
  const xml = buildToastXml({
    title: 'DSH · 任务完成',
    lines: ['repo & co · Fix <it>', 'detail'],
    url,
    actionLabel: '查看结果',
    sticky: true,
  })
  assert.equal(
    xml.startsWith(`<toast launch="${xmlEscape(url)}" activationType="protocol" scenario="reminder">`),
    true,
  )
  assert.ok(xml.includes('<text>DSH · 任务完成</text>'))
  assert.ok(xml.includes('<text>repo &amp; co · Fix &lt;it&gt;</text>'))
  assert.ok(xml.includes(
    `<action content="查看结果" arguments="${xmlEscape(url)}" activationType="protocol" />`,
  ))
})

test('toast XML omits action and reminder attributes when not requested', () => {
  const xml = buildToastXml({ title: 'T', lines: ['B'] })
  assert.ok(xml.startsWith('<toast><visual>'))
  assert.ok(!xml.includes('launch='))
  assert.ok(!xml.includes('<actions>'))
  assert.ok(!xml.includes('scenario='))
})

test('toast XML drops characters that XML 1.0 forbids', () => {
  assert.equal(xmlEscape('a\u0000b\u0007c\u000Bd\u001Be\tf\ng\rh'), 'abcde\tf\ng\rh')
  assert.equal(xmlEscape('emoji \u{1F600} kept'), 'emoji \u{1F600} kept')
  const xml = buildToastXml({ title: 'T\u001B', lines: ['a\u0007b'] })
  assert.ok(!/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(xml))
  assert.ok(xml.includes('<text>T</text>'))
  assert.ok(xml.includes('<text>ab</text>'))
})

test('focus URL, group, and 16-character deterministic tags', () => {
  assert.equal(
    buildFocusUrl('http://127.0.0.1:4000/?x=1', 'session-abc'),
    'http://127.0.0.1:4000/?x=1#dsh-focus=session-abc',
  )
  assert.equal(TOAST_GROUP, 'dsh')
  const tag = toastTag('completion:session-1')
  assert.equal(tag.length, 16)
  assert.match(tag, /^[0-9a-f]{16}$/)
  assert.equal(toastTag('completion:session-1'), tag)
  assert.notEqual(toastTag('completion:session-2'), tag)
})

test('desktop detection requires Windows and an Electron runtime', () => {
  assert.equal(isDesktopHost({ platform: 'win32', versions: { electron: '39.0.0' } }), true)
  assert.equal(isDesktopHost({ platform: 'win32', versions: {} }), false)
  assert.equal(isDesktopHost({ platform: 'linux', versions: { electron: '39.0.0' } }), false)
})

test('launch target focuses the desktop app by protocol and selects a browser Session by fragment', () => {
  assert.equal(
    buildLaunchTarget({ desktop: true, baseUrl: 'http://127.0.0.1:6196/', sessionId: 'session-abc' }),
    DSH_OPEN_URL,
  )
  assert.equal(DSH_OPEN_URL, 'dsh://open')
  assert.equal(
    buildLaunchTarget({ desktop: false, baseUrl: 'http://127.0.0.1:6196/', sessionId: 'session-abc' }),
    'http://127.0.0.1:6196/#dsh-focus=session-abc',
  )
  assert.equal(buildLaunchTarget({ desktop: false, sessionId: 'session-abc' }), undefined)
  assert.equal(buildLaunchTarget({ desktop: true, sessionId: undefined }), undefined)
})
