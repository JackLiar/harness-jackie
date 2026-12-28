/**
 * Model-facing refusal text fixtures. Run with the nodenv Node:
 *   node --test plugins/dsh/command-policy/test/denial.test.mjs
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { denialMessage } from '../denial.js'
import { MAX_REASON_LENGTH, compileRules, evaluate } from '../matcher.js'

/** Evaluate one command against global rules and build its denial text. */
function denied(rules, command, defaultAction = 'allow') {
  const compiled = compileRules(rules).map(rule => ({ ...rule, source: 'global' }))
  const hit = evaluate(compiled, defaultAction, command)
  return { hit, message: denialMessage({ ...hit, command }) }
}

test('a reason reaches the model with an instruction to keep going', () => {
  const { hit, message } = denied(
    [{ pattern: 'git push', action: 'deny', reason: '不要直接推送；先建分支并提交 PR。' }],
    'git push origin main',
  )
  assert.equal(hit.action, 'deny')
  assert.equal(
    message.startsWith('Command policy blocked this command: "git push origin main" matches the global rule "git push".'),
    true,
  )
  assert.ok(message.includes("The user's reason: 不要直接推送；先建分支并提交 PR。"))
  assert.ok(message.includes('Adjust your approach to respect this reason and continue.'))
  assert.ok(!message.includes('ask the user to run it'))
})

test('a project rule is named as the project rule and keeps line breaks', () => {
  const compiled = compileRules([{
    pattern: 'npm publish',
    action: 'deny',
    reason: '发布由用户手动执行。\n改完只提交代码。',
  }]).map(rule => ({ ...rule, source: 'project' }))
  const message = denialMessage({ ...evaluate(compiled, 'allow', 'npm publish'), command: 'npm publish' })
  assert.ok(message.includes('matches the project rule "npm publish".'))
  assert.ok(message.includes('The user\'s reason: 发布由用户手动执行。\n改完只提交代码。'))
})

test('a rule without a reason keeps the original refusal text', () => {
  const { message } = denied([{ pattern: 'git push', action: 'deny' }], 'git push')
  assert.equal(
    message,
    'Command policy blocked this command: "git push" matches the global rule "git push". Do not retry it; ask the user to run it or explain why.',
  )
})

test('a default-action denial has no rule and no reason', () => {
  const { message } = denied([], 'echo hi', 'deny')
  assert.equal(
    message,
    'Command policy blocked this command: "echo hi" by the default action. Do not retry it; ask the user to run it or explain why.',
  )
})

test('long commands and reasons stay bounded in the refusal text', () => {
  const command = `echo ${'a'.repeat(400)}`
  const reason = 'r'.repeat(MAX_REASON_LENGTH + 50)
  const { message } = denied([{ pattern: 'echo', action: 'deny', reason }], command)
  assert.ok(message.includes(`"echo ${'a'.repeat(295)}…"`))
  assert.ok(message.includes(`The user's reason: ${'r'.repeat(MAX_REASON_LENGTH - 1)}…`))
  assert.ok(message.length < 1200)
})

test('a regex rule is named by its re: pattern text', () => {
  const { hit, message } = denied(
    [{ pattern: 're:git\\s+add\\b.*&&.*git\\s+commit\\b', action: 'deny', reason: '不要串联执行。' }],
    'git add . && git commit -m x',
  )
  assert.equal(hit.action, 'deny')
  assert.ok(message.includes('matches the global rule "re:git\\s+add\\b.*&&.*git\\s+commit\\b".'))
  assert.ok(message.includes("The user's reason: 不要串联执行。"))
})
