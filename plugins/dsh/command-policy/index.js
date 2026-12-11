/**
 * Command approval policy: matching shell commands ask the user before they
 * run, and explicitly denied rules never run. Rules live in this plugin's
 * Config as volatile fields, so the Plugins page edits them live.
 * @module @jackie/dsh-command-policy
 */

import z from '@deepseek-ai/schemastery'
import { ACTIONS, compileRules, evaluate } from './matcher.js'

/** The shipped default rules: history and remote changes stay the user's call. */
export const DEFAULT_RULES = [
  { pattern: 'git commit', action: 'ask' },
  { pattern: 'git push', action: 'ask' },
  { pattern: 'git merge', action: 'ask' },
  { pattern: 'git rebase', action: 'ask' },
]

/** One rule action, validated by the Config schema before anything runs. */
const Action = z.union([z.const('allow'), z.const('ask'), z.const('deny')])

/** One ordered rule; the last matching rule wins. */
const Rule = z.object({
  pattern: z.string().required(),
  action: Action.required(),
})

/** The plugin Config: live-editable rules plus the static tool list. */
export const Config = z.object({
  rules: z.array(Rule).default(DEFAULT_RULES).volatile(),
  defaultAction: Action.default('allow').volatile(),
  tools: z.array(z.string()).default(['bash', 'pwsh']),
})

/** Services required before the listeners mount. */
export const inject = ['tools']

/** Keep the model-facing and prompt-facing text bounded for long commands. */
function preview(command, limit = 300) {
  return command.length <= limit ? command : `${command.slice(0, limit)}…`
}

/**
 * Mount the guard and the approval gate.
 * @param ctx - plugin context.
 * @param config - parsed Config with volatile rule references.
 */
export function apply(ctx, config) {
  const tools = new Set(Array.isArray(config.tools) ? config.tools : ['bash', 'pwsh'])
  let compiledSnapshot
  let compiled = compileRules(DEFAULT_RULES, () => {})

  const rules = () => {
    const snapshot = config.rules.get()
    if (snapshot !== compiledSnapshot) {
      compiledSnapshot = snapshot
      compiled = compileRules(snapshot, invalid => {
        ctx.logger?.warn?.('command policy: ignoring unusable rule %o', invalid)
      })
    }
    return compiled
  }

  const defaultAction = () => {
    const value = config.defaultAction.get()
    return ACTIONS.includes(value) ? value : 'ask'
  }

  const hitOf = exec => {
    if (!tools.has(exec.name)) return undefined
    const args = exec.arguments
    if (args === null || typeof args !== 'object' || Array.isArray(args)) return undefined
    if (typeof args.command !== 'string' || args.command.trim() === '') return undefined
    const command = args.command.trim()
    const { action, pattern } = evaluate(rules(), defaultAction(), command)
    return { action, pattern, command }
  }

  ctx.tools.guard(exec => {
    const hit = hitOf(exec)
    if (hit === undefined || hit.action !== 'deny') return undefined
    return {
      reason: `Command policy blocked this command: "${preview(hit.command)}" matches the rule "${hit.pattern}". Do not retry it; ask the user to run it or explain why.`,
      info: { name: 'CommandPolicyDenied', code: 'COMMAND_POLICY_DENIED' },
    }
  })

  ctx.on('tools/pre-execute', (exec, next) => {
    const hit = hitOf(exec)
    if (hit === undefined || hit.action !== 'ask') return next()
    const shown = preview(hit.command, 400)
    return {
      kind: 'ask',
      reason: `Command policy: "${preview(hit.command)}" matches the rule "${hit.pattern}" and requires user approval`,
      displayReason: {
        en: `Run this command?\n\n${shown}\n\nMatched rule: ${hit.pattern}`,
        zh: `是否允许执行该命令？\n\n${shown}\n\n匹配规则：${hit.pattern}`,
      },
    }
  })
}
