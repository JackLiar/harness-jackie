/**
 * Model-facing text for a command the policy blocks. Pure and import-free so
 * the wording can be unit-tested outside the Harness loader and reused by the
 * guard that denies the call.
 * @module @jackie/dsh-command-policy/denial
 */

/**
 * Bound one text for a prompt or a tool result.
 * @param text - source text.
 * @param limit - maximum kept characters; defaults to 300.
 * @returns the text, or its prefix plus an ellipsis when longer.
 */
export function preview(text, limit = 300) {
  return text.length <= limit ? text : `${text.slice(0, limit)}…`
}

/**
 * A human-readable origin for a matched rule, or the default action.
 * @param hit - evaluation result with the matched pattern and source.
 * @returns phrase naming the rule.
 */
export function rulePhrase(hit) {
  if (hit.pattern === undefined) return 'the default action'
  if (hit.source === 'project') return `the project rule "${hit.pattern}"`
  if (hit.source === 'global') return `the global rule "${hit.pattern}"`
  return `the rule "${hit.pattern}"`
}

/**
 * Build the model-facing reason for a blocked command. Without a reason the
 * text keeps asking the user, as before; with one it carries the user's words
 * and tells the model to adjust its approach and continue.
 * @param hit - the deny evaluation: command, pattern, source, and optional reason.
 * @returns the failed call's content.
 */
export function denialMessage(hit) {
  const matched = hit.pattern === undefined ? 'by the default action' : `matches ${rulePhrase(hit)}`
  const head = `Command policy blocked this command: "${preview(hit.command)}" ${matched}.`
  if (typeof hit.reason !== 'string' || hit.reason === '') {
    return `${head} Do not retry it; ask the user to run it or explain why.`
  }
  return `${head} The user's reason: ${hit.reason}\n\nAdjust your approach to respect this reason and continue. Do not retry this command or try to work around the rule; ask the user only when no alternative can satisfy the reason.`
}
