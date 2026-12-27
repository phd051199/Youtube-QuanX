import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  UA_IOS,
  base64,
  bytesField,
  concat,
  messageField,
  runRequest,
  utf8
} from './helpers.mjs'

const AD_BREAK_URL =
  'https://youtubei.googleapis.com/youtubei/v1/player/ad_break?prettyPrint=false'
const INIT_PLAYBACK_URL =
  'https://rr1---sn.googlevideo.com/initplayback?x=1&ack=2'
const CONFIG_KEY = 'YouTubeConfig'

function storedConfig(clientKey, encryptKey = clientKey) {
  return {
    [CONFIG_KEY]: JSON.stringify({
      youtube: { clientKey: base64(clientKey), encryptKey: base64(encryptKey) }
    })
  }
}

function keyBody(clientKey) {
  return concat(messageField(3, bytesField(5, clientKey)), new Uint8Array(0))
}

test('ad_break is answered locally without reading prefs or body', () => {
  const result = runRequest({
    url: AD_BREAK_URL,
    headers: {},
    bodyAccess: 'throw',
    prefsAccess: 'throw'
  })

  assert.equal(result.out.status, 'HTTP/1.1 200')
  assert.equal(result.out.headers['Content-Type'], 'application/x-protobuf')
  assert.equal(new Uint8Array(result.out.bodyBytes).length, 0)
})

for (const route of ['browse', 'guide']) {
  test(`${route} strips conditional headers and disables caching`, () => {
    const result = runRequest({
      url: `https://youtubei-att.googleapis.com/youtubei/v1/${route}?prettyPrint=false`,
      headers: {
        'If-None-Match': '"abc"',
        'if-modified-since': 'Mon, 01 Jan 2024 00:00:00 GMT',
        'User-Agent': UA_IOS,
        'X-Keep': '1'
      },
      bodyAccess: 'throw',
      prefsAccess: 'throw'
    })

    assert.deepEqual(result.out.headers, {
      'User-Agent': UA_IOS,
      'X-Keep': '1',
      'Cache-Control': 'no-cache'
    })
  })
}

test('cache-bust passes through when no conditional headers are present', () => {
  const result = runRequest({
    url: 'https://youtubei.googleapis.com/youtubei/v1/browse',
    headers: { 'User-Agent': UA_IOS },
    bodyAccess: 'throw',
    prefsAccess: 'throw'
  })

  assert.deepEqual(result.out, {})
})

test('log_event ignores unrelated headers without reading prefs or body', () => {
  const result = runRequest({
    url: 'https://youtubei.googleapis.com/youtubei/v1/log_event?x=1',
    headers: { 'User-Agent': UA_IOS, 'X-Other': '1' },
    bodyAccess: 'throw',
    prefsAccess: 'throw'
  })

  assert.deepEqual(result.out, {})
})

test('log_event drops hot hash while no onesie key is cached', () => {
  const result = runRequest({
    url: 'https://youtubei.googleapis.com/youtubei/v1/log_event?x=1',
    headers: {
      'User-Agent': UA_IOS,
      'X-YouTube-Hot-Hash-Data': 'abc',
      'X-Keep': '1'
    }
  })

  assert.deepEqual(result.out.headers, {
    'User-Agent': UA_IOS,
    'X-Keep': '1'
  })
  assert.deepEqual(result.store, {})
})

test('log_event keeps hot hash when a onesie key is cached', () => {
  const result = runRequest({
    url: 'https://youtubei.googleapis.com/youtubei/v1/log_event?x=1',
    headers: {
      'User-Agent': UA_IOS,
      'X-YouTube-Hot-Hash-Data': 'abc'
    },
    prefs: storedConfig(utf8('client-key'))
  })

  assert.deepEqual(result.out, {})
})

test('log_event drops content-encoding only when a body is exposed', () => {
  const withBody = runRequest({
    url: 'https://youtubei.googleapis.com/youtubei/v1/log_event?x=1',
    headers: {
      'User-Agent': UA_IOS,
      'Content-Encoding': 'gzip',
      'X-Keep': '1'
    },
    bodyBytes: utf8('payload')
  })

  assert.deepEqual(withBody.out.headers, {
    'User-Agent': UA_IOS,
    'X-Keep': '1'
  })

  const withoutBody = runRequest({
    url: 'https://youtubei.googleapis.com/youtubei/v1/log_event?x=1',
    headers: {
      'User-Agent': UA_IOS,
      'Content-Encoding': 'gzip'
    }
  })

  assert.deepEqual(withoutBody.out, {})
})

test('log_event discards corrupt stored keys instead of throwing', () => {
  const invalidJson = runRequest({
    url: 'https://youtubei.googleapis.com/youtubei/v1/log_event',
    headers: { 'X-YouTube-Hot-Hash-Data': 'abc' },
    prefs: { [CONFIG_KEY]: '{bad json' }
  })

  assert.deepEqual(invalidJson.out.headers, {})

  const wrongShape = runRequest({
    url: 'https://youtubei.googleapis.com/youtubei/v1/log_event',
    headers: { 'X-YouTube-Hot-Hash-Data': 'abc' },
    prefs: {
      [CONFIG_KEY]: JSON.stringify({
        youtube: { clientKey: 42, encryptKey: 'eA==' }
      })
    }
  })

  assert.deepEqual(wrongShape.out.headers, {})
})

test('initplayback passes when the encrypted client key matches', () => {
  const clientKey = utf8('client-key-123')
  const encryptKey = utf8('encrypt-key-456')
  const prefs = storedConfig(clientKey, encryptKey)
  const result = runRequest({
    url: INIT_PLAYBACK_URL,
    headers: { 'User-Agent': UA_IOS },
    bodyBytes: keyBody(encryptKey),
    prefs
  })

  assert.deepEqual(result.out, {})
  assert.deepEqual(result.store, prefs)
})

test('initplayback clears the cached key on mismatch', () => {
  const result = runRequest({
    url: INIT_PLAYBACK_URL,
    headers: { 'User-Agent': UA_IOS },
    bodyBytes: keyBody(utf8('wrong-key')),
    prefs: storedConfig(utf8('client-key'), utf8('encrypt-key'))
  })

  assert.equal(result.out.status, 'HTTP/1.1 200')
  assert.equal(new Uint8Array(result.out.bodyBytes).length, 0)
  assert.equal(result.store[CONFIG_KEY], '{}')
})

test('initplayback blocks when no key is cached without writing prefs', () => {
  const result = runRequest({
    url: INIT_PLAYBACK_URL,
    headers: { 'User-Agent': UA_IOS },
    bodyBytes: keyBody(utf8('encrypt-key'))
  })

  assert.equal(result.out.status, 'HTTP/1.1 200')
  assert.deepEqual(result.store, {})
})

test('initplayback terminates on a malformed handshake body', () => {
  // A length varint can decode to a negative or huge span; the scan must not
  // let such an offset walk the loop forever.
  const malformed = Uint8Array.from(
    '32d7b4bed5ee764c0012dfbef915'.match(/../g),
    hex => parseInt(hex, 16)
  )
  const result = runRequest({
    url: INIT_PLAYBACK_URL,
    headers: { 'User-Agent': UA_IOS },
    bodyBytes: malformed,
    prefs: storedConfig(utf8('client-key'), utf8('encrypt-key'))
  })

  assert.equal(result.out.status, 'HTTP/1.1 200')
  assert.equal(new Uint8Array(result.out.bodyBytes).length, 0)
  assert.equal(result.store[CONFIG_KEY], '{}')
})

test('request passes unrelated endpoints through', () => {
  const result = runRequest({
    url: 'https://youtubei.googleapis.com/youtubei/v1/player?prettyPrint=false',
    headers: { 'User-Agent': UA_IOS },
    bodyAccess: 'throw',
    prefsAccess: 'throw'
  })

  assert.deepEqual(result.out, {})
})
