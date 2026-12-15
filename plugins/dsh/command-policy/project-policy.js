/**
 * Project-level command policies: read `<projectRoot>/.dsh/command-policy.json`,
 * validate and compile its rules, and cache the result per file version. The
 * Host plugin appends enabled project rules after the global rules, so a project
 * can add or override rules for the commands it covers.
 *
 * The project root follows the Harness project convention: the nearest ancestor
 * of the command's working directory that contains `.git`; without one, the
 * working directory itself. Only the local filesystem is read.
 * @module @jackie/dsh-command-policy/project-policy
 */

import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { ACTIONS, compileRules } from './matcher.js'

/** Directory under the project root that holds project-owned Harness files. */
export const PROJECT_POLICY_DIR = '.dsh'

/** File name of the project-level command policy. */
export const PROJECT_POLICY_FILE = 'command-policy.json'

/** Upper bound for one project policy file; larger files are ignored. */
export const PROJECT_POLICY_MAX_BYTES = 256 * 1024

/** The policy used when a project has no usable file. */
const EMPTY_POLICY = Object.freeze({ rules: Object.freeze([]), defaultAction: undefined })

/**
 * Resolve the effective directory one shell call runs in.
 * @param sessionCwd - the Session's current working directory.
 * @param workdir - the call's `workdir` argument, when present.
 * @returns the absolute directory the command starts in.
 */
export function resolveCommandDirectory(sessionCwd, workdir) {
  if (typeof workdir !== 'string' || workdir === '') return sessionCwd
  return isAbsolute(workdir) ? workdir : resolve(sessionCwd, workdir)
}

/**
 * Find the project root for a command directory: the nearest ancestor that has
 * a `.git` entry (directory or file, so worktrees work), or the directory itself.
 * @param cwd - absolute directory the command runs in.
 * @returns the project root directory.
 */
export function projectRootOf(cwd) {
  const directory = resolve(cwd)
  let current = directory
  for (;;) {
    if (existsSync(join(current, '.git'))) return current
    const parent = dirname(current)
    if (parent === current) return directory
    current = parent
  }
}

/**
 * Parse and compile a project policy document.
 * @param text - file contents.
 * @param onInvalid - optional callback for each rejected rule entry.
 * @param onWarning - optional callback for an unusable `defaultAction`.
 * @returns compiled rules and the optional project default action.
 * @throws when the document is not a JSON object.
 */
export function parseProjectPolicy(text, onInvalid, onWarning) {
  const source = text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text
  let data
  try {
    data = JSON.parse(source)
  } catch (error) {
    throw new Error(`invalid JSON: ${error.message}`)
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('expected a JSON object')
  }
  if (data.rules !== undefined && !Array.isArray(data.rules)) {
    onWarning?.('ignoring invalid rules (expected an array)')
  }
  const rules = compileRules(Array.isArray(data.rules) ? data.rules : [], onInvalid)
  let defaultAction
  if (data.defaultAction !== undefined) {
    if (ACTIONS.includes(data.defaultAction)) {
      defaultAction = data.defaultAction
    } else {
      onWarning?.(`ignoring invalid defaultAction ${JSON.stringify(data.defaultAction)}`)
    }
  }
  return { rules, defaultAction }
}

/** Whether a stat/read failure means the file simply does not exist. */
function isMissing(error) {
  return error !== null && typeof error === 'object' && (error.code === 'ENOENT' || error.code === 'ENOTDIR')
}

/**
 * Create the per-plugin project policy loader. Results are cached by absolute
 * file path and invalidated when the file's mtime, ctime, or size changes.
 * @param warn - receives human-readable warnings, deduplicated per file version.
 * @returns a function from a command directory to `{ rules, defaultAction }`.
 */
export function createProjectPolicyLoader(warn = () => {}) {
  const cache = new Map()
  const reported = new Map()

  const report = (key, message) => {
    if (reported.get(key) === message) return
    reported.set(key, message)
    warn(message)
  }

  return function load(cwd) {
    const root = projectRootOf(cwd)
    const path = join(root, PROJECT_POLICY_DIR, PROJECT_POLICY_FILE)
    let info
    try {
      info = statSync(path)
    } catch (error) {
      cache.delete(path)
      if (isMissing(error)) return EMPTY_POLICY
      report(path, `command policy: cannot inspect project policy ${path}: ${error.message}`)
      return EMPTY_POLICY
    }
    if (!info.isFile()) {
      cache.delete(path)
      report(path, `command policy: project policy ${path} is not a file`)
      return EMPTY_POLICY
    }
    if (info.size > PROJECT_POLICY_MAX_BYTES) {
      cache.delete(path)
      report(`${path}@${info.size}`, `command policy: project policy ${path} exceeds ${PROJECT_POLICY_MAX_BYTES} bytes`)
      return EMPTY_POLICY
    }

    const stamp = `${info.mtimeMs}:${info.ctimeMs}:${info.size}`
    const cached = cache.get(path)
    if (cached !== undefined && cached.stamp === stamp) return cached.policy

    let text
    try {
      text = readFileSync(path, 'utf8')
    } catch (error) {
      cache.delete(path)
      report(`${path}@${stamp}`, `command policy: cannot read project policy ${path}: ${error.message}`)
      return EMPTY_POLICY
    }

    try {
      const parsed = parseProjectPolicy(
        text,
        rule => report(`${path}@${stamp}:${JSON.stringify(rule)}`, `command policy: ignoring unusable rule in project policy ${path}: ${JSON.stringify(rule)}`),
        message => report(`${path}@${stamp}:default`, `command policy: ${message} in project policy ${path}`),
      )
      const policy = {
        rules: parsed.rules.map(rule => ({ ...rule, source: 'project' })),
        defaultAction: parsed.defaultAction,
      }
      cache.set(path, { stamp, policy })
      return policy
    } catch (error) {
      cache.delete(path)
      report(`${path}@${stamp}`, `command policy: ignoring project policy ${path}: ${error.message}`)
      return EMPTY_POLICY
    }
  }
}
