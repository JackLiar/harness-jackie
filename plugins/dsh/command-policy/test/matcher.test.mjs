/**
 * Matcher fixtures for the command policy. Run with the nodenv Node:
 *   node --test plugins/dsh/command-policy/test/matcher.test.mjs
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MAX_REASON_LENGTH, analyzeCommand, compileRules, evaluate } from '../matcher.js'

/** Every candidate the analyzer sees, rendered as one space-joined string, deduplicated. */
const candidates = command => [...new Set(analyzeCommand(command).map(tokens => tokens.join(' ')))]

/** Evaluate one command against rules with a default action. */
const effective = (rules, command, defaultAction = 'allow') => evaluate(compileRules(rules), defaultAction, command)

const gitRules = [
  { pattern: 'git commit', action: 'ask' },
  { pattern: 'git push', action: 'ask' },
  { pattern: 'git merge', action: 'ask' },
  { pattern: 'git rebase', action: 'ask' },
]

test('splits command chains into separate commands', () => {
  for (const command of [
    'echo ok && git push',
    'echo ok || git push',
    'echo ok; git push',
    'echo ok | git push',
    'echo ok\ngit push',
    'echo ok & git push',
    '(git push)',
  ]) {
    assert.ok(candidates(command).includes('git push'), command)
  }
})

test('strips wrappers and leading assignments', () => {
  assert.deepEqual(candidates('sudo -u bob git push'), ['git push'])
  assert.deepEqual(candidates('sudo --user=bob git push'), ['git push'])
  assert.deepEqual(candidates('env -i FOO=1 git push origin'), ['git push origin', 'git push'])
  assert.deepEqual(candidates('timeout 30 git merge main'), ['git merge main', 'git merge'])
  assert.deepEqual(candidates('nohup git rebase main &'), ['git rebase main', 'git rebase'])
  assert.deepEqual(candidates('xargs -n1 git commit -m x'), ['git commit -m x', 'git commit'])
  assert.deepEqual(candidates('FOO=1 BAR=2 git commit -m x'), ['git commit -m x', 'git commit'])
  assert.deepEqual(candidates('then git push'), ['git push'])
  assert.deepEqual(candidates('> /dev/null git push'), ['git push'])
  assert.deepEqual(candidates('2>&1 git push'), ['git push'])
  assert.deepEqual(candidates('nice -n 10 git push origin'), ['git push origin', 'git push'])
  assert.deepEqual(candidates('nice --adjustment=10 git push'), ['git push'])
  assert.deepEqual(candidates('time -p git push'), ['git push'])
  assert.deepEqual(candidates('exec -a git git push'), ['git push'])
  assert.deepEqual(candidates('env -S "git push"'), ['git push'])
})

test('resolves shell -c, substitution, and eval bodies', () => {
  assert.ok(candidates("bash -lc 'git commit -m x'").includes('git commit -m x'))
  assert.ok(candidates('sh -ec "git push"').includes('git push'))
  assert.ok(candidates('bash script.sh').every(candidate => !candidate.startsWith('git ')))
  assert.ok(candidates('echo "$(git push)"').includes('git push'))
  assert.ok(candidates('x=$(git rebase main)').includes('git rebase main'))
  assert.ok(candidates('echo `git merge main`').includes('git merge main'))
  assert.ok(candidates('eval "git push"').includes('git push'))
})

test('normalizes git global options to the subcommand', () => {
  assert.ok(candidates('git -C /repo push').includes('git push'))
  assert.ok(candidates('git -c user.name=x commit -m y').includes('git commit'))
  assert.ok(candidates('git --git-dir=.git --work-tree=. merge main').includes('git merge'))
  assert.ok(candidates('git --no-pager log').includes('git log'))
  assert.ok(candidates('/usr/bin/git push').includes('git push'))
})

test('matches leading words, not substrings or quoted arguments', () => {
  assert.equal(effective(gitRules, 'git commit -m "msg"').action, 'ask')
  assert.equal(effective(gitRules, 'git commit-tree deadbeef').action, 'allow')
  assert.equal(effective(gitRules, 'echo "git commit"').action, 'allow')
  assert.equal(effective(gitRules, 'git push').action, 'ask')
  assert.equal(effective(gitRules, 'git status').action, 'allow')
})

test('wildcards match inside one word', () => {
  const rules = [{ pattern: 'git push origin *', action: 'deny' }]
  assert.equal(effective(rules, 'git push origin main').action, 'deny')
  assert.equal(effective(rules, 'git push upstream main').action, 'allow')
  const question = [{ pattern: 'git ?og', action: 'ask' }]
  assert.equal(effective(question, 'git log').action, 'ask')
  assert.equal(effective(question, 'git logs').action, 'allow')
})

test('pasted shell quoting in a pattern still matches the parsed command', () => {
  const rules = [{ pattern: 'git commit -m "message"', action: 'deny' }]
  assert.equal(effective(rules, 'git commit -m message').action, 'deny')
  const single = [{ pattern: "git commit -m 'message'", action: 'deny' }]
  assert.equal(effective(single, 'git commit -m message').action, 'deny')
})

test('the last matching rule wins', () => {
  const rules = [
    { pattern: 'git push', action: 'deny' },
    { pattern: 'git push origin main', action: 'allow' },
  ]
  assert.equal(effective(rules, 'git push --force').action, 'deny')
  assert.equal(effective(rules, 'git push origin main').action, 'allow')
})

test('unmatched commands use the default action', () => {
  assert.equal(effective(gitRules, 'git status').action, 'allow')
  assert.equal(effective(gitRules, 'git status', 'deny').action, 'deny')
  assert.equal(effective(gitRules, 'git status', 'ask').action, 'ask')
  assert.equal(effective(gitRules, 'git status', 'bogus').action, 'ask')
})

test('unusable rules are ignored instead of allowing everything', () => {
  const rules = [
    { pattern: '', action: 'ask' },
    { pattern: 'git push', action: 'bogus' },
    null,
    { pattern: 'git push', action: 'deny' },
  ]
  assert.equal(effective(rules, 'git push').action, 'deny')
  assert.equal(effective(rules, 'git status').action, 'allow')
})

test('disabled rules stay in the table but never match', () => {
  const rules = [
    { pattern: 'git push', action: 'deny', enabled: false },
    { pattern: 'git push', action: 'ask' },
  ]
  assert.equal(effective(rules, 'git push').action, 'ask')
  const onlyDisabled = [{ pattern: 'git push', action: 'deny', enabled: false }]
  assert.equal(effective(onlyDisabled, 'git push').action, 'allow')
  assert.equal(effective(onlyDisabled, 'git push', 'ask').action, 'ask')
})

test('rules without enabled stay active and carry their source', () => {
  const compiled = compileRules([{ pattern: 'git push', action: 'deny' }])
  assert.equal(evaluate(compiled, 'allow', 'git push').action, 'deny')
  assert.equal(evaluate([{ ...compiled[0], source: 'project' }], 'allow', 'git push').source, 'project')
})

test('disabled rules with empty patterns are ignored quietly', () => {
  const invalid = []
  const compiled = compileRules([
    { pattern: '', action: 'ask', enabled: false },
    { pattern: 'git push', action: 'deny' },
  ], rule => invalid.push(rule))
  assert.deepEqual(invalid, [])
  assert.equal(evaluate(compiled, 'allow', 'git push').action, 'deny')
})

test('a matched rule carries its trimmed refusal reason', () => {
  const rules = [{ pattern: 'git push', action: 'deny', reason: '  只允许用户自己推送。  ' }]
  const hit = effective(rules, 'git push')
  assert.equal(hit.action, 'deny')
  assert.equal(hit.reason, '只允许用户自己推送。')
  assert.equal('reason' in effective(rules, 'git status'), false)
})

test('the last matching rule decides the reason', () => {
  const rules = [
    { pattern: 'git push', action: 'deny', reason: 'first' },
    { pattern: 'git push origin main', action: 'deny', reason: 'second' },
    { pattern: 'git push origin main --dry-run', action: 'allow' },
  ]
  assert.equal(effective(rules, 'git push').reason, 'first')
  assert.equal(effective(rules, 'git push origin main').reason, 'second')
  assert.equal('reason' in effective(rules, 'git push origin main --dry-run'), false)
})

test('reasons are normalized, bounded, and unusable values are ignored', () => {
  const long = 'x'.repeat(MAX_REASON_LENGTH + 100)
  const compiled = compileRules([
    { pattern: 'npm publish', action: 'deny', reason: `  ${long}  ` },
    { pattern: 'npm pack', action: 'deny', reason: 42 },
    { pattern: 'npm test', action: 'deny', reason: '   ' },
  ])
  const bounded = evaluate(compiled, 'allow', 'npm publish').reason
  assert.equal(bounded.length, MAX_REASON_LENGTH)
  assert.ok(bounded.endsWith('…'))
  assert.equal('reason' in evaluate(compiled, 'allow', 'npm pack'), false)
  assert.equal('reason' in evaluate(compiled, 'allow', 'npm test'), false)
})

test('a re: pattern is a regular expression over the raw command', () => {
  const rules = [{ pattern: 're:git\\s+add\\b.*&&.*git\\s+commit\\b', action: 'deny' }]
  assert.equal(effective(rules, 'git add . && git commit -m x').action, 'deny')
  assert.equal(effective(rules, 'git add .').action, 'allow')
  assert.equal(effective(rules, 'git commit -m x').action, 'allow')
})

test('a re: pattern can require both commands in the same call', () => {
  const rules = [{ pattern: 're:(?=.*git\\s+add\\b)(?=.*git\\s+commit\\b)', action: 'deny' }]
  assert.equal(effective(rules, 'git add . && git commit -m x').action, 'deny')
  assert.equal(effective(rules, 'git commit -m x; git add .').action, 'deny')
  assert.equal(effective(rules, 'git add .\ngit commit -m x').action, 'deny')
  assert.equal(effective(rules, 'git add .').action, 'allow')
  assert.equal(effective(rules, 'git commit -m x').action, 'allow')
})

test('re: patterns use the s flag and stay case-sensitive', () => {
  const dotAll = [{ pattern: 're:^git add.*commit$', action: 'deny' }]
  assert.equal(effective(dotAll, 'git add .\ngit commit').action, 'deny')
  assert.equal(effective(dotAll, 'git add .\nmerge').action, 'allow')
  assert.equal(effective([{ pattern: 're:^git commit$', action: 'deny' }], 'GIT COMMIT').action, 'allow')
})

test('re: rules mix with word rules and the last matching rule wins', () => {
  const rules = [
    { pattern: 'git commit', action: 'ask' },
    { pattern: 're:git\\s+add\\b.*&&.*git\\s+commit\\b', action: 'deny', reason: 'no chain' },
  ]
  assert.equal(effective(rules, 'git commit -m x').action, 'ask')
  const chained = effective(rules, 'git add . && git commit -m x')
  assert.equal(chained.action, 'deny')
  assert.equal(chained.reason, 'no chain')
  const overridden = [...rules, { pattern: 'git add', action: 'allow' }]
  assert.equal(effective(overridden, 'git add . && git commit -m x').action, 'allow')
})

test('an empty or invalid re: pattern skips the whole rule', () => {
  const invalid = []
  const compiled = compileRules([
    { pattern: 're:', action: 'deny' },
    { pattern: 're:   ', action: 'deny' },
    { pattern: 're:(', action: 'deny' },
    { pattern: 're:git\\s+push', action: 'deny' },
  ], rule => invalid.push(rule))
  assert.equal(invalid.length, 3)
  assert.equal(compiled.length, 1)
  assert.equal(evaluate(compiled, 'allow', 'git push').action, 'deny')
  assert.deepEqual(compileRules([{ pattern: 're:(', action: 'deny', enabled: false }], rule => invalid.push(rule)), [])
  assert.equal(invalid.length, 3)
})

test('a re: pattern keeps its source text in the matched result', () => {
  const hit = evaluate(compileRules([{ pattern: '  re:^git\\s+commit', action: 'deny' }]), 'allow', 'git commit -m x')
  assert.equal(hit.action, 'deny')
  assert.equal(hit.pattern, 're:^git\\s+commit')
})

test('whitespace around a re: expression is trimmed before compiling', () => {
  const rules = [{ pattern: '  re:  ^git\\s+commit  ', action: 'deny' }]
  assert.equal(effective(rules, 'git commit -m x').action, 'deny')
})
