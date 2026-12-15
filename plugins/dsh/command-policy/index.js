/**
 * Command approval policy: matching shell commands ask the user before they
 * run, and explicitly denied rules never run. Rules live in this plugin's
 * Config as volatile fields, so the Plugins page edits them live.
 * @module @jackie/dsh-command-policy
 */

import z from '@deepseek-ai/schemastery'
import { ACTIONS, compileRules, evaluate } from './matcher.js'
import { createProjectPolicyLoader, resolveCommandDirectory } from './project-policy.js'

/** The shipped default rules: history and remote changes stay the user's call. */
export const DEFAULT_RULES = [
  { pattern: 'git commit', action: 'ask', enabled: true },
  { pattern: 'git push', action: 'ask', enabled: true },
  { pattern: 'git merge', action: 'ask', enabled: true },
  { pattern: 'git rebase', action: 'ask', enabled: true },
]

/** One rule action, validated by the Config schema before anything runs. */
const Action = z.union([z.const('allow'), z.const('ask'), z.const('deny')])

/** One ordered rule; the last matching rule wins. */
const Rule = z.object({
  pattern: z.string().required(),
  action: Action.required(),
  enabled: z.boolean().default(true),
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
  let compiled = compileRules(DEFAULT_RULES, () => {}).map(rule => ({ ...rule, source: 'global' }))
  const projectPolicies = createProjectPolicyLoader(message => {
    ctx.logger?.warn?.('%s', message)
  })

  const rules = () => {
    const snapshot = config.rules.get()
    if (snapshot !== compiledSnapshot) {
      compiledSnapshot = snapshot
      compiled = compileRules(snapshot, invalid => {
        ctx.logger?.warn?.('command policy: ignoring unusable rule %o', invalid)
      }).map(rule => ({ ...rule, source: 'global' }))
    }
    return compiled
  }

  const defaultAction = () => {
    const value = config.defaultAction.get()
    return ACTIONS.includes(value) ? value : 'ask'
  }

  /** The absolute directory this call starts in, or undefined when it is not local. */
  const commandDirectory = exec => {
    if (exec.host !== undefined) return undefined
    const session = exec.agent?.session
    if (session === undefined) return undefined
    const base = ctx.get('workingDirectory')?.get(session) ?? session.header?.cwd
    if (typeof base !== 'string' || base === '') return undefined
    const args = exec.arguments
    const workdir = args !== null && typeof args === 'object' && !Array.isArray(args)
      && typeof args.workdir === 'string' && args.workdir !== ''
      ? args.workdir
      : undefined
    return resolveCommandDirectory(base, workdir)
  }

  /** Enabled global rules plus enabled project rules; the last match wins. */
  const policyFor = exec => {
    const globalRules = rules()
    const globalDefault = defaultAction()
    let project
    try {
      const directory = commandDirectory(exec)
      if (directory === undefined) return { rules: globalRules, defaultAction: globalDefault }
      project = projectPolicies(directory)
    } catch (error) {
      ctx.logger?.warn?.('command policy: project policy unavailable: %s', error?.message ?? error)
      return { rules: globalRules, defaultAction: globalDefault }
    }
    if (project.rules.length === 0 && project.defaultAction === undefined) {
      return { rules: globalRules, defaultAction: globalDefault }
    }
    return {
      rules: [...globalRules, ...project.rules],
      defaultAction: project.defaultAction ?? globalDefault,
    }
  }

  const hitOf = exec => {
    if (!tools.has(exec.name)) return undefined
    const args = exec.arguments
    if (args === null || typeof args !== 'object' || Array.isArray(args)) return undefined
    if (typeof args.command !== 'string' || args.command.trim() === '') return undefined
    const command = args.command.trim()
    const policy = policyFor(exec)
    const { action, pattern, source } = evaluate(policy.rules, policy.defaultAction, command)
    return { action, pattern, source, command }
  }

  /** A human-readable origin for a matched rule, or the default action. */
  const rulePhrase = hit => {
    if (hit.pattern === undefined) return 'the default action'
    if (hit.source === 'project') return `the project rule "${hit.pattern}"`
    if (hit.source === 'global') return `the global rule "${hit.pattern}"`
    return `the rule "${hit.pattern}"`
  }

  /** Localized rule origin, when the rule comes from a named policy layer. */
  const ruleOrigin = hit => {
    if (hit.pattern === undefined) return undefined
    if (hit.source === 'project') return { en: 'project', zh: '项目' }
    if (hit.source === 'global') return { en: 'global', zh: '全局' }
    return undefined
  }

  ctx.tools.guard(exec => {
    const hit = hitOf(exec)
    if (hit === undefined || hit.action !== 'deny') return undefined
    const matched = hit.pattern === undefined ? 'by the default action' : `matches ${rulePhrase(hit)}`
    return {
      reason: `Command policy blocked this command: "${preview(hit.command)}" ${matched}. Do not retry it; ask the user to run it or explain why.`,
      info: { name: 'CommandPolicyDenied', code: 'COMMAND_POLICY_DENIED' },
    }
  })

  ctx.on('tools/pre-execute', (exec, next) => {
    const hit = hitOf(exec)
    if (hit === undefined || hit.action !== 'ask') return next()
    const shown = preview(hit.command, 400)
    const origin = ruleOrigin(hit)
    const matchedEn = hit.pattern === undefined
      ? 'none (default action)'
      : origin === undefined
        ? hit.pattern
        : `${hit.pattern} (${origin.en})`
    const matchedZh = hit.pattern === undefined
      ? '无（默认动作）'
      : origin === undefined
        ? hit.pattern
        : `${hit.pattern}（${origin.zh}）`
    const reason = hit.pattern === undefined
      ? `Command policy: "${preview(hit.command)}" requires user approval (default action)`
      : `Command policy: "${preview(hit.command)}" matches ${rulePhrase(hit)} and requires user approval`
    return {
      kind: 'ask',
      reason,
      displayReason: {
        en: `Run this command?\n\n${shown}\n\nMatched rule: ${matchedEn}`,
        zh: `是否允许执行该命令？\n\n${shown}\n\n匹配规则：${matchedZh}`,
      },
    }
  })
}
