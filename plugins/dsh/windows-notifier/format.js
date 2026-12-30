/**
 * Pure formatting and Windows toast XML helpers for the Windows notifier:
 * notification copy, XML escaping, the toast body, the Session focus URL, and
 * the deterministic tag used to replace or remove a notification.
 *
 * @module @jackie/dsh-windows-notifier/format
 */
import { createHash } from 'node:crypto'

/** Notification type labels by kind and language. */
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

/** Windows toast group shared by every notice from this plugin. */
export const TOAST_GROUP = 'dsh'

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

/** Normalize an unknown notification kind to the completed fallback. */
function normalizeKind(kind) {
  return RESULT_KINDS.has(kind) || TYPE_LABELS[kind] !== undefined ? kind : 'completed'
}

/**
 * Format one notification's title and body lines.
 * @param {object} input - notification identity and resolved labels.
 * @param {string} input.kind - notification kind.
 * @param {string} input.language - `zh` or `en`.
 * @param {string} [input.appName] - application name shown in the title.
 * @param {string} [input.workspace] - resolved Workspace title.
 * @param {string} [input.session] - resolved Session title, or a fallback label.
 * @param {string} [input.detail] - one-line event detail.
 * @param {number} [input.maxBodyChars] - detail budget.
 * @returns {{ title: string, lines: string[] }} plain, unescaped toast text.
 */
export function formatNotification(input) {
  const language = input.language === 'en' ? 'en' : 'zh'
  const kind = normalizeKind(input.kind)
  const appName = typeof input.appName === 'string' && input.appName.trim() !== '' ? input.appName.trim() : 'DSH'
  const workspace = truncate(oneLine(input.workspace), 80)
  const session = truncate(oneLine(input.session), 80)
  const fallbackDetail = DEFAULT_DETAIL[kind]?.[language] ?? ''
  const requested = Number.isFinite(input.maxBodyChars) ? Math.floor(input.maxBodyChars) : 180
  const detail = truncate(oneLine(input.detail) || fallbackDetail, Math.min(Math.max(requested, 40), 900))
  const where = [workspace, session].filter(value => value !== '').join(' · ')
  const lines = [where, detail].filter(line => line !== '')
  return { title: `${appName} · ${typeLabel(kind, language)}`, lines }
}

/**
 * Localized label for the toast's session action.
 * @param {string} kind - notification kind.
 * @param {string} language - `zh` or `en`.
 * @returns {string} action label.
 */
export function actionLabel(kind, language) {
  const effective = normalizeKind(kind)
  if (RESULT_KINDS.has(effective)) return language === 'en' ? 'View result' : '查看结果'
  return language === 'en' ? 'Open' : '打开'
}

/**
 * Whether a notification should stay on screen until handled.
 * @param {string} kind - notification kind.
 * @param {string} mode - `all`, `decisions`, or `none`.
 * @returns {boolean} whether to use the toast reminder scenario.
 */
export function isSticky(kind, mode) {
  if (mode === 'all') return true
  if (mode !== 'decisions') return false
  return !RESULT_KINDS.has(kind)
}

/**
 * Escape text for XML element content and double-quoted attributes.
 * @param {unknown} value - raw value.
 * @returns {string} XML-safe text.
 */
export function xmlEscape(value) {
  let valid = ''
  for (const char of String(value ?? '')) {
    const code = char.codePointAt(0)
    if (code === 0x9 || code === 0xA || code === 0xD
      || (code >= 0x20 && code <= 0xD7FF)
      || (code >= 0xE000 && code <= 0xFFFD)
      || (code >= 0x10000 && code <= 0x10FFFF)) valid += char
  }
  return valid
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

/**
 * Build the Windows toast XML for one notification.
 * @param {object} input - toast content.
 * @param {string} input.title - toast title.
 * @param {readonly string[]} [input.lines] - body lines.
 * @param {string} [input.url] - URL opened by protocol activation.
 * @param {string} [input.actionLabel] - action button label.
 * @param {boolean} [input.sticky] - use `scenario="reminder"`.
 * @returns {string} toast XML.
 */
export function buildToastXml(input) {
  const url = typeof input.url === 'string' && input.url !== '' ? input.url : undefined
  const attrs = []
  if (url !== undefined) attrs.push(`launch="${xmlEscape(url)}" activationType="protocol"`)
  if (input.sticky === true) attrs.push('scenario="reminder"')
  const texts = [input.title, ...(Array.isArray(input.lines) ? input.lines : [])]
    .filter(text => typeof text === 'string' && text !== '')
    .map(text => `<text>${xmlEscape(text)}</text>`)
    .join('')
  const action = url !== undefined && typeof input.actionLabel === 'string' && input.actionLabel !== ''
    ? `<actions><action content="${xmlEscape(input.actionLabel)}" arguments="${xmlEscape(url)}" activationType="protocol" /></actions>`
    : ''
  const spacing = attrs.length === 0 ? '' : ` ${attrs.join(' ')}`
  return `<toast${spacing}><visual><binding template="ToastGeneric">${texts}</binding></visual>${action}</toast>`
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

/** The URI that focuses an already running DSH desktop app without opening a browser. */
export const DSH_OPEN_URL = 'dsh://open'

/**
 * Whether this Host is the DSH desktop app's Electron process in Node mode.
 * A plain Node Host on Windows (`dsh web`) has no `versions.electron`.
 * @param {object} [environment] - detection inputs.
 * @param {NodeJS.Platform} [environment.platform] - `process.platform`.
 * @param {NodeJS.ProcessVersions} [environment.versions] - `process.versions`.
 * @returns {boolean} whether the Host runs inside the DSH desktop app.
 */
export function isDesktopHost({ platform = process.platform, versions = process.versions } = {}) {
  return platform === 'win32' && typeof versions?.electron === 'string' && versions.electron !== ''
}

/**
 * Choose what a toast activation opens. The desktop app is focused through
 * its `dsh:` protocol; a browser page gets the Session focus fragment.
 * @param {object} input - activation context.
 * @param {boolean} input.desktop - whether the Host runs inside the desktop app.
 * @param {string} [input.baseUrl] - advertised Web GUI URL for browser pages.
 * @param {string} [input.sessionId] - Session to select.
 * @returns {string | undefined} protocol URL, focus URL, or undefined.
 */
export function buildLaunchTarget({ desktop, baseUrl, sessionId } = {}) {
  if (sessionId === undefined || sessionId === null || String(sessionId) === '') return undefined
  if (desktop === true) return DSH_OPEN_URL
  if (typeof baseUrl !== 'string' || baseUrl === '') return undefined
  return buildFocusUrl(baseUrl, sessionId)
}

/**
 * The deterministic Windows toast tag for one notification key. Toast tags are
 * limited to 16 characters, so the key is hashed rather than used verbatim.
 * @param {string} key - stable notification identity.
 * @returns {string} 16 hexadecimal characters.
 */
export function toastTag(key) {
  return createHash('sha256').update(String(key)).digest('hex').slice(0, 16)
}
