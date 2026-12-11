/**
 * gdbus-backed freedesktop notifier: sends notifications, closes them, and
 * watches for clicks to open the DeepSeek Harness Web page.
 *
 * Direct child processes are intentional: gdbus, dbus-monitor, and xdg-open must
 * run in the user's graphical session with its D-Bus and Wayland/display
 * environment, which a possibly remote `ctx.subprocess` provider would not
 * guarantee.
 * @module @jackie/dsh-gnome-notifier/notifier
 */

import { execFile, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { buildCloseArgs, buildFocusArgs, buildNotifyArgs, createMonitorParser, parseFocusResult, parseNotifyResult } from './format.js'

/**
 * The monitor call that delivers ActionInvoked and NotificationClosed.
 * `dbus-monitor` with an interface match is required because GNOME Shell emits
 * these signals from a connection other than the well-known name owner, which
 * a `gdbus monitor --dest` filter does not observe.
 */
const MONITOR_ARGS = ['--session', "type='signal',interface='org.freedesktop.Notifications'"]

/** Largest notification body accepted by this integration. */
const MAX_BODY_CHARS = 1200

/** How long a monitor must stay alive before its restart delay resets. */
const MONITOR_STABLE_MS = 10_000

/** Largest restart delay after repeated monitor failures. */
const MONITOR_MAX_DELAY_MS = 30_000

/**
 * Run one short command and settle with its output instead of throwing.
 * @param {string} command - executable name or absolute path.
 * @param {readonly string[]} args - argv after the executable.
 * @param {number} timeoutMs - deadline.
 * @returns {Promise<{ ok: boolean, stdout: string, error?: unknown }>} settled command.
 */
function run(command, args, timeoutMs) {
  return new Promise(resolve => {
    execFile(command, [...args], { timeout: timeoutMs, windowsHide: true, maxBuffer: 64 * 1024 }, (error, stdout) => {
      const ok = error === null || error === undefined
      resolve({ ok, stdout: String(stdout ?? ''), ...ok ? {} : { error } })
    })
  })
}

/**
 * Decide whether this host can reach a session notification service at all.
 * @param {string} platform - `process.platform`.
 * @param {NodeJS.ProcessEnv} env - process environment.
 * @returns {boolean} whether the preconditions hold.
 */
export function hasDesktopBus(platform, env) {
  if (platform !== 'linux') return false
  const address = env.DBUS_SESSION_BUS_ADDRESS
  if (typeof address === 'string' && address !== '') return true
  const runtime = env.XDG_RUNTIME_DIR
  return typeof runtime === 'string' && runtime !== '' && existsSync(join(runtime, 'bus'))
}

/**
 * Create the notifier used by the Host plugin.
 * @param {object} options - notifier dependencies and presentation.
 * @param {object} options.config - resolved plugin Config.
 * @param {string} options.icon - freedesktop icon name, file URI, or empty.
 * @param {{ warn?: (message: string, ...args: unknown[]) => void }} [options.logger] - Host logger.
 * @param {NodeJS.Platform} [options.platform] - host platform for tests.
 * @param {NodeJS.ProcessEnv} [options.env] - process environment for tests.
 * @returns {{ announce: (payload: object) => Promise<{ close: () => Promise<void> }>, dispose: () => void }} notifier.
 */
export function createNotifier({ config, icon, logger, platform = process.platform, env = process.env }) {
  const openOnClick = config.openOnClick !== false
  const focusExisting = config.focusExisting !== false
  const openWhenFocused = config.openWhenFocused === true
  const titleMatch = typeof config.titleMatch === 'string' && config.titleMatch !== '' ? config.titleMatch : 'DeepSeek Harness'
  const configuredAppId = typeof config.browserAppId === 'string' ? config.browserAppId : ''
  const maxPending = Number.isInteger(config.maxPending) && config.maxPending > 0 ? config.maxPending : 12
  const gdbus = typeof config.gdbusCommand === 'string' && config.gdbusCommand !== '' ? config.gdbusCommand : 'gdbus'
  const monitorCommand = typeof config.monitorCommand === 'string' && config.monitorCommand !== '' ? config.monitorCommand : 'dbus-monitor'
  const openCommand = typeof config.openCommand === 'string' && config.openCommand !== '' ? config.openCommand : 'xdg-open'
  const dormant = !hasDesktopBus(platform, env)
  const warned = new Set()
  let monitor
  let restartTimer
  let stabilityTimer
  let restartDelay = 1000
  let disposed = false
  let browserAppIdPromise
  const byKey = new Map()
  const byId = new Map()

  if (dormant) {
    logger?.warn?.('gnome-notifier: no Linux D-Bus session bus; desktop notifications stay disabled')
  }

  /** Log one failure per channel until that operation succeeds again. */
  function warnChannel(channel, message, detail) {
    if (warned.has(channel)) return
    warned.add(channel)
    logger?.warn?.(message, detail)
  }

  /** Open one URL through the desktop opener; failures stay off the decision path. */
  async function openUrl(url) {
    if (!openOnClick || typeof url !== 'string' || url === '') return
    const result = await run(openCommand, [url], 5000)
    if (!result.ok) warnChannel('open', 'gnome-notifier: could not open the DSH page with %s', openCommand)
    else warned.delete('open')
  }

  /** Resolve the browser desktop id for the optional focus extension. */
  async function resolveBrowserAppId() {
    if (configuredAppId !== '') return configuredAppId
    if (browserAppIdPromise === undefined) {
      browserAppIdPromise = run('xdg-settings', ['get', 'default-web-browser'], 1500)
        .then(result => (result.ok ? result.stdout.trim() : ''))
        .catch(() => '')
    }
    return browserAppIdPromise
  }

  /** Ask the DSH Focus extension to raise the browser window; undefined when unavailable. */
  async function focusExistingWindow() {
    if (!focusExisting) return undefined
    const appId = await resolveBrowserAppId()
    const result = await run(gdbus, buildFocusArgs(titleMatch, appId), 800)
    if (!result.ok) return undefined
    return parseFocusResult(result.stdout)
  }

  /**
   * Act on a notification: focus the existing browser when possible, otherwise
   * open the Session page. A focused browser means no new tab unless configured.
   * @param {string | undefined} url - Session URL opened by the fallback.
   */
  async function activate(url) {
    const focused = await focusExistingWindow()
    if (focused === 'window' || focused === 'app') {
      if (openWhenFocused) await openUrl(url)
      return
    }
    await openUrl(url)
  }

  /** Answer one parsed monitor signal for a notification this notifier owns. */
  function handleSignal(signal) {
    if (signal.type === 'closed') {
      const entry = byId.get(signal.id)
      if (entry !== undefined) {
        byId.delete(entry.id)
        byKey.delete(entry.key)
      }
      return
    }
    if (signal.type !== 'action') return
    const entry = byId.get(signal.id)
    if (entry === undefined) return
    byId.delete(entry.id)
    byKey.delete(entry.key)
    void activate(entry.url)
  }

  /** Start, or restart after a notification-daemon or monitor failure. */
  function startMonitor() {
    if (disposed || dormant || !openOnClick) return
    let child
    try {
      child = spawn(monitorCommand, MONITOR_ARGS, { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
    } catch (error) {
      warnChannel('monitor', 'gnome-notifier: could not start the notification monitor', error)
      return
    }
    monitor = child
    const parse = createMonitorParser()
    let buffer = ''
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', chunk => {
      buffer += chunk
      for (;;) {
        const newline = buffer.indexOf('\n')
        if (newline === -1) break
        const line = buffer.slice(0, newline).replace(/\r$/, '')
        buffer = buffer.slice(newline + 1)
        const signal = parse(line)
        if (signal !== undefined) handleSignal(signal)
      }
    })
    child.on('error', error => {
      warnChannel('monitor', 'gnome-notifier: notification monitor failed; is dbus-monitor installed?', error)
      monitor = undefined
    })
    child.on('spawn', () => {
      warned.delete('monitor')
      // Only a monitor that stays up counts as healthy; an instantly exiting one keeps backing off.
      clearTimeout(stabilityTimer)
      stabilityTimer = setTimeout(() => {
        stabilityTimer = undefined
        restartDelay = 1000
      }, MONITOR_STABLE_MS)
    })
    child.on('exit', () => {
      monitor = undefined
      clearTimeout(stabilityTimer)
      stabilityTimer = undefined
      if (disposed || dormant) return
      // Ids are unique only per notification-server instance; a restart invalidates our mappings.
      byId.clear()
      byKey.clear()
      clearTimeout(restartTimer)
      const delay = restartDelay
      restartDelay = Math.min(restartDelay * 2, MONITOR_MAX_DELAY_MS)
      restartTimer = setTimeout(() => {
        restartTimer = undefined
        startMonitor()
      }, delay)
    })
  }

  /** Close one tracked notification if it is still the entry stored under its key. */
  async function closeEntry(entry) {
    if (byKey.get(entry.key) !== entry) return
    byKey.delete(entry.key)
    byId.delete(entry.id)
    const result = await run(gdbus, buildCloseArgs(entry.id), 2000)
    if (!result.ok) warnChannel('close', 'gnome-notifier: could not close a notification')
    else warned.delete('close')
  }

  /** Close the notification queued under one key, if it is still open. */
  async function closeKey(key) {
    const entry = byKey.get(key)
    if (entry !== undefined) await closeEntry(entry)
  }

  /** Bound the tracked notification set, preferring to drop finished-turn results. */
  function enforceCap() {
    while (byKey.size > maxPending) {
      const keys = [...byKey.keys()]
      const victim = keys.find(key => key.startsWith('completion:')) ?? keys[0]
      if (victim === undefined) return
      void closeKey(victim)
    }
  }

  /**
   * Show one notification, replacing the entry tracked under `key`.
   * @param {object} payload - formatted notification and its tracking identity.
   * @param {string} payload.key - replacement key, such as `approval:<session>`.
   * @param {string} payload.summary - notification summary.
   * @param {string} payload.body - notification body.
   * @param {readonly string[]} [payload.actions] - alternating action id/label.
   * @param {string} [payload.url] - URL opened by an action.
   * @param {number} [payload.expireTimeout] - server timeout hint.
   * @returns {Promise<{ close: () => Promise<void> }>} handle whose close hides this notification.
   */
  async function announce(payload) {
    const noop = { close: async () => {} }
    if (dormant) return noop
    const replaced = byKey.get(payload.key)?.id
    const body = String(payload.body ?? '').slice(0, MAX_BODY_CHARS)
    const result = await run(gdbus, buildNotifyArgs({
      appName: config.appName,
      replacesId: replaced ?? 0,
      icon,
      summary: payload.summary,
      body,
      actions: payload.actions,
      critical: payload.critical === true,
      expireTimeout: Number.isInteger(payload.expireTimeout) ? payload.expireTimeout : -1,
    }), 3000)
    if (!result.ok) {
      warnChannel('notify', 'gnome-notifier: could not show a notification; is a notification daemon running?', result.error)
      return noop
    }
    warned.delete('notify')
    const id = parseNotifyResult(result.stdout)
    if (id === undefined) {
      warnChannel('notify', 'gnome-notifier: the notification server returned no id')
      return noop
    }
    // A server restart can hand out an id we still track; the new notice owns it now.
    const stale = byId.get(id)
    if (stale !== undefined && stale.key !== payload.key) {
      byId.delete(id)
      byKey.delete(stale.key)
    }
    if (replaced !== undefined) {
      const previous = byId.get(replaced)
      if (previous !== undefined) {
        byId.delete(previous.id)
        byKey.delete(previous.key)
      }
    }
    const entry = { key: payload.key, id, url: payload.url }
    byKey.set(payload.key, entry)
    byId.set(id, entry)
    enforceCap()
    return { close: () => closeEntry(entry) }
  }

  startMonitor()

  return {
    announce,
    /** Stop the monitor, drop all tracking, and hide notices this plugin showed. */
    dispose() {
      if (disposed) return
      disposed = true
      clearTimeout(restartTimer)
      restartTimer = undefined
      clearTimeout(stabilityTimer)
      stabilityTimer = undefined
      if (monitor !== undefined) {
        monitor.removeAllListeners()
        monitor.kill('SIGTERM')
        monitor = undefined
      }
      const entries = [...byKey.values()]
      void Promise.allSettled(entries.map(entry => closeEntry(entry)))
    },
  }
}
