/**
 * Transport fixtures for the Windows notifier. Run with:
 *   node --test plugins/dsh/windows-notifier/test/toast.test.mjs
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  DSH_APP_ID,
  POWERSHELL_APP_ID,
  appIdCandidates,
  buildCloseScript,
  buildShowScript,
  createToastNotifier,
  encodePowerShell,
  isWslHost,
  powerShellCandidates,
} from '../toast.js'

const WSL_POWERSHELL = '/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe'

test('detects WSL by environment or kernel string', () => {
  assert.equal(isWslHost('win32', {}), false)
  assert.equal(isWslHost('linux', { WSL_DISTRO_NAME: 'Debian' }, () => ''), true)
  assert.equal(isWslHost('linux', { WSL_INTEROP: '/run/WSL/1_interop' }, () => ''), true)
  assert.equal(isWslHost('linux', {}, () => 'Linux version 6.1.0 microsoft-standard-WSL2'), true)
  assert.equal(isWslHost('linux', {}, () => 'Linux version 6.1.0 generic'), false)
})

test('chooses PowerShell candidates for Windows, WSL, and unsupported hosts', () => {
  assert.deepEqual(powerShellCandidates({ platform: 'win32', env: {}, exists: () => false }), ['powershell.exe'])
  assert.deepEqual(
    powerShellCandidates({ platform: 'win32', env: {}, configured: 'C:\\PS\\powershell.exe', exists: () => false }),
    ['C:\\PS\\powershell.exe'],
  )
  assert.deepEqual(
    powerShellCandidates({
      platform: 'linux',
      env: { WSL_DISTRO_NAME: 'Debian' },
      exists: path => path === WSL_POWERSHELL,
      readProcVersion: () => '',
    }),
    ['powershell.exe', WSL_POWERSHELL],
  )
  assert.deepEqual(
    powerShellCandidates({
      platform: 'linux',
      env: {},
      exists: () => false,
      readProcVersion: () => 'Linux version generic',
    }),
    [],
  )
})

test('prefers the DSH desktop AppID and falls back to Windows PowerShell', () => {
  assert.deepEqual(appIdCandidates(''), [DSH_APP_ID, POWERSHELL_APP_ID])
  assert.deepEqual(appIdCandidates('  custom.app  '), ['custom.app'])
})

test('scripts embed their JSON payload and target the toast history', () => {
  const payload = { xml: '<toast/>', tag: '0123456789abcdef', group: 'dsh', appIds: [DSH_APP_ID] }
  const show = buildShowScript(payload)
  const match = /FromBase64String\('([^']+)'\)/.exec(show)
  assert.ok(match)
  assert.deepEqual(JSON.parse(Buffer.from(match[1], 'base64').toString('utf8')), payload)
  assert.ok(show.includes('CreateToastNotifier'))
  assert.ok(buildCloseScript(payload).includes('History.Remove'))
})

test('the show script only tries AppIDs registered in the Start menu', () => {
  const payload = { xml: '<toast/>', tag: 't', group: 'dsh', appIds: [DSH_APP_ID, POWERSHELL_APP_ID] }
  const show = buildShowScript(payload)
  assert.ok(show.includes('Get-StartApps'))
  assert.ok(show.includes('$available = @($candidates | Where-Object { $registered -contains $_ })'))
  assert.ok(show.includes('if ($available.Count -gt 0) { $candidates = $available }'))
  assert.ok(!buildCloseScript(payload).includes('Get-StartApps'))
})

test('encodes PowerShell as UTF-16LE base64', () => {
  assert.equal(Buffer.from(encodePowerShell('Get-Date'), 'base64').toString('utf16le'), 'Get-Date')
})

test('show retries the absolute WSL PowerShell after a spawn error', async () => {
  const calls = []
  const warnings = []
  const notifier = createToastNotifier({
    config: {},
    platform: 'linux',
    env: { WSL_DISTRO_NAME: 'Debian' },
    exists: path => path === WSL_POWERSHELL,
    readProcVersion: () => '',
    logger: { warn: (...args) => warnings.push(args) },
    execute: async (command, args) => {
      calls.push({ command, args })
      if (calls.length === 1) {
        return { ok: false, error: Object.assign(new Error('missing'), { code: 'ENOENT' }) }
      }
      return { ok: true }
    },
  })
  assert.equal(await notifier.show({ xml: '<toast/>', tag: 't', group: 'dsh' }), true)
  assert.deepEqual(calls.map(call => call.command), ['powershell.exe', WSL_POWERSHELL])
  const encoded = calls[0].args.at(-1)
  assert.ok(calls[0].args.includes('-EncodedCommand'))
  assert.ok(Buffer.from(encoded, 'base64').toString('utf16le').includes('ConvertFrom-Json'))
  assert.deepEqual(warnings, [])
})

test('failures are reported once and never thrown', async () => {
  const warnings = []
  let attempts = 0
  const notifier = createToastNotifier({
    config: {},
    platform: 'win32',
    env: {},
    exists: () => true,
    logger: { warn: (...args) => warnings.push(args) },
    execute: async () => {
      attempts += 1
      return { ok: false, error: Object.assign(new Error('boom'), { code: 1 }) }
    },
  })
  assert.equal(await notifier.show({ xml: '<toast/>', tag: 't', group: 'dsh' }), false)
  assert.equal(await notifier.show({ xml: '<toast/>', tag: 't', group: 'dsh' }), false)
  assert.equal(attempts, 2)
  assert.equal(warnings.length, 1)
})

test('close removes by tag, group, and AppID', async () => {
  const calls = []
  const notifier = createToastNotifier({
    config: { appId: 'custom.app' },
    platform: 'win32',
    env: {},
    exists: () => true,
    logger: { warn: () => {} },
    execute: async (command, args) => {
      calls.push(args)
      return { ok: true }
    },
  })
  assert.equal(await notifier.close({ tag: '0123456789abcdef', group: 'dsh' }), true)
  const decoded = Buffer.from(calls[0].at(-1), 'base64').toString('utf16le')
  assert.ok(decoded.includes('History.Remove'))
  const match = /FromBase64String\('([^']+)'\)/.exec(decoded)
  assert.ok(match)
  assert.deepEqual(JSON.parse(Buffer.from(match[1], 'base64').toString('utf8')), {
    tag: '0123456789abcdef',
    group: 'dsh',
    appIds: ['custom.app'],
  })
})

test('a non-WSL Linux host stays dormant with one warning', async () => {
  const warnings = []
  let runs = 0
  const notifier = createToastNotifier({
    config: {},
    platform: 'linux',
    env: {},
    exists: () => false,
    readProcVersion: () => 'Linux version generic',
    logger: { warn: (...args) => warnings.push(args) },
    execute: async () => {
      runs += 1
      return { ok: true }
    },
  })
  assert.equal(warnings.length, 1)
  assert.equal(await notifier.show({ xml: '<toast/>', tag: 't', group: 'dsh' }), false)
  assert.equal(runs, 0)
})
