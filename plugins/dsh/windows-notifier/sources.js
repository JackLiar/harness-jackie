/**
 * Notification sources for the Windows notifier: approvals, user questions,
 * and completed root turns, plus the workspace/session labels and toast
 * payload assembly that the Host plugin wires onto a context.
 * @module @jackie/dsh-windows-notifier/sources
 */

import {
  TOAST_GROUP,
  actionLabel,
  approvalDetail,
  buildLaunchTarget,
  buildToastXml,
  formatNotification,
  isDesktopHost,
  isSticky,
  questionNotice,
  toastTag,
} from './format.js'
import { workspaceTitleOf } from './workspace.js'

/** Turn endings worth a notice; `aborted` and synthetic endings are not. */
const COMPLETION_REASONS = new Set(['completed', 'error', 'max-tokens', 'blocked'])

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
 * Mount the three notification sources on a context.
 * @param {import('@deepseek-ai/cordis').Context} ctx - plugin context.
 * @param {object} config - parsed Config.
 * @param {{ show: (payload: object) => Promise<boolean>, close: (payload: object) => Promise<boolean> }} notifier - toast transport.
 * @param {{ desktop?: boolean }} [host] - Host kind used for toast activation.
 * @returns {{ dispose: () => Promise<unknown[]> }} cleanup for notices shown by this mount.
 */
export function createSources(ctx, config, notifier, host = { desktop: isDesktopHost() }) {
  const language = config.language === 'en' ? 'en' : 'zh'
  const active = new Map()
  const queues = new Map()

  /**
   * Serialize show and close work for one notification key. A close that
   * belongs to an old notice must finish before the replacement show with the
   * same tag runs, or it could remove the new toast.
   * @param {string} key - notification key.
   * @param {() => Promise<unknown>} task - work to run after earlier tasks.
   * @returns {Promise<unknown>} this task's result.
   */
  const enqueue = (key, task) => {
    const previous = queues.get(key) ?? Promise.resolve()
    const next = previous.catch(() => {}).then(task)
    const tail = next.catch(() => {})
    queues.set(key, tail)
    void tail.then(() => {
      if (queues.get(key) === tail) queues.delete(key)
    })
    return next
  }

  /**
   * Resolve the Session behind an approval/question Agent. DSH 0.4 Agents
   * expose only an id, while older shapes carried the Session directly.
   * @param {{ id?: unknown, session?: unknown } | undefined} agent - event Agent.
   * @returns {object | undefined} owning Session.
   */
  const sessionOf = agent => {
    if (agent?.session !== undefined) return agent.session
    if (agent?.id === undefined) return undefined
    try {
      return ctx.get('sessions')?.get(agent.id)
    } catch {
      return undefined
    }
  }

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

  /** The registered Workspace title whose main directory is this Session's directory. */
  const workspaceOf = async session => {
    const directory = directoryOf(session)
    const title = await workspaceTitleOf(ctx.get('workspaceRegistry'), directory)
    return title ?? basenameOf(directory)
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
    let base
    try {
      base = ctx.get('webApp')?.getAdvertisedUrl()
    } catch {}
    return buildLaunchTarget({
      desktop: host?.desktop === true,
      baseUrl: typeof base === 'string' ? base : undefined,
      sessionId: String(session.id),
    })
  }

  /**
   * Show one notification; never throws and tracks the notice by its key.
   * @param {string} kind - notification kind.
   * @param {object | undefined} session - owning Session.
   * @param {string | undefined} detail - one-line detail.
   * @returns {{ close: () => Promise<void> }} handle that removes this notice if still current.
   */
  const announce = (kind, session, detail) => {
    const sessionId = session?.id === undefined ? 'unknown' : String(session.id)
    const key = COMPLETION_REASONS.has(kind) ? `completion:${sessionId}` : `${kind}:${sessionId}`
    const tag = toastTag(key)
    const entry = { tag, group: TOAST_GROUP, operation: undefined }
    active.set(key, entry)
    const operation = enqueue(key, async () => {
      const workspace = await workspaceOf(session)
      const url = config.openOnClick === false ? undefined : focusUrl(session)
      const formatted = formatNotification({
        kind,
        language,
        appName: config.appName,
        workspace,
        session: sessionLabel(session),
        detail,
        maxBodyChars: config.maxBodyChars,
      })
      const xml = buildToastXml({
        title: formatted.title,
        lines: formatted.lines,
        url,
        actionLabel: actionLabel(kind, language),
        sticky: isSticky(kind, config.sticky),
      })
      await notifier.show({ xml, tag, group: TOAST_GROUP })
    })
    entry.operation = operation.catch(error => {
      ctx.logger?.warn?.('windows-notifier: could not show a notification', error)
    })
    return {
      close: async () => {
        if (active.get(key) !== entry) return
        active.delete(key)
        await enqueue(key, async () => {
          await entry.operation
          await notifier.close({ tag, group: TOAST_GROUP })
        })
      },
    }
  }

  ctx.on('approval/request', async (request, next) => {
    if (config.notifyApprovals === false) return next()
    const session = sessionOf(request?.agent)
    if (isSubagentSession(session)) return next()
    let handle
    try {
      handle = announce('approval', session, approvalDetail(request, language))
    } catch (error) {
      ctx.logger?.warn?.('windows-notifier: approval notification failed', error)
    }
    try {
      return await next()
    } finally {
      void handle?.close()
    }
  }, { prepend: true })

  ctx.on('user-questions/request', async (request, next) => {
    if (config.notifyQuestions === false) return next()
    const session = sessionOf(request?.agent)
    if (isSubagentSession(session)) return next()
    const notice = questionNotice(request?.questions, language)
    let handle
    try {
      handle = announce(notice.kind, session, notice.detail)
    } catch (error) {
      ctx.logger?.warn?.('windows-notifier: question notification failed', error)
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
      ctx.logger?.warn?.('windows-notifier: completion notification failed', error)
    }
  })

  return {
    /** Remove every toast this mount still tracks. */
    dispose: async () => {
      const entries = [...active.entries()]
      active.clear()
      return Promise.allSettled(entries.map(([key, entry]) => enqueue(key, async () => {
        await entry.operation
        await notifier.close({ tag: entry.tag, group: entry.group })
      })))
    },
  }
}
