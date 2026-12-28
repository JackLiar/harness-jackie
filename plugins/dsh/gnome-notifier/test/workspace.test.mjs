import assert from 'node:assert/strict'
import { test } from 'node:test'
import { workspaceTitleOf } from '../workspace.js'

test('resolves the Workspace title without reading a removed Workspace.path field', async () => {
  const registry = {
    async resolveByPath(path) {
      return path === '/home/u/repo' ? { id: 'workspace-1', title: 'repo' } : undefined
    },
  }
  assert.equal(await workspaceTitleOf(registry, '/home/u/repo'), 'repo')
  assert.equal(await workspaceTitleOf(registry, '/home/u/missing'), undefined)
})

test('falls back when the registry is unavailable or its lookup rejects', async () => {
  assert.equal(await workspaceTitleOf(undefined, '/home/u/repo'), undefined)
  assert.equal(await workspaceTitleOf({}, '/home/u/repo'), undefined)
  assert.equal(await workspaceTitleOf({ resolveByPath: async () => null }, '/home/u/repo'), undefined)
  assert.equal(await workspaceTitleOf({
    async resolveByPath() {
      throw new Error('missing directory')
    },
  }, '/home/u/repo'), undefined)
  assert.equal(await workspaceTitleOf({ resolveByPath: async () => ({ title: '' }) }, '/home/u/repo'), undefined)
})
