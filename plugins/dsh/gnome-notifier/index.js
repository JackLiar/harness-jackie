/**
 * Host half of the GNOME notifier bundle: turns approvals, user questions, and
 * completed turns into desktop notifications, and closes a notice when its
 * decision resolves.
 * @module @jackie/dsh-gnome-notifier
 */

import z from '@deepseek-ai/schemastery'
import { formatNotification, buildFocusUrl, approvalDetail, questionNotice, isCritical } from './format.js'
import { createNotifier } from './notifier.js'

/** The package's own icon, used when no icon is configured. */
const PACKAGE_ICON = new URL('./icon.svg', import.meta.url).href

/** Turn endings worth a desktop notice; `aborted` and synthetic endings are not. */
const COMPLETION_REASONS = new Set(['completed', 'error', 'max-tokens', 'blocked'])

/** Notification kinds that report a finished turn. */
const RESULT_REASONS = new Set(COMPLETION_REASONS)

/** Plugin Config: presentation and notification switches. */
export const Config = z.object({
  /** Notification copy language. */
  language: z.union([z.const('zh'), z.const('en')]).default('zh'),
  /** Application name shown in every notification. */
  appName: z.string().default('DSH'),
  /** Freedesktop icon name or file URI; empty uses this package's icon. */
  icon: z.string().default(''),
  /** Notify for `approval/request` (sandbox escalation, policy asks, installs). */
  notifyApprovals: z.boolean().default(true),
  /** Notify for `user-questions/request` (ask_user_question, plan review). */
  notifyQuestions: z.boolean().default(true),
  /** Notify when a root Session turn ends. */
  notifyCompletions: z.boolean().default(true),
  /** Let a notification action open the DSH Session page. */
  openOnClick: z.boolean().default(true),
  /** Try the DSH Focus GNOME Shell extension before opening a browser tab. */
  focusExisting: z.boolean().default(true),
  /** Window-title substring the focus extension looks for. */
  titleMatch: z.string().default('DeepSeek Harness'),
  /** Browser desktop id; empty resolves the default browser with xdg-settings. */
  browserAppId: z.string().default(''),
  /** Also open the Session URL after a successful focus, adding a tab. */
  openWhenFocused: z.boolean().default(false),
  /** Which notices use critical urgency and stay on screen until handled: all, decisions, or none. */
  critical: z.union([z.const('all'), z.const('decisions'), z.const('none')]).default('all'),
  /** gdbus executable name or absolute path. */
  gdbusCommand: z.string().default('gdbus'),
  /** dbus-monitor executable used to observe click and close signals. */
  monitorCommand: z.string().default('dbus-monitor'),
  /** Desktop opener for the click action. */
  openCommand: z.string().default('xdg-open'),
  /** Detail character budget in a notification body. */
  maxBodyChars: z.number().default(180),
  /** Most tracked notifications before the oldest is closed. */
  maxPending: z.number().default(12),
})

/** Services whose seams this plugin observes. */
export const inject = ['approval', 'userQuestions']

/** Best-effort basename of one directory spelling. */
function basenameOf(path) {
  if (typeof path !== 'string' || path === '') return undefined
  const parts = path.split(/[\\/]/).filter(Boolean)
  return parts.length === 0 ? undefined : parts[parts.length - 1]
}

/** Whether a Session is a delegated child, which this plugin does not announce. */
function isSubagentSession(session) {
  return session?.header?.origin === 'subagent' || (session?.header?.delegationDepth ?? 0) > 0
}

/**
 * Mount the three notification sources.
 * @param {import('@deepseek-ai/cordis').Context} ctx - plugin context.
 * @param {object} config - parsed Config.
 */
export function apply(ctx, config) {
  const language = config.language === 'en' ? 'en' : 'zh'
  const notifier = createNotifier({
    config,
    icon: typeof config.icon === 'string' && config.icon !== '' ? config.icon : PACKAGE_ICON,
    logger: ctx.logger,
  })
  ctx.effect(() => () => notifier.dispose(), 'gnome-notifier: notifier')

  /** The Session's accepted title, when one exists. */
  const titleOf = session => {
    try {
      const title = ctx.get('sessionTitle')?.get(session)?.title
      return typeof title === 'string' && title.trim() !== '' ? title.trim() : undefined
    } catch {
      return undefined
    }
  }

  /** The Session's effective working directory. */
  const directoryOf = session => {
    try {
      const current = ctx.get('workingDirectory')?.get(session)
      if (typeof current === 'string' && current !== '') return current
    } catch {}
    const header = session?.header?.cwd
    return typeof header === 'string' && header !== '' ? header : undefined
  }

  /** The registered Workspace title containing this Session's directory. */
  const workspaceOf = async session => {
    const directory = directoryOf(session)
    const registry = ctx.get('workspaceRegistry')
    if (directory === undefined || registry === undefined) return basenameOf(directory)
    try {
      const exact = registry.list().find(item => item.path === directory)
      if (exact !== undefined) return exact.title
    } catch {}
    try {
      const resolved = await registry.resolveByPath(directory)
      if (resolved !== undefined) return resolved.title
    } catch {}
    return basenameOf(directory)
  }

  /** Session text used beside the Workspace. */
  const sessionLabel = session => {
    const title = titleOf(session)
    if (title !== undefined) return title
    const directory = directoryOf(session)
    const id = session?.id === undefined ? 'session' : String(session.id).slice(0, 8)
    const base = basenameOf(directory)
    return base === undefined ? id : `${base} · ${id}`
  }

  /** The click-through URL for this Session. */
  const focusUrl = session => {
    if (session?.id === undefined) return undefined
    try {
      const base = ctx.get('webApp')?.getAdvertisedUrl()
      if (typeof base !== 'string' || base === '') return undefined
      return buildFocusUrl(base, String(session.id))
    } catch {
      return undefined
    }
  }

  /**
   * Show one notification; never throws and closes when the decision resolves.
   * @param {string} kind - notification kind.
   * @param {object | undefined} session - owning Session.
   * @param {string | undefined} detail - one-line detail.
   * @returns {{ close: () => Promise<void> }} handle.
   */
  const announce = (kind, session, detail) => {
    const sessionId = session?.id === undefined ? 'unknown' : String(session.id)
    const key = RESULT_REASONS.has(kind) ? `completion:${sessionId}` : `${kind}:${sessionId}`
    const operation = (async () => {
      const workspace = await workspaceOf(session)
      const url = focusUrl(session)
      const payload = formatNotification({
        kind,
        language,
        appName: config.appName,
        workspace,
        session: sessionLabel(session),
        detail,
        open: config.openOnClick !== false && url !== undefined,
        maxBodyChars: config.maxBodyChars,
      })
      return notifier.announce({
        key,
        ...payload,
        url,
        // Critical urgency makes GNOME keep the banner on screen until the user acts or dismisses it.
        critical: isCritical(kind, config.critical),
        // Ask the server to keep decision notices; only servers honouring it keep them on screen.
        expireTimeout: RESULT_REASONS.has(kind) ? -1 : 0,
      })
    })()
    operation.catch(error => {
      ctx.logger?.warn?.('gnome-notifier: could not show a notification', error)
    })
    return {
      close: () => operation.then(handle => handle.close()).catch(() => {}),
    }
  }

  ctx.on('approval/request', async (request, next) => {
    if (config.notifyApprovals === false) return next()
    if (isSubagentSession(request?.agent?.session)) return next()
    let handle
    try {
      handle = announce('approval', request?.agent?.session, approvalDetail(request, language))
    } catch (error) {
      ctx.logger?.warn?.('gnome-notifier: approval notification failed', error)
    }
    try {
      return await next()
    } finally {
      void handle?.close()
    }
  }, { prepend: true })

  ctx.on('user-questions/request', async (request, next) => {
    if (config.notifyQuestions === false) return next()
    if (isSubagentSession(request?.agent?.session)) return next()
    const notice = questionNotice(request?.questions, language)
    let handle
    try {
      handle = announce(notice.kind, request?.agent?.session, notice.detail)
    } catch (error) {
      ctx.logger?.warn?.('gnome-notifier: question notification failed', error)
    }
    try {
      return await next()
    } finally {
      void handle?.close()
    }
  }, { prepend: true })

  ctx.on('session/event', (session, event) => {
    if (config.notifyCompletions === false) return
    if (event?.type !== 'turn/end') return
    const reason = event.data?.reason
    if (reason === null || typeof reason !== 'object' || !COMPLETION_REASONS.has(reason.kind)) return
    if (isSubagentSession(session)) return
    try {
      announce(reason.kind, session, reason.kind === 'error' ? reason.error?.message : undefined)
    } catch (error) {
      ctx.logger?.warn?.('gnome-notifier: completion notification failed', error)
    }
  })
}
