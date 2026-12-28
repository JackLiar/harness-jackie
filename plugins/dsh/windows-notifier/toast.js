/**
 * Windows toast transport. Every notification runs the built-in Windows
 * PowerShell once with an encoded command, so a Windows Host or a WSL Host
 * (through WSL interop) can raise a WinRT toast without a helper daemon or an
 * accessible script path.
 * @module @jackie/dsh-windows-notifier/toast
 */
import { execFile } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'

/** The DeepSeek Harness desktop app's Start Menu AppUserModelID on Windows. */
export const DSH_APP_ID = 'com.deepseek.dsh'

/** Windows PowerShell's registered AppUserModelID, used when DSH is absent. */
export const POWERSHELL_APP_ID = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe'

/** Absolute fallback for a WSL Host that cannot resolve powershell.exe on PATH. */
const WSL_POWERSHELL_PATH = '/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe'

/** Deadlines for one PowerShell invocation. */
const SHOW_TIMEOUT_MS = 15_000
const CLOSE_TIMEOUT_MS = 5_000

/** Process errors that may be cured by trying the next PowerShell candidate. */
const SPAWN_FAILURE_CODES = new Set(['ENOENT', 'EACCES', 'EPERM', 'ENOTFOUND'])

/** Arguments before the encoded command. */
const POWERSHELL_ARGS = [
  '-NoProfile',
  '-NonInteractive',
  '-WindowStyle', 'Hidden',
  '-ExecutionPolicy', 'Bypass',
  '-EncodedCommand',
]

/** Read `/proc/version` on Linux; empty when unavailable. */
function readProcVersion() {
  try {
    return readFileSync('/proc/version', 'utf8')
  } catch {
    return ''
  }
}

/**
 * Whether this Host runs inside WSL.
 * @param {NodeJS.Platform} platform - `process.platform`.
 * @param {NodeJS.ProcessEnv} env - process environment.
 * @param {() => string} [readKernel] - `/proc/version` reader for tests.
 * @returns {boolean} whether this is a WSL Host.
 */
export function isWslHost(platform, env, readKernel = readProcVersion) {
  if (platform !== 'linux') return false
  if ((typeof env.WSL_DISTRO_NAME === 'string' && env.WSL_DISTRO_NAME !== '')
    || (typeof env.WSL_INTEROP === 'string' && env.WSL_INTEROP !== '')) return true
  try {
    return /microsoft/i.test(String(readKernel() ?? ''))
  } catch {
    return false
  }
}

/**
 * Ordered PowerShell commands for this Host.
 * @param {object} [options] - resolution inputs.
 * @param {NodeJS.Platform} [options.platform] - `process.platform`.
 * @param {NodeJS.ProcessEnv} [options.env] - process environment.
 * @param {string} [options.configured] - explicit `powershellCommand` config.
 * @param {(path: string) => boolean} [options.exists] - file existence probe.
 * @param {() => string} [options.readProcVersion] - `/proc/version` reader.
 * @returns {string[]} candidate commands; empty when this Host cannot show toasts.
 */
export function powerShellCandidates(options = {}) {
  const {
    platform = process.platform,
    env = process.env,
    configured = '',
    exists = existsSync,
    readProcVersion: readKernel = readProcVersion,
  } = options
  if (typeof configured === 'string' && configured.trim() !== '') return [configured.trim()]
  if (platform === 'win32') return ['powershell.exe']
  if (!isWslHost(platform, env, readKernel)) return []
  const candidates = ['powershell.exe']
  if (exists(WSL_POWERSHELL_PATH)) candidates.push(WSL_POWERSHELL_PATH)
  return candidates
}

/**
 * AppUserModelIDs the show script tries in order.
 * @param {string} configured - explicit `appId` config; empty means automatic.
 * @returns {string[]} AppUserModelID candidates.
 */
export function appIdCandidates(configured) {
  if (typeof configured === 'string' && configured.trim() !== '') return [configured.trim()]
  return [DSH_APP_ID, POWERSHELL_APP_ID]
}

/** Base64 of one JSON payload, embedded in the generated script. */
function payloadLiteral(payload) {
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64')
}

/**
 * PowerShell that loads one toast XML and shows it with the candidate AppIDs.
 * @param {object} payload - xml, tag, group, and appIds.
 * @returns {string} PowerShell source.
 */
export function buildShowScript(payload) {
  const literal = payloadLiteral(payload)
  return [
    "$ErrorActionPreference = 'Stop'",
    `$raw = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${literal}'))`,
    '$payload = $raw | ConvertFrom-Json',
    '[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null',
    '[Windows.UI.Notifications.ToastNotification, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null',
    '[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null',
    '$document = New-Object Windows.Data.Xml.Dom.XmlDocument',
    '$document.LoadXml($payload.xml)',
    '$toast = [Windows.UI.Notifications.ToastNotification]::new($document)',
    '$toast.Tag = [string]$payload.tag',
    '$toast.Group = [string]$payload.group',
    '$candidates = @($payload.appIds)',
    'if ($candidates.Count -gt 1) {',
    '  try {',
    '    $registered = @(Get-StartApps | ForEach-Object { $_.AppID })',
    '    $available = @($candidates | Where-Object { $registered -contains $_ })',
    '    if ($available.Count -gt 0) { $candidates = $available }',
    '  } catch {}',
    '}',
    '$errors = @()',
    'foreach ($appId in $candidates) {',
    '  try {',
    '    $toaster = [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier([string]$appId)',
    '    $toaster.Show($toast)',
    '    exit 0',
    '  } catch {',
    '    $errors += $_.Exception.Message',
    '  }',
    '}',
    "[Console]::Error.WriteLine(($errors -join ' | '))",
    'exit 1',
  ].join('\n')
}

/**
 * PowerShell that removes one toast from Action Center for every candidate AppID.
 * @param {object} payload - tag, group, and appIds.
 * @returns {string} PowerShell source.
 */
export function buildCloseScript(payload) {
  const literal = payloadLiteral(payload)
  return [
    "$ErrorActionPreference = 'Stop'",
    `$raw = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${literal}'))`,
    '$payload = $raw | ConvertFrom-Json',
    '[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null',
    'foreach ($appId in @($payload.appIds)) {',
    '  try {',
    '    [void][Windows.UI.Notifications.ToastNotificationManager]::History.Remove([string]$payload.tag, [string]$payload.group, [string]$appId)',
    '  } catch {}',
    '}',
    'exit 0',
  ].join('\n')
}

/**
 * Encode PowerShell for `-EncodedCommand`.
 * @param {string} script - PowerShell source.
 * @returns {string} base64 of UTF-16LE source.
 */
export function encodePowerShell(script) {
  return Buffer.from(script, 'utf16le').toString('base64')
}

/**
 * Run one PowerShell process and settle with its result instead of throwing.
 * @param {string} command - executable.
 * @param {string[]} args - arguments.
 * @param {number} timeoutMs - deadline.
 * @returns {Promise<{ ok: boolean, error?: unknown, stdout: string, stderr: string }>} settled result.
 */
function runPowerShell(command, args, timeoutMs) {
  return new Promise(resolve => {
    try {
      execFile(command, args, {
        timeout: timeoutMs,
        windowsHide: true,
        maxBuffer: 64 * 1024,
        encoding: 'utf8',
      }, (error, stdout, stderr) => {
        resolve({
          ok: error == null,
          ...(error == null ? {} : { error }),
          stdout: String(stdout ?? ''),
          stderr: String(stderr ?? ''),
        })
      })
    } catch (error) {
      resolve({ ok: false, error, stdout: '', stderr: '' })
    }
  })
}

/**
 * Create the Host-side notifier. `show` and `close` never throw.
 * @param {object} [options] - dependencies and configuration.
 * @param {object} [options.config] - resolved plugin Config.
 * @param {{ warn?: (message: string, ...args: unknown[]) => void }} [options.logger] - Host logger.
 * @param {NodeJS.Platform} [options.platform] - host platform for tests.
 * @param {NodeJS.ProcessEnv} [options.env] - process environment for tests.
 * @param {(command: string, args: string[], timeoutMs: number) => Promise<{ ok: boolean, error?: unknown }>} [options.execute] - process runner for tests.
 * @param {(path: string) => boolean} [options.exists] - file existence probe for tests.
 * @param {() => string} [options.readProcVersion] - `/proc/version` reader for tests.
 * @returns {{ show: (payload: object) => Promise<boolean>, close: (payload: object) => Promise<boolean> }} notifier.
 */
export function createToastNotifier(options = {}) {
  const {
    config = {},
    logger,
    platform = process.platform,
    env = process.env,
    execute = runPowerShell,
    exists = existsSync,
    readProcVersion: readKernel = readProcVersion,
  } = options
  const appIds = appIdCandidates(config.appId)
  const commands = powerShellCandidates({
    platform,
    env,
    configured: config.powershellCommand,
    exists,
    readProcVersion: readKernel,
  })
  const warned = new Set()
  const dormant = commands.length === 0

  if (dormant) {
    logger?.warn?.('windows-notifier: Windows toast is unavailable outside a Windows or WSL host; notifications stay disabled')
  }

  /** Log one failure per channel until that operation succeeds again. */
  function warnOnce(channel, message, detail) {
    if (warned.has(channel)) return
    warned.add(channel)
    logger?.warn?.(message, detail)
  }

  async function run(operation, payload, timeoutMs, channel) {
    if (dormant) return false
    const script = operation === 'show'
      ? buildShowScript({ ...payload, appIds })
      : buildCloseScript({ ...payload, appIds })
    const args = [...POWERSHELL_ARGS, encodePowerShell(script)]
    let lastError
    for (const command of commands) {
      let result
      try {
        result = await execute(command, args, timeoutMs)
      } catch (error) {
        result = { ok: false, error }
      }
      if (result?.ok === true) {
        warned.delete(channel)
        return true
      }
      lastError = result?.error ?? new Error(`PowerShell returned no result while trying to ${operation} a notification`)
      const code = lastError !== null && typeof lastError === 'object' ? lastError.code : undefined
      if (typeof code === 'string' && SPAWN_FAILURE_CODES.has(code)) continue
      break
    }
    warnOnce(channel, operation === 'show'
      ? 'windows-notifier: could not show a Windows toast notification'
      : 'windows-notifier: could not remove a Windows toast notification', lastError)
    return false
  }

  return {
    /** Show one toast; resolves to whether a PowerShell invocation succeeded. */
    show: payload => run('show', payload, SHOW_TIMEOUT_MS, 'show'),
    /** Remove one toast; resolves to whether a PowerShell invocation succeeded. */
    close: payload => run('close', payload, CLOSE_TIMEOUT_MS, 'close'),
  }
}
