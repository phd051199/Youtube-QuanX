import { gzipSync, gunzipSync } from 'fflate'
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  UA_IOS,
  base64,
  bytesOf,
  concat,
  decodeEncryptedPart,
  decryptCtr,
  hmacSha256,
  makeEncryptedPart,
  makeOnesieStream,
  messageField,
  parseFields,
  parseUmp,
  payloadOf,
  runUmp,
  utf8,
  valuesOf,
  varintField
} from './helpers.mjs'

const key = Uint8Array.from({ length: 32 }, (_, i) => (i * 7 + 3) & 255)
const otherKey = Uint8Array.from({ length: 32 }, (_, i) => (i * 5 + 9) & 255)
const iv = Uint8Array.from({ length: 16 }, (_, i) => (i * 11 + 1) & 255)
const URL = 'https://rr1---sn.googlevideo.com/initplayback?x=1&ack=2'

function configFor(clientKey, encryptKey = clientKey) {
  return {
    YouTubeConfig: JSON.stringify({
      youtube: {
        clientKey: base64(clientKey),
        encryptKey: base64(encryptKey)
      }
    })
  }
}

function sameBytes(a, b) {
  return Buffer.from(a).equals(Buffer.from(b))
}

function playerWithAds() {
  return concat(messageField(7), messageField(2))
}

function watchResponse(player) {
  return messageField(4, messageField(2, player))
}

test('onesie gzip payload is decrypted, cleaned, recompressed and re-encrypted', () => {
  const payload = gzipSync(watchResponse(playerWithAds()))
  const partBytes = makeEncryptedPart({ key, iv, payload, algorithm: 1 })
  const stream = makeOnesieStream(partBytes)
  const prefs = configFor(key)

  const result = runUmp({ url: URL, bodyBytes: stream, prefs })

  assert.ok(result.out.bodyBytes)
  assert.equal(result.out.headers['Content-Type'], 'application/octet-stream')
  assert.equal(result.out.headers['Cache-Control'], 'no-store')
  assert.deepEqual(result.store, prefs)

  const parts = parseUmp(bytesOf(result.out.bodyBytes))

  assert.equal(parts.length, 2)
  assert.equal(parts[0].type, 10)
  assert.equal(parts[1].type, 11)
  const part = decodeEncryptedPart(parts[1].data)

  assert.equal(part.algorithm, 1)
  assert.deepEqual(Array.from(part.iv), Array.from(iv))
  const expectedMac = hmacSha256(key.subarray(16), part.encryptedContent, iv)

  assert.equal(sameBytes(part.hmac, expectedMac), true)

  const plain = gunzipSync(decryptCtr(key, iv, part.encryptedContent))
  const content = payloadOf(plain, 4)
  const player = payloadOf(content, 2)
  const playerFields = parseFields(player)

  assert.equal(
    playerFields.some(field => field.no === 7),
    false
  )
  const status = payloadOf(player, 2)
  const background = payloadOf(payloadOf(status, 11), 64657230)

  assert.deepEqual(valuesOf(background, 1), [1])
})

test('onesie NONE payload is rewritten without compression', () => {
  const payload = watchResponse(playerWithAds())
  const partBytes = makeEncryptedPart({ key, iv, payload, algorithm: 0 })
  const stream = makeOnesieStream(partBytes)

  const result = runUmp({
    url: URL,
    bodyBytes: stream,
    prefs: configFor(key)
  })
  const parts = parseUmp(bytesOf(result.out.bodyBytes))
  const part = decodeEncryptedPart(parts[1].data)

  assert.equal(part.algorithm, 0)
  const plain = decryptCtr(key, iv, part.encryptedContent)
  const player = payloadOf(payloadOf(plain, 4), 2)

  assert.equal(
    parseFields(player).some(field => field.no === 7),
    false
  )
})

test('onesie payload with nothing to change passes through untouched', () => {
  const active = messageField(
    2,
    messageField(11, messageField(64657230, varintField(1, 1)))
  )
  const payload = watchResponse(active)
  const partBytes = makeEncryptedPart({ key, iv, payload, algorithm: 0 })
  const stream = makeOnesieStream(partBytes)

  const result = runUmp({
    url: URL,
    bodyBytes: stream,
    prefs: configFor(key)
  })

  assert.equal(sameBytes(bytesOf(result.out.bodyBytes), stream), true)
  assert.equal(result.out.headers, undefined)
})

test('wrong key drops the cached key and passes the body through', () => {
  const payload = gzipSync(watchResponse(playerWithAds()))
  const partBytes = makeEncryptedPart({ key, iv, payload, algorithm: 1 })
  const stream = makeOnesieStream(partBytes)

  const result = runUmp({
    url: URL,
    bodyBytes: stream,
    prefs: configFor(otherKey)
  })

  assert.equal(sameBytes(bytesOf(result.out.bodyBytes), stream), true)
  assert.equal(result.out.headers, undefined)
  assert.equal(result.store.YouTubeConfig, '{}')
})

test('unsupported compression keeps the cached key', () => {
  const partBytes = makeEncryptedPart({
    key,
    iv,
    payload: utf8('brotli payload'),
    algorithm: 2
  })
  const stream = makeOnesieStream(partBytes)
  const prefs = configFor(key)

  const result = runUmp({ url: URL, bodyBytes: stream, prefs })

  assert.equal(sameBytes(bytesOf(result.out.bodyBytes), stream), true)
  assert.equal(result.out.headers, undefined)
  assert.deepEqual(result.store, prefs)
})

test('gzip bombs are rejected without dropping the key', () => {
  const bomb = gzipSync(new Uint8Array(9 << 20))
  const partBytes = makeEncryptedPart({ key, iv, payload: bomb, algorithm: 1 })
  const stream = makeOnesieStream(partBytes)
  const prefs = configFor(key)

  const result = runUmp({ url: URL, bodyBytes: stream, prefs })

  assert.equal(sameBytes(bytesOf(result.out.bodyBytes), stream), true)
  assert.equal(result.out.headers, undefined)
  assert.deepEqual(result.store, prefs)
})

test('short cached keys are discarded and the body passes through', () => {
  const shortKey = Uint8Array.from({ length: 16 }, (_, i) => i + 1)
  const stream = Uint8Array.of(1, 2, 3, 4)
  const result = runUmp({
    url: URL,
    bodyBytes: stream,
    prefs: configFor(shortKey)
  })

  assert.equal(sameBytes(bytesOf(result.out.bodyBytes), stream), true)
  assert.equal(result.out.headers, undefined)
  assert.equal(result.store.YouTubeConfig, '{}')
})

test('missing cached key returns an empty response', () => {
  const stream = Uint8Array.of(1, 2, 3, 4)
  const result = runUmp({ url: URL, bodyBytes: stream, prefs: {} })

  assert.equal(result.out.status, 'HTTP/1.1 200')
  assert.equal(result.out.headers['Content-Type'], 'text/plain')
  assert.equal(new Uint8Array(result.out.bodyBytes).length, 0)
  assert.deepEqual(result.store, {})
})

test('ump requests with a read guard still resolve via cached context', () => {
  const payload = watchResponse(playerWithAds())
  const partBytes = makeEncryptedPart({ key, iv, payload, algorithm: 0 })
  const stream = makeOnesieStream(partBytes)
  const result = runUmp({
    url: URL,
    bodyBytes: stream,
    prefs: configFor(key),
    requestHeaders: { 'User-Agent': UA_IOS }
  })

  assert.ok(result.out.bodyBytes)
})
