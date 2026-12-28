/** Pure request validation and legacy marker path helpers for permanent Session deletion. */
import { basename, dirname, isAbsolute } from 'node:path'

/** Marker file written by older plugin versions while cleanup waited for a restart. */
export const DELETE_MARKER = '.dsh-delete-pending'

/** One request or marker scan can name at most this many characters of Session id. */
const MAX_SESSION_ID = 160

/** A Session id never carries a path separator or control character. */
const UNSAFE_SESSION_ID = /[\\/\u0000-\u001f\u007f]/

/** Error carrying the HTTP status the delete endpoint should answer. */
export class DeleteError extends Error {
  /**
   * @param {string} message - user-facing reason.
   * @param {number} status - HTTP status code.
   */
  constructor(message, status) {
    super(message)
    this.name = 'DeleteError'
    this.status = status
  }
}

/**
 * Whether an exact value is usable as a Session id. The shape is deliberately
 * not fixed to one prefix or UUID form; DSH itself decides which ids exist.
 * @param {unknown} value - candidate id.
 * @returns {boolean} whether the id is usable.
 */
export function isSessionId(value) {
  return typeof value === 'string'
    && value.length > 0
    && value.length <= MAX_SESSION_ID
    && value !== '.'
    && value !== '..'
    && !UNSAFE_SESSION_ID.test(value)
}

/**
 * Resolve the Session's own storage directory from a persistence snapshot.
 * Used only to find a marker left by older plugin versions; new deletions go
 * through DSH's own Session deletion API.
 * @param {object} snapshot - persistence snapshot with a `location`.
 * @returns {string} absolute Session directory.
 * @throws {DeleteError} when the snapshot has no safe materialized directory.
 */
export function sessionDirectory(snapshot) {
  const id = snapshot?.header?.id
  const location = snapshot?.location
  if (!isSessionId(id)) {
    throw new DeleteError('会话标识无效，无法定位日志目录', 409)
  }
  if (location?.kind !== 'jsonl' || typeof location.path !== 'string' || !isAbsolute(location.path)) {
    throw new DeleteError('该会话没有可删除的落盘日志', 409)
  }
  const directory = dirname(location.path)
  if (basename(directory) !== id) {
    throw new DeleteError('会话日志目录与会话标识不匹配，已拒绝删除', 409)
  }
  if (directory === dirname(directory)) {
    throw new DeleteError('拒绝删除文件系统根目录', 409)
  }
  if (basename(dirname(directory)) === '') {
    throw new DeleteError('会话日志目录缺少项目父目录，已拒绝删除', 409)
  }
  return directory
}

/**
 * Validate the delete endpoint's JSON body.
 * @param {unknown} body - parsed request body.
 * @returns {{ sessionId: string, currentSessionId: string }} the target and caller Session ids.
 * @throws {DeleteError} for malformed input or a self-delete attempt.
 */
export function parseDeleteRequest(body) {
  if (typeof body !== 'object' || body === null) {
    throw new DeleteError('请求体必须是 JSON 对象', 400)
  }
  const sessionId = body.sessionId
  const current = body.currentSessionId
  if (!isSessionId(sessionId)) {
    throw new DeleteError('sessionId 无效', 400)
  }
  if (!isSessionId(current)) {
    throw new DeleteError('currentSessionId 无效', 400)
  }
  if (sessionId === current) {
    throw new DeleteError('不能删除当前正在查看的会话', 409)
  }
  return { sessionId, currentSessionId: current }
}

/**
 * Whether deleting `rootId` would also delete `currentId`. DSH's permanent
 * deletion follows `parentSession` only into `subagent` and `side` children,
 * so an ordinary fork or rewind child stays out of the set.
 * @param {string} rootId - Session the delete request targets.
 * @param {string} currentId - Session the user is currently viewing.
 * @param {readonly object[]} headers - known Session headers.
 * @returns {boolean} whether the deletion set includes `currentId`.
 */
export function deletionIncludesSession(rootId, currentId, headers) {
  if (rootId === currentId) return true
  const children = new Map()
  for (const header of headers) {
    if (typeof header?.id !== 'string' || typeof header?.parentSession !== 'string') continue
    if (header.origin !== 'subagent' && header.origin !== 'side') continue
    const siblings = children.get(header.parentSession)
    if (siblings === undefined) children.set(header.parentSession, [header.id])
    else if (!siblings.includes(header.id)) siblings.push(header.id)
  }
  const seen = new Set([rootId])
  const queue = [rootId]
  for (let index = 0; index < queue.length; index += 1) {
    for (const child of children.get(queue[index]) ?? []) {
      if (child === currentId) return true
      if (seen.has(child)) continue
      seen.add(child)
      queue.push(child)
    }
  }
  return false
}
