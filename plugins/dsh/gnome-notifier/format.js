/**
 * Pure formatting and D-Bus text helpers for the GNOME notifier: notification
 * copy, markup/GVariant escaping, gdbus argument lists, monitor line parsing,
 * and the `#dsh-focus=` URL contract.
 *
 * Imports nothing so the Host plugin and `node --test` can share it.
 * @module @jackie/dsh-gnome-notifier/format
 */

/** Type labels by notification kind and language. */
const TYPE_LABELS = {
  approval: { zh: '需要审批', en: 'Approval needed' },
  'plan-review': { zh: '计划待审', en: 'Plan review' },
  question: { zh: '等待回答', en: 'Answer needed' },
  completed: { zh: '任务完成', en: 'Turn completed' },
  error: { zh: '任务出错', en: 'Turn failed' },
  'max-tokens': { zh: '输出上限', en: 'Output limit' },
  blocked: { zh: '已阻止', en: 'Blocked' },
}

/** Kinds that are informational results rather than pending decisions. */
const RESULT_KINDS = new Set(['completed', 'error', 'max-tokens', 'blocked'])

/** Default detail line when the caller supplies none. */
const DEFAULT_DETAIL = {
  approval: { zh: '需要你批准', en: 'Waiting for your approval' },
  'plan-review': { zh: '有一份计划等待评审', en: 'A plan awaits review' },
  question: { zh: '有一个问题等待回答', en: 'A question awaits an answer' },
  completed: { zh: '本轮已完成，可查看结果', en: 'This turn finished; view the result' },
  error: { zh: '回合因错误结束', en: 'The turn ended with an error' },
  'max-tokens': { zh: '输出达到上限', en: 'The turn reached its output limit' },
  blocked: { zh: '回合被阻止', en: 'The turn was blocked' },
}

/**
 * One user-facing label, falling back to `zh`.
 * @param {string} kind - notification kind.
 * @param {string} language - `zh` or `en`.
 * @returns {string} the label.
 */
export function typeLabel(kind, language) {
  const labels = TYPE_LABELS[kind] ?? TYPE_LABELS.completed
  return labels[language] ?? labels.zh
}

/**
 * Collapse whitespace and newlines into one display line.
 * @param {string} text - raw text.
 * @returns {string} single-line text.
 */
export function oneLine(text) {
  return String(text ?? '').replace(/\s*\r?\n\s*/g, ' · ').replace(/\s{2,}/g, ' ').trim()
}

/**
 * Truncate by code units with an ellipsis.
 * @param {string} text - already single-line text.
 * @param {number} max - maximum length.
 * @returns {string} the bounded text.
 */
export function truncate(text, max) {
  const limit = Number.isFinite(max) && max > 4 ? Math.floor(max) : 180
  return text.length <= limit ? text : `${text.slice(0, limit - 1).trimEnd()}…`
}

/**
 * Escape notification markup characters; GNOME renders the body as markup.
 * @param {string} text - plain text.
 * @returns {string} markup-safe text.
 */
export function escapeMarkup(text) {
  return String(text ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/**
 * Format the notification summary and body, plus the freedesktop action list.
 * @param {object} input - notification identity and resolved labels.
 * @param {string} input.kind - notification kind.
 * @param {string} input.language - `zh` or `en`.
 * @param {string} [input.appName] - application name shown in the summary.
 * @param {string} [input.workspace] - resolved Workspace title.
 * @param {string} [input.session] - resolved Session title, or a fallback label.
 * @param {string} [input.detail] - one-line event detail.
 * @param {boolean} [input.open] - whether a click opens the Session page.
 * @param {number} [input.maxBodyChars] - detail budget.
 * @returns {{ summary: string, body: string, actions: string[] }} payload parts.
 */
export function formatNotification(input) {
  const language = input.language === 'en' ? 'en' : 'zh'
  const kind = RESULT_KINDS.has(input.kind) || TYPE_LABELS[input.kind] !== undefined ? input.kind : 'completed'
  const appName = typeof input.appName === 'string' && input.appName.trim() !== '' ? input.appName.trim() : 'DSH'
  const workspace = truncate(oneLine(input.workspace), 80)
  const session = truncate(oneLine(input.session), 80)
  const fallbackDetail = DEFAULT_DETAIL[kind]?.[language] ?? ''
  const requested = Number.isFinite(input.maxBodyChars) ? Math.floor(input.maxBodyChars) : 180
  const detail = truncate(oneLine(input.detail) || fallbackDetail, Math.min(Math.max(requested, 40), 900))
  const where = [workspace, session].filter(value => value !== '').join(' · ')
  const lines = [where, detail].filter(line => line !== '')
  const summary = `${appName} · ${typeLabel(kind, language)}`
  const body = lines.map(escapeMarkup).join('\n')
  const open = input.open === true
  const openLabel = RESULT_KINDS.has(kind)
    ? (language === 'en' ? 'View result' : '查看结果')
    : (language === 'en' ? 'Open' : '打开')
  const actions = open ? ['default', openLabel, 'open', openLabel] : []
  return { summary, body, actions }
}

/**
 * The first Markdown heading line of a plan document, if it has one.
 * @param {string} markdown - reviewed plan text.
 * @returns {string | undefined} the heading text.
 */
export function planHeading(markdown) {
  if (typeof markdown !== 'string') return undefined
  const match = /^#{1,6}\s+(.+)$/m.exec(markdown)
  return match === null ? undefined : match[1].trim()
}

/**
 * Join one line per part with the language's colon.
 * @param {readonly (string | undefined)[]} parts - already trimmed parts.
 * @param {string} language - `zh` or `en`.
 * @returns {string} the combined detail.
 */
function joinDetail(parts, language) {
  const separator = language === 'en' ? ': ' : '：'
  return parts
    .filter(part => typeof part === 'string' && part.trim() !== '')
    .map(part => part.trim())
    .join(separator)
}

/**
 * One-line summary of a tool approval request.
 * @param {object} request - `approval/request` payload.
 * @param {string} language - `zh` or `en`.
 * @returns {string} tool and reason text.
 */
export function approvalDetail(request, language) {
  const display = request?.displayReason
  const localized = display === null || typeof display !== 'object' ? undefined : display[language] ?? display.en
  const reason = typeof localized === 'string' && localized.trim() !== ''
    ? localized
    : typeof request?.reason === 'string' && request.reason.trim() !== ''
      ? request.reason
      : undefined
  return joinDetail([typeof request?.toolName === 'string' ? request.toolName : undefined, reason], language)
}

/**
 * Classify a user-questions request and summarize its first question.
 * @param {readonly object[]} questions - `user-questions/request` questions.
 * @param {string} language - `zh` or `en`.
 * @returns {{ kind: 'plan-review' | 'approval' | 'question', detail: string }} notice identity.
 */
export function questionNotice(questions, language) {
  const list = Array.isArray(questions) ? questions : []
  const question = list[0]
  if (question === null || typeof question !== 'object') return { kind: 'question', detail: '' }
  const intent = question.intent?.kind
  const kind = intent === 'plan-review' ? 'plan-review' : intent === 'approval' ? 'approval' : 'question'
  const parts = []
  if (kind === 'plan-review') {
    const heading = planHeading(question.detail)
    if (heading !== undefined && heading !== '') parts.push(heading)
  }
  if (typeof question.header === 'string' && question.header !== question.question) parts.push(question.header)
  if (typeof question.question === 'string') parts.push(question.question)
  let detail = joinDetail(parts, language)
  if (list.length > 1) detail = `${detail}${detail === '' ? '' : ' '}(+${list.length - 1})`
  return { kind, detail }
}

/**
 * Quote one string as GVariant text with escapes, rejecting embedded NUL.
 * @param {string} value - plain string.
 * @returns {string} a single-quoted GVariant string literal.
 */
export function gvariantString(value) {
  const text = String(value ?? '').replace(/\0/g, '')
  return `'${text.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t')}'`
}

/**
 * Whether a notification kind should use the critical urgency that GNOME keeps
 * on screen until the user acts or dismisses it.
 * @param {string} kind - notification kind.
 * @param {string} mode - `all`, `decisions`, or `none`.
 * @returns {boolean} whether to send `urgency=critical`.
 */
export function isCritical(kind, mode) {
  if (mode === 'all') return true
  if (mode !== 'decisions') return false
  return !RESULT_KINDS.has(kind)
}

/**
 * Build the gdbus argv for one `Notify` call.
 * @param {object} input - call payload.
 * @param {string} input.appName - application name.
 * @param {number} [input.replacesId] - notification id to replace.
 * @param {string} [input.icon] - icon name or file URI.
 * @param {string} input.summary - notification summary.
 * @param {string} input.body - notification body (already markup-safe).
 * @param {readonly string[]} [input.actions] - alternating action id/label.
 * @param {boolean} [input.critical] - request persistent, critical urgency.
 * @param {number} [input.expireTimeout] - server timeout in milliseconds.
 * @returns {string[]} argv for `gdbus call`.
 */
export function buildNotifyArgs(input) {
  const replaces = Number.isInteger(input.replacesId) && input.replacesId > 0 ? input.replacesId : 0
  const actions = Array.isArray(input.actions) ? input.actions : []
  const hints = input.critical === true ? "@a{sv} {'urgency': <byte 2>}" : '@a{sv} {}'
  return [
    'call',
    '--session',
    '--dest', 'org.freedesktop.Notifications',
    '--object-path', '/org/freedesktop/Notifications',
    '--method', 'org.freedesktop.Notifications.Notify',
    gvariantString(input.appName ?? 'DSH'),
    `uint32 ${replaces}`,
    gvariantString(input.icon ?? ''),
    gvariantString(input.summary ?? ''),
    gvariantString(input.body ?? ''),
    `[${actions.map(gvariantString).join(', ')}]`,
    hints,
    `int32 ${Number.isInteger(input.expireTimeout) ? input.expireTimeout : -1}`,
  ]
}

/**
 * Build the gdbus argv for closing one notification.
 * @param {number} id - notification id.
 * @returns {string[]} argv for `gdbus call`.
 */
export function buildCloseArgs(id) {
  return [
    'call',
    '--session',
    '--dest', 'org.freedesktop.Notifications',
    '--object-path', '/org/freedesktop/Notifications',
    '--method', 'org.freedesktop.Notifications.CloseNotification',
    `uint32 ${Number.isInteger(id) ? id : 0}`,
  ]
}

/**
 * Read the notification id out of a `gdbus call` answer such as `(uint32 7,)`.
 * @param {string} stdout - command output.
 * @returns {number | undefined} the id.
 */
export function parseNotifyResult(stdout) {
  const match = /\(uint32\s+(\d+),?\)/.exec(String(stdout ?? ''))
  return match === null ? undefined : Number(match[1])
}

/**
 * Create a line parser for `dbus-monitor` notification signals. GNOME Shell
 * emits these from a connection that is not the well-known name owner, so a
 * `gdbus monitor --dest` filter misses them; `dbus-monitor` with an interface
 * match sees them.
 * @returns {(line: string) => ({ type: 'action', id: number, action: string } | { type: 'closed', id: number, reason: number } | undefined)} stateful parser.
 */
export function createMonitorParser() {
  let member
  let args = []
  const reset = () => {
    member = undefined
    args = []
  }
  return line => {
    const text = String(line ?? '')
    const header = /interface=org\.freedesktop\.Notifications;\s*member=(ActionInvoked|NotificationClosed)\b/.exec(text)
    if (header !== null) {
      member = header[1]
      args = []
      return undefined
    }
    if (/^(?:signal|method call|method return|error)\b/.test(text)) {
      reset()
      return undefined
    }
    if (member === undefined) return undefined
    const number = /^\s*uint32\s+(\d+)\s*$/.exec(text)
    if (number !== null) {
      args.push(Number(number[1]))
    } else {
      const string = /^\s*string\s+"((?:[^"\\]|\\.)*)"\s*$/.exec(text)
      if (string === null) {
        if (text.trim() !== '') reset()
        return undefined
      }
      args.push(string[1].replace(/\\(.)/g, '$1'))
    }
    if (member === 'ActionInvoked' && args.length === 2) {
      const [id, action] = args
      reset()
      return { type: 'action', id, action }
    }
    if (member === 'NotificationClosed' && args.length === 2) {
      const [id, reason] = args
      reset()
      return { type: 'closed', id, reason }
    }
    return undefined
  }
}

/**
 * Build the gdbus argv that asks the DSH Focus GNOME Shell extension to focus
 * the DeepSeek Harness browser window.
 * @param {string} title - window-title substring to prefer.
 * @param {string} appId - desktop id of the browser.
 * @returns {string[]} argv for `gdbus call`.
 */
export function buildFocusArgs(title, appId) {
  return [
    'call',
    '--session',
    '--dest', 'org.jackie.DshFocus',
    '--object-path', '/org/jackie/DshFocus',
    '--method', 'org.jackie.DshFocus.Activate',
    gvariantString(title),
    gvariantString(appId),
  ]
}

/**
 * Read the DSH Focus activation result, such as `('window',)`.
 * @param {string} stdout - gdbus output.
 * @returns {'window' | 'app' | 'none' | undefined} the focused target.
 */
export function parseFocusResult(stdout) {
  const match = /\('(window|app|none)',\)/.exec(String(stdout ?? ''))
  return match === null ? undefined : match[1]
}

/**
 * Build the click-through URL for one Session.
 * @param {string} baseUrl - advertised Web GUI URL.
 * @param {string} sessionId - Session to select.
 * @returns {string} absolute URL carrying the `dsh-focus` fragment.
 */
export function buildFocusUrl(baseUrl, sessionId) {
  const url = new URL(baseUrl)
  url.hash = `dsh-focus=${encodeURIComponent(String(sessionId))}`
  return url.href
}

/**
 * Read the Session id from a `#dsh-focus=` fragment.
 * @param {string} hash - `location.hash`, with or without `#`.
 * @returns {string | undefined} the decoded Session id.
 */
export function parseFocusHash(hash) {
  const text = String(hash ?? '').replace(/^#/, '')
  if (text === '') return undefined
  for (const part of text.split('&')) {
    const index = part.indexOf('dsh-focus=')
    if (index !== 0) continue
    const raw = part.slice('dsh-focus='.length)
    if (raw === '') return undefined
    try {
      return decodeURIComponent(raw)
    } catch {
      return undefined
    }
  }
  return undefined
}
