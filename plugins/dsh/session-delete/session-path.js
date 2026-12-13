/** Pure validation and path helpers for permanent Session-log deletion. */
import { basename, dirname, isAbsolute } from 'node:path'

/** Marker file written inside a Session directory whose cleanup waits for restart. */
export const DELETE_MARKER = '.dsh-delete-pending'

/**
 * Session-id shapes used by the store and the delete endpoint. Root Sessions
 * use `session-<suffix>`; 0.3.0 subagent Sessions mint a bare UUID.
 */
const SESSION_ID = /^(?:session-[A-Za-z0-9-]+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i

/** One request can name at most this many characters of Session id. */
const MAX_SESSION_ID = 160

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
 * Resolve the Session's own storage directory from a persistence snapshot.
 * The directory must be named exactly after the Session id and sit below its
 * project directory, which is how the JSONL backend materializes logs.
 * @param {object} snapshot - persistence snapshot with a `location`.
 * @returns {string} absolute Session directory.
 * @throws {DeleteError} when the snapshot has no safe materialized directory.
 */
export function sessionDirectory(snapshot) {
  const id = snapshot?.header?.id
  const location = snapshot?.location
  if (typeof id !== 'string' || !SESSION_ID.test(id)) {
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
  if (typeof sessionId !== 'string' || sessionId.length > MAX_SESSION_ID || !SESSION_ID.test(sessionId)) {
    throw new DeleteError('sessionId 无效', 400)
  }
  if (typeof current !== 'string' || current.length > MAX_SESSION_ID || !SESSION_ID.test(current)) {
    throw new DeleteError('currentSessionId 无效', 400)
  }
  if (sessionId === current) {
    throw new DeleteError('不能删除当前正在查看的会话', 409)
  }
  return { sessionId, currentSessionId: current }
}

/**
 * Whether an exact Session id is a well-formed store id.
 * @param {unknown} value - candidate id.
 * @returns {boolean} whether the id is usable.
 */
export function isSessionId(value) {
  return typeof value === 'string' && value.length <= MAX_SESSION_ID && SESSION_ID.test(value)
}
