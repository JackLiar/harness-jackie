import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  DeleteError,
  deletionIncludesSession,
  isSessionId,
  parseDeleteRequest,
  sessionDirectory,
} from '../session-path.js'

const id = 'session-1bd975a8-3130-48c3-93a7-f28b525242d5'
const subagentId = '055f6356-b2ad-4228-b48a-1c6705268559'
const snapshot = {
  header: { id },
  location: { kind: 'jsonl', path: `/home/u/.dsh/sessions/--home-u--/${id}/session.v4.jsonl.zstd` },
}

test('resolves the Session directory from a materialized JSONL snapshot', () => {
  assert.equal(sessionDirectory(snapshot), `/home/u/.dsh/sessions/--home-u--/${id}`)
})

test('resolves a bare-UUID subagent Session directory', () => {
  assert.equal(sessionDirectory({
    header: { id: subagentId },
    location: { kind: 'jsonl', path: `/home/u/.dsh/sessions/--home-u--/${subagentId}/session.v4.jsonl.zstd` },
  }), `/home/u/.dsh/sessions/--home-u--/${subagentId}`)
})

test('refuses a bare-UUID directory that does not match the Session id', () => {
  assert.throws(() => sessionDirectory({
    header: { id: subagentId },
    location: { kind: 'jsonl', path: '/home/u/.dsh/sessions/--home-u--/11111111-1111-1111-1111-111111111111/session.v4.jsonl.zstd' },
  }), DeleteError)
})

test('refuses a directory that does not match the Session id', () => {
  const mismatch = {
    header: { id },
    location: { kind: 'jsonl', path: `/home/u/.dsh/sessions/--home-u--/session-other/session.v4.jsonl.zstd` },
  }
  assert.throws(() => sessionDirectory(mismatch), DeleteError)
})

test('refuses non-JSONL, relative, and root-level locations', () => {
  assert.throws(() => sessionDirectory({ header: { id }, location: { kind: 'sqlite' } }), DeleteError)
  assert.throws(() => sessionDirectory({ header: { id }, location: { kind: 'jsonl', path: 'relative/session.v4.jsonl' } }), DeleteError)
  assert.throws(() => sessionDirectory({ header: { id }, location: { kind: 'jsonl', path: `/${id}/session.v4.jsonl` } }), DeleteError)
  assert.throws(() => sessionDirectory({ header: { id } }), DeleteError)
})

test('validates a delete request and rejects a self-delete', () => {
  assert.deepEqual(parseDeleteRequest({ sessionId: id, currentSessionId: 'session-other' }), {
    sessionId: id,
    currentSessionId: 'session-other',
  })
  assert.deepEqual(parseDeleteRequest({ sessionId: subagentId, currentSessionId: id }), {
    sessionId: subagentId,
    currentSessionId: id,
  })
  assert.throws(() => parseDeleteRequest({ sessionId: id, currentSessionId: id }), error => {
    assert.equal(error.status, 409)
    return true
  })
  assert.throws(() => parseDeleteRequest({ sessionId: id }), DeleteError)
  assert.throws(() => parseDeleteRequest({ sessionId: '../etc/passwd', currentSessionId: 'session-other' }), DeleteError)
  assert.throws(() => parseDeleteRequest(null), DeleteError)
})

test('accepts any non-path Session id shape', () => {
  assert.equal(isSessionId(id), true)
  assert.equal(isSessionId('session-1'), true)
  assert.equal(isSessionId(subagentId), true)
  assert.equal(isSessionId('055F6356-B2AD-4228-B48A-1C6705268559'), true)
  assert.equal(isSessionId('not-a-session'), true)
  assert.equal(isSessionId('future-shape'), true)
  assert.equal(isSessionId('x'.repeat(160)), true)
})

test('rejects empty, oversized, path, and control-character Session ids', () => {
  assert.equal(isSessionId(''), false)
  assert.equal(isSessionId('../session-1'), false)
  assert.equal(isSessionId('session-1/../../etc/passwd'), false)
  assert.equal(isSessionId('session\\1'), false)
  assert.equal(isSessionId('session\n1'), false)
  assert.equal(isSessionId('.'), false)
  assert.equal(isSessionId('..'), false)
  assert.equal(isSessionId('x'.repeat(161)), false)
  assert.equal(isSessionId(undefined), false)
})

test('current-session guard follows only subagent and side descendants', () => {
  const headers = [
    { id: 'root' },
    { id: 'sub', parentSession: 'root', origin: 'subagent' },
    { id: 'side', parentSession: 'root', origin: 'side' },
    { id: 'subsub', parentSession: 'sub', origin: 'subagent' },
    { id: 'fork', parentSession: 'root' },
    { id: 'rewind', parentSession: 'root', origin: 'rewind' },
  ]
  assert.equal(deletionIncludesSession('root', 'root', headers), true)
  assert.equal(deletionIncludesSession('root', 'sub', headers), true)
  assert.equal(deletionIncludesSession('root', 'side', headers), true)
  assert.equal(deletionIncludesSession('root', 'subsub', headers), true)
  assert.equal(deletionIncludesSession('root', 'fork', headers), false)
  assert.equal(deletionIncludesSession('root', 'rewind', headers), false)
  assert.equal(deletionIncludesSession('root', 'other', headers), false)
})
