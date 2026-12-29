/**
 * Compatibility release for Agents that DSH 0.4.0-rc.1's Web Session
 * controller resumes but never disposes. The controller discards the
 * AgentHandle returned by ctx.agents; the handle is the only teardown path
 * for the Agent and its Session write lock. Wrap Agent creation to remember
 * those handles, then dispose the ones belonging to a Session deletion.
 *
 * This is deliberately narrow: handles are released only while this plugin's
 * own deletion is in progress. The normal DSH 0.4.x workspaces that already
 * release their handles are unaffected.
 */

/** Agent creation entries whose returned AgentHandle this plugin keeps. */
const AGENT_METHODS = ['create', 'resume', 'createFromData']

/**
 * Find the method inherited by the service.
 * @param {object} proto - service prototype.
 * @param {string} name - method name.
 * @returns {Function | undefined} the wrapped method.
 */
function findMethod(proto, name) {
  for (let current = proto; current !== null; current = Object.getPrototypeOf(current)) {
    const descriptor = Object.getOwnPropertyDescriptor(current, name)
    if (descriptor !== undefined) return typeof descriptor.value === 'function' ? descriptor.value : undefined
  }
  return undefined
}

/**
 * Track DSH Agent handles and release the handles of selected Sessions.
 * @param {object} agents - current Host's ctx.agents service.
 * @param {{ warn?: (message: string, ...args: unknown[]) => void }} [logger] - Host logger.
 * @returns {{
 *   installed: boolean,
 *   release: (sessionIds: readonly string[]) => Promise<{ disposed: number, failed: number }>,
 *   forget: (agent: object) => void,
 *   restore: () => void,
 *   pending: () => number,
 * }} tracker.
 */
export function installAgentHandleTracker(agents, logger) {
  /** @type {Map<string, Set<{ handle: { agent?: { id?: unknown }, dispose?: () => Promise<void> }, agent: object }>>} */
  const owned = new Map()
  const wrapped = []
  const proto = agents !== null && typeof agents === 'object' ? Object.getPrototypeOf(agents) : undefined

  /**
   * Remember one handle returned by AgentRegistry.
   * @param {unknown} handle - AgentHandle returned by create/resume/createFromData.
   */
  function remember(handle) {
    if (handle === null || typeof handle !== 'object') return
    const agent = handle.agent
    const id = agent?.id
    if (typeof id !== 'string' || typeof handle.dispose !== 'function') return
    let handles = owned.get(id)
    if (handles === undefined) {
      handles = new Set()
      owned.set(id, handles)
    }
    handles.add(handle)
  }

  /**
   * Remove a handle the Agent has already released.
   * @param {object} agent - disposed Agent.
   */
  function forget(agent) {
    if (agent?.id === undefined) return
    const handles = owned.get(agent.id)
    if (handles === undefined) return
    for (const handle of [...handles]) {
      if (handle.agent === agent) handles.delete(handle)
    }
    if (handles.size === 0) owned.delete(agent.id)
  }

  /**
   * Dispose the tracked handles of the listed Sessions. Handles whose Agent
   * is no longer live are forgotten without being disposed twice.
   * @param {readonly string[]} sessionIds - Sessions stopped by DSH.
   * @returns {Promise<{ disposed: number, failed: number }>} release result.
   */
  async function release(sessionIds) {
    const ids = Array.isArray(sessionIds) ? [...new Set(sessionIds)] : []
    /** @type {{ handle: { dispose: () => Promise<void> }, agent: object }[]} */
    const targets = []
    for (const id of ids) {
      const handles = owned.get(id)
      if (handles === undefined) continue
      for (const handle of [...handles]) {
        handles.delete(handle)
        let live = true
        try {
          if (typeof agents.get === 'function') live = agents.get(id) === handle.agent
        } catch {
          // An unavailable lookup must not prevent releasing a tracked handle.
        }
        if (live) targets.push(handle)
      }
      if (handles.size === 0) owned.delete(id)
    }
    if (targets.length === 0) return { disposed: 0, failed: 0 }
    const results = await Promise.allSettled(targets.map(handle => handle.dispose()))
    let failed = 0
    for (const result of results) {
      if (result.status !== 'rejected') continue
      failed += 1
      logger?.warn?.('session-delete: could not release an Agent for deletion: %s', String(result.reason))
    }
    return { disposed: targets.length - failed, failed }
  }

  /**
   * Restore the AgentRegistry methods this tracker wrapped.
   */
  function restore() {
    for (const { name, original, wrapper } of wrapped.splice(0)) {
      try {
        const current = Object.getOwnPropertyDescriptor(proto, name)
        if (current === undefined || current.value !== wrapper) continue
        if (original === undefined) delete proto[name]
        else Object.defineProperty(proto, name, original)
      } catch (error) {
        logger?.warn?.('session-delete: could not restore the Agent registry method "%s": %s', name, String(error))
      }
    }
    owned.clear()
  }

  const result = {
    installed: false,
    release,
    forget,
    restore,
    pending: () => [...owned.values()].reduce((count, handles) => count + handles.size, 0),
  }

  if (proto === undefined || proto === null || proto === Object.prototype) {
    logger?.warn?.('session-delete: the Agent registry has no recognisable prototype; sessions held open by this DSH may need a restart before deletion')
    return result
  }

  const unwrapped = []
  for (const name of AGENT_METHODS) {
    // An own method shadows the prototype wrapper; this proxy does not expose
    // a writable raw instance, so such a method cannot be observed here.
    if (Object.prototype.hasOwnProperty.call(agents, name)) {
      unwrapped.push(name)
      continue
    }
    const original = findMethod(proto, name)
    if (typeof original !== 'function') {
      unwrapped.push(name)
      continue
    }
    const own = Object.getOwnPropertyDescriptor(proto, name)
    const wrapper = async function (...args) {
      const handle = await original.apply(this, args)
      remember(handle)
      return handle
    }
    try {
      Object.defineProperty(proto, name, {
        configurable: true,
        enumerable: own?.enumerable ?? false,
        writable: true,
        value: wrapper,
      })
      wrapped.push({ name, original: own, wrapper })
    } catch (error) {
      logger?.warn?.('session-delete: could not wrap the Agent registry method "%s": %s', name, String(error))
    }
  }

  result.installed = wrapped.length > 0
  if (!result.installed) {
    logger?.warn?.('session-delete: could not track Agent handles; sessions held open by this DSH may need a restart before deletion')
  } else if (unwrapped.length > 0) {
    logger?.warn?.('session-delete: could not wrap Agent creation method(s) %s; some live Sessions may still need a restart before deletion', unwrapped.join(', '))
  }
  return result
}
