import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
let loaded
globalThis.window = {
  __ModuleLoader__: {
    load(definition) {
      loaded = definition
      definition.factory()
    },
  },
}
await import('../client.js')

test('client factory registers the colibri palette layer', () => {
  assert.equal(loaded.id, pkg.name)
  const captured = { source: undefined, tokens: undefined }
  globalThis.window.__ModuleLoader__.load = definition => {
    const mod = definition.factory()
    assert.deepEqual(mod.inject, ['theme'])
    mod.apply({
      effect: (fn, label) => {
        assert.match(label, /colibri-theme/)
        return fn()
      },
      theme: {
        overrideTokens: (source, tokens) => {
          captured.source = source
          captured.tokens = tokens
          return () => {}
        },
      },
    })
  }
  // Re-importing the module cannot re-run the top-level loader; call the
  // captured factory directly with the fresh loader.
  globalThis.window.__ModuleLoader__.load(loaded)
  assert.equal(captured.source, 'colibri-theme')
  assert.ok(captured.tokens)
})

test('every override is a light/dark string pair under a CSS variable name', () => {
  let tokens
  globalThis.window.__ModuleLoader__.load = definition => {
    definition.factory().apply({
      effect: fn => fn(),
      theme: {
        overrideTokens: (_source, value) => {
          tokens = value
          return () => {}
        },
      },
    })
  }
  globalThis.window.__ModuleLoader__.load(loaded)
  const names = Object.keys(tokens)
  assert.ok(names.length >= 100, `expected a broad palette, got ${names.length}`)
  for (const name of names) {
    assert.match(name, /^--[a-z0-9-]+$/)
    const pair = tokens[name]
    assert.equal(typeof pair.light, 'string', `${name} light`)
    assert.equal(typeof pair.dark, 'string', `${name} dark`)
  }
  for (const required of ['--dsw-alias-bg-base', '--dsw-alias-label-primary', '--shiki-token-constant']) {
    assert.ok(required in tokens, `missing ${required}`)
  }
  assert.notEqual(tokens['--dsw-alias-bg-base'].light, tokens['--dsw-alias-bg-base'].dark)
})
