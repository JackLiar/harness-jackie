/**
 * Project-level policy fixtures: root discovery, parsing, caching, and how
 * project rules compose after global rules. Run with the nodenv Node:
 *   node --test plugins/dsh/command-policy/test/project-policy.test.mjs
 */

import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { compileRules, evaluate } from '../matcher.js'
import {
  createProjectPolicyLoader,
  parseProjectPolicy,
  projectRootOf,
  resolveCommandDirectory,
} from '../project-policy.js'

const roots = []

/** One fresh temporary directory, removed after the suite. */
function tempDir() {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-command-policy-'))
  roots.push(dir)
  return dir
}

/** Write a project policy file under `<root>/.dsh/` and return its path. */
function writePolicy(root, value) {
  const directory = join(root, '.dsh')
  mkdirSync(directory, { recursive: true })
  const path = join(directory, 'command-policy.json')
  writeFileSync(path, typeof value === 'string' ? value : JSON.stringify(value))
  return path
}

after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true })
})

test('project root is the nearest .git ancestor, else the directory itself', () => {
  const root = tempDir()
  mkdirSync(join(root, '.git'))
  const nested = join(root, 'packages', 'app')
  assert.equal(projectRootOf(nested), root)
  assert.equal(projectRootOf(root), root)

  const worktree = tempDir()
  writeFileSync(join(worktree, '.git'), 'gitdir: /elsewhere\n')
  assert.equal(projectRootOf(join(worktree, 'src', 'deep')), worktree)

  const plain = tempDir()
  const sub = join(plain, 'sub')
  mkdirSync(sub)
  assert.equal(projectRootOf(sub), sub)
})

test('workdir resolves absolute or relative to the session directory', () => {
  assert.equal(resolveCommandDirectory('/repo', undefined), '/repo')
  assert.equal(resolveCommandDirectory('/repo', ''), '/repo')
  assert.equal(resolveCommandDirectory('/repo', 'packages/app'), resolve('/repo', 'packages/app'))
  assert.equal(resolveCommandDirectory('/repo', '/other'), '/other')
})

test('project policy parses rules, ignores unknown fields, and reports bad entries', () => {
  const invalid = []
  const warnings = []
  const parsed = parseProjectPolicy(JSON.stringify({
    rules: [
      { pattern: 'git push', action: 'allow' },
      { pattern: '', action: 'ask' },
      { pattern: 'npm publish', action: 'deny', enabled: false },
    ],
    defaultAction: 'deny',
    unrelated: true,
  }), rule => invalid.push(rule), warning => warnings.push(warning))

  assert.equal(parsed.rules.length, 1)
  assert.equal(parsed.rules[0].pattern, 'git push')
  assert.equal(parsed.rules[0].action, 'allow')
  assert.equal(parsed.defaultAction, 'deny')
  assert.deepEqual(invalid, [{ pattern: '', action: 'ask' }])
  assert.deepEqual(warnings, [])
})

test('project policy tolerates a BOM and rejects malformed documents', () => {
  assert.deepEqual(parseProjectPolicy('\uFEFF{"rules":[]}'), { rules: [], defaultAction: undefined })
  assert.throws(() => parseProjectPolicy('{'), /invalid JSON/)
  assert.throws(() => parseProjectPolicy('[]'), /expected a JSON object/)
  assert.throws(() => parseProjectPolicy('null'), /expected a JSON object/)

  const warnings = []
  const parsed = parseProjectPolicy('{"defaultAction":"bogus"}', undefined, warning => warnings.push(warning))
  assert.equal(parsed.defaultAction, undefined)
  assert.equal(warnings.length, 1)

  const shapeWarnings = []
  const nonArray = parseProjectPolicy('{"rules":{}}', undefined, warning => shapeWarnings.push(warning))
  assert.deepEqual(nonArray.rules, [])
  assert.equal(shapeWarnings.length, 1)
})

test('enabled project rules append after global rules and the last match wins', () => {
  const root = tempDir()
  mkdirSync(join(root, '.git'))
  writePolicy(root, {
    rules: [
      { pattern: 'git push', action: 'allow' },
      { pattern: 'npm publish', action: 'deny' },
      { pattern: 'git commit', action: 'deny', enabled: false },
    ],
  })
  const loader = createProjectPolicyLoader(message => { throw new Error(`unexpected warning: ${message}`) })
  const project = loader(join(root, 'packages', 'app'))
  assert.equal(project.rules.length, 2)
  assert.ok(project.rules.every(rule => rule.source === 'project'))

  const globalRules = compileRules([
    { pattern: 'git push', action: 'ask' },
    { pattern: 'git commit', action: 'ask' },
  ])
  const merged = [...globalRules, ...project.rules]
  assert.equal(evaluate(merged, 'allow', 'git push').action, 'allow')
  assert.equal(evaluate(merged, 'allow', 'npm publish').action, 'deny')
  assert.equal(evaluate(merged, 'allow', 'git commit').action, 'ask')
  assert.equal(evaluate(merged, 'allow', 'git status').action, 'allow')
})

test('project defaultAction overrides the global default and project rules may be empty', () => {
  const root = tempDir()
  writePolicy(root, { defaultAction: 'deny' })
  const loader = createProjectPolicyLoader(() => {})
  const project = loader(root)
  assert.deepEqual(project.rules, [])
  assert.equal(project.defaultAction, 'deny')
  assert.equal(evaluate(project.rules, project.defaultAction ?? 'allow', 'echo hi').action, 'deny')
})

test('the loader caches by file version, refreshes on change, and clears on deletion', () => {
  const root = tempDir()
  const path = writePolicy(root, { rules: [{ pattern: 'git push', action: 'deny' }] })
  const loader = createProjectPolicyLoader(() => {})

  const first = loader(root)
  assert.equal(first.rules.length, 1)
  assert.equal(loader(root), first)

  writePolicy(root, { rules: [{ pattern: 'git push', action: 'deny' }, { pattern: 'git status', action: 'ask' }] })
  const second = loader(root)
  assert.equal(second.rules.length, 2)
  assert.notEqual(second, first)

  rmSync(path)
  const third = loader(root)
  assert.equal(third.rules.length, 0)
  assert.equal(third.defaultAction, undefined)
})

test('broken or oversized project files fall back to the global policy and warn once', () => {
  const warnings = []
  const loader = createProjectPolicyLoader(message => warnings.push(message))

  const missing = tempDir()
  assert.equal(loader(missing).rules.length, 0)
  assert.deepEqual(warnings, [])

  const broken = tempDir()
  writePolicy(broken, '{ not json')
  assert.equal(loader(broken).rules.length, 0)
  assert.equal(loader(broken).rules.length, 0)
  assert.equal(warnings.length, 1)

  const oversized = tempDir()
  writePolicy(oversized, `${JSON.stringify({ rules: [] })}${' '.repeat(256 * 1024)}`)
  assert.equal(loader(oversized).rules.length, 0)
  assert.equal(warnings.length, 2)
})

test('invalid project rules warn once and valid rules still apply', () => {
  const warnings = []
  const loader = createProjectPolicyLoader(message => warnings.push(message))
  const root = tempDir()
  writePolicy(root, {
    rules: [
      { pattern: 'npm publish', action: 'deny' },
      { pattern: '', action: 'ask' },
    ],
  })
  const project = loader(root)
  assert.equal(project.rules.length, 1)
  assert.equal(project.rules[0].pattern, 'npm publish')
  assert.equal(warnings.length, 1)
  loader(root)
  assert.equal(warnings.length, 1)
})

test('project rules carry their refusal reason into evaluation', () => {
  const root = tempDir()
  mkdirSync(join(root, '.git'))
  writePolicy(root, {
    rules: [{ pattern: 'npm publish', action: 'deny', reason: '发布由用户手动执行。' }],
  })
  const loader = createProjectPolicyLoader(() => {})
  const project = loader(root)
  assert.equal(project.rules.length, 1)
  const hit = evaluate(compileRules(project.rules), 'allow', 'npm publish')
  assert.equal(hit.action, 'deny')
  assert.equal(hit.reason, '发布由用户手动执行。')
})

test('project rules may be regular expressions', () => {
  const root = tempDir()
  mkdirSync(join(root, '.git'))
  writePolicy(root, {
    rules: [{ pattern: 're:git\\s+add\\b.*&&.*git\\s+commit\\b', action: 'deny' }],
  })
  const loader = createProjectPolicyLoader(() => {})
  const project = loader(root)
  assert.equal(project.rules.length, 1)
  assert.equal(evaluate(project.rules, 'allow', 'git add . && git commit -m x').action, 'deny')
  assert.equal(evaluate(project.rules, 'allow', 'git commit -m x').action, 'allow')
})
