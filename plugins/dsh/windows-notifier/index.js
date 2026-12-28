/**
 * Host half of the Windows notifier bundle: wires the notification sources
 * onto the Host and connects them to the PowerShell toast transport.
 * @module @jackie/dsh-windows-notifier
 */

import z from '@deepseek-ai/schemastery'
import { createSources } from './sources.js'
import { createToastNotifier } from './toast.js'

/** Plugin Config: copy and transport switches. */
export const Config = z.object({
  /** Notification copy language. */
  language: z.union([z.const('zh'), z.const('en')]).default('zh'),
  /** Application name shown in every toast title. */
  appName: z.string().default('DSH'),
  /** Windows AppUserModelID; empty tries the DSH desktop app and then PowerShell. */
  appId: z.string().default(''),
  /** Notify for `approval/request` (sandbox escalation, policy asks, installs). */
  notifyApprovals: z.boolean().default(true),
  /** Notify for `user-questions/request` (ask_user_question, plan review). */
  notifyQuestions: z.boolean().default(true),
  /** Notify when a root Session turn ends. */
  notifyCompletions: z.boolean().default(true),
  /** Let a toast action open the DSH Session page. */
  openOnClick: z.boolean().default(true),
  /** Which notices stay on screen until handled: all, decisions, or none. */
  sticky: z.union([z.const('all'), z.const('decisions'), z.const('none')]).default('all'),
  /** Detail character budget in a notification body. */
  maxBodyChars: z.number().default(180),
  /** PowerShell executable override for Windows or WSL; empty resolves it automatically. */
  powershellCommand: z.string().default(''),
})

/** Services whose seams this plugin observes. */
export const inject = ['approval', 'userQuestions']

/**
 * Mount the notifier and its cleanup.
 * @param {import('@deepseek-ai/cordis').Context} ctx - plugin context.
 * @param {object} config - parsed Config.
 */
export function apply(ctx, config) {
  const notifier = createToastNotifier({ config, logger: ctx.logger })
  const sources = createSources(ctx, config, notifier)
  ctx.effect(() => () => { void sources.dispose() }, 'windows-notifier: notifications')
}
