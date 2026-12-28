/**
 * Workspace title lookup for notifications. DSH 0.4 resolves a directory
 * through the registry instead of exposing a directory field on each Workspace.
 */

/**
 * Resolve the Workspace whose main directory is the given Session directory.
 * @param {{ resolveByPath?: (path: string) => Promise<{ title?: unknown } | undefined> } | undefined} registry - Workspace registry, when mounted.
 * @param {string | undefined} directory - Session working directory.
 * @returns {Promise<string | undefined>} Workspace title, or undefined when unavailable.
 */
export async function workspaceTitleOf(registry, directory) {
  if (typeof directory !== 'string' || directory === '') return undefined
  if (typeof registry?.resolveByPath !== 'function') return undefined
  try {
    const workspace = await registry.resolveByPath(directory)
    const title = workspace?.title
    return typeof title === 'string' && title !== '' ? title : undefined
  } catch {
    return undefined
  }
}
