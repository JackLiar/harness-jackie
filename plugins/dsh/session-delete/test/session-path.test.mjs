import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DeleteError, isSessionId, parseDeleteRequest, sessionDirectory } from '../session-path.js'

const id = 'session-1bd975a8-3130-48c3-93a7-f28b525242d5'
const snapshot = {
  header: { id },
  location: { kind: 'jsonl', path: `/home/u/.dsh/sessions/--home-u--/${id}/session.v4.jsonl.zstd` },
}

test('resolves the Session directory from a materialized JSONL snapshot', () => {
  assert.equal(sessionDirectory(snapshot), `/home/u/.dsh/sessions/--home-u--/${id}`)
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
  assert.throws(() => parseDeleteRequest({ sessionId: id, currentSessionId: id }), error => {
    assert.equal(error.status, 409)
    return true
  })
  assert.throws(() => parseDeleteRequest({ sessionId: id }), DeleteError)
  assert.throws(() => parseDeleteRequest({ sessionId: '../etc/passwd', currentSessionId: 'session-other' }), DeleteError)
  assert.throws(() => parseDeleteRequest(null), DeleteError)
})

test('recognizes store Session ids', () => {
  assert.equal(isSessionId(id), true)
  assert.equal(isSessionId('session-1'), true)
  assert.equal(isSessionId('not-a-session'), false)
  assert.equal(isSessionId(''), false)
})
