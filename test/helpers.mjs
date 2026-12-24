import { createCipheriv, createDecipheriv, createHmac } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const ROOT = new URL('../', import.meta.url)
const BUNDLES = new Map()
const encoder = new TextEncoder()
const decoder = new TextDecoder()

export const UA_IOS = 'com.google.ios.youtube/19.0 (iPhone; CPU iPhone OS 17_0)'

export function bundle(name) {
  let code = BUNDLES.get(name)

  if (!code) {
    code = readFileSync(
      fileURLToPath(new URL(`dist/youtube.${name}.js`, ROOT)),
      'utf8'
    )
    BUNDLES.set(name, code)
  }

  return code
}

export function toBytes(value) {
  if (value == null) return new Uint8Array(0)
  if (value instanceof Uint8Array) return value
  if (value instanceof ArrayBuffer) return new Uint8Array(value)

  return Uint8Array.from(value)
}

export function toArrayBuffer(value) {
  if (value == null) return undefined
  const bytes = toBytes(value)

  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
  )
}

export function bytesOf(bodyBytes) {
  return bodyBytes == null ? undefined : new Uint8Array(bodyBytes)
}

function makePrefs(store, behavior) {
  return {
    valueForKey(key) {
      if (behavior === 'throw') {
        throw new Error('prefs should not be read')
      }

      return store[key] ?? null
    },
    setValueForKey(value, key) {
      store[key] = value

      return true
    }
  }
}

function makeRequest({
  url,
  headers = {},
  bodyBytes,
  bodyAccess = 'normal',
  requestHeaders
}) {
  const request = { url, headers: requestHeaders ?? headers }

  if (bodyAccess === 'throw') {
    Object.defineProperty(request, 'bodyBytes', {
      get() {
        throw new Error('bodyBytes should not be read')
      }
    })
  } else {
    request.bodyBytes = toArrayBuffer(bodyBytes)
  }

  return request
}

function normalizeDone(result) {
  if (result == null) return result
  const out = {}

  if (result.status !== undefined) out.status = result.status
  if (result.headers) out.headers = { ...result.headers }

  if (result.bodyBytes !== undefined) {
    const source = new Uint8Array(result.bodyBytes)
    const copy = new Uint8Array(source.length)

    copy.set(source)
    out.bodyBytes = copy.buffer
  }

  return out
}

function execute(name, globals) {
  let out
  const logs = []
  const context = {
    console: { log: (...args) => logs.push(['log', ...args]) },
    $done: result => {
      out = normalizeDone(result)
    },
    $notify: (...args) => logs.push(['notify', ...args]),
    ...globals
  }

  vm.runInNewContext(bundle(name), context, {
    filename: `youtube.${name}.js`
  })

  return { out, logs }
}

export function runRequest({
  url,
  headers = {},
  bodyBytes,
  prefs = {},
  bodyAccess = 'normal',
  prefsAccess = 'normal'
}) {
  const store = { ...prefs }
  const request = makeRequest({ url, headers, bodyBytes, bodyAccess })
  const { out, logs } = execute('request', {
    $request: request,
    $prefs: makePrefs(store, prefsAccess)
  })

  return { out, store, logs }
}

export function runResponse({
  url,
  bodyBytes,
  prefs = {},
  headers = { 'Content-Type': 'application/x-protobuf' },
  requestHeaders = { 'User-Agent': UA_IOS },
  prefsAccess = 'normal'
}) {
  const store = { ...prefs }
  const response = {
    headers,
    bodyBytes: toArrayBuffer(bodyBytes)
  }
  const { out, logs } = execute('response', {
    $request: makeRequest({
      url,
      headers: requestHeaders,
      bodyAccess: 'throw'
    }),
    $response: response,
    $prefs: makePrefs(store, prefsAccess)
  })

  return { out, store, logs }
}

export function runUmp({
  url = 'https://rr1---sn.googlevideo.com/initplayback?x=1&ack=2',
  bodyBytes,
  prefs = {},
  headers = { 'Content-Type': 'application/octet-stream' },
  requestHeaders = { 'User-Agent': UA_IOS },
  prefsAccess = 'normal'
}) {
  const store = { ...prefs }
  const response = {
    headers,
    bodyBytes: toArrayBuffer(bodyBytes)
  }
  const request = makeRequest({
    url,
    headers: requestHeaders,
    bodyAccess: 'throw'
  })
  const { out, logs } = execute('ump', {
    $request: request,
    $response: response,
    $prefs: makePrefs(store, prefsAccess)
  })

  return { out, store, logs }
}

export function concat(...parts) {
  let total = 0

  for (const part of parts) total += part.length
  const out = new Uint8Array(total)
  let at = 0

  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }

  return out
}

export function varint(value) {
  const bytes = []
  let v = value

  while (v >= 0x80) {
    bytes.push((v % 0x80) | 0x80)
    v = Math.floor(v / 0x80)
  }

  bytes.push(v)

  return Uint8Array.from(bytes)
}

export function varintField(no, value) {
  return concat(varint(no * 8), varint(value))
}

export function bytesField(no, value) {
  const bytes = toBytes(value)

  return concat(varint(no * 8 + 2), varint(bytes.length), bytes)
}

export function messageField(no, ...parts) {
  return bytesField(no, concat(...parts))
}

export function stringField(no, value) {
  return bytesField(no, encoder.encode(value))
}

export function utf8(value) {
  return encoder.encode(value)
}

export function decodeUtf8(bytes) {
  return decoder.decode(bytes)
}

export function readVarint(bytes, start = 0) {
  let value = 0
  let shift = 0
  let p = start

  for (;;) {
    const b = bytes[p++]

    if (b === undefined) throw new Error('truncated varint')
    value += (b & 0x7f) * 2 ** shift
    if ((b & 0x80) === 0) return [value, p]
    shift += 7
  }
}

export function parseFields(bytes) {
  const fields = []
  let p = 0

  while (p < bytes.length) {
    const start = p
    const [tag, afterTag] = readVarint(bytes, p)

    p = afterTag
    const no = Math.floor(tag / 8)
    const wire = tag & 7

    if (wire === 0) {
      const [value, next] = readVarint(bytes, p)

      p = next
      fields.push({ no, wire, value, start, end: p })
    } else if (wire === 2) {
      const [length, at] = readVarint(bytes, p)
      const end = at + length

      if (end > bytes.length) throw new Error('truncated field')
      fields.push({
        no,
        wire,
        payload: bytes.subarray(at, end),
        start,
        end
      })
      p = end
    } else if (wire === 1) {
      p += 8
      fields.push({ no, wire, start, end: p })
    } else if (wire === 5) {
      p += 4
      fields.push({ no, wire, start, end: p })
    } else {
      throw new Error(`unsupported wire type ${wire}`)
    }
  }

  return fields
}

export function payloadOf(bytes, no) {
  return parseFields(bytes).find(field => field.no === no && field.wire === 2)
    ?.payload
}

export function valuesOf(bytes, no) {
  return parseFields(bytes)
    .filter(field => field.no === no && field.wire === 0)
    .map(field => field.value)
}

export function encryptCtr(key, iv, data) {
  const cipher = createCipheriv('aes-128-ctr', key.subarray(0, 16), iv)

  return concat(cipher.update(data), cipher.final())
}

export function decryptCtr(key, iv, data) {
  const decipher = createDecipheriv('aes-128-ctr', key.subarray(0, 16), iv)

  return concat(decipher.update(data), decipher.final())
}

export function hmacSha256(key, ...chunks) {
  const mac = createHmac('sha256', key)

  for (const chunk of chunks) mac.update(chunk)

  return new Uint8Array(mac.digest())
}

export function base64(bytes) {
  return Buffer.from(bytes).toString('base64')
}

export function umpVarint(value) {
  if (value < 1 << 7) return Uint8Array.of(value)

  if (value < 1 << 14) {
    return Uint8Array.of((value & 63) | 128, value >> 6)
  }

  if (value < 1 << 21) {
    return Uint8Array.of((value & 31) | 192, (value >> 5) & 255, value >> 13)
  }

  if (value < 1 << 28) {
    return Uint8Array.of(
      (value & 15) | 224,
      (value >> 4) & 255,
      (value >> 12) & 255,
      value >> 20
    )
  }

  return Uint8Array.of(
    240,
    value & 255,
    (value >> 8) & 255,
    (value >> 16) & 255,
    value >> 24
  )
}

export function umpPart(type, data) {
  const bytes = toBytes(data)

  return concat(umpVarint(type), umpVarint(bytes.length), bytes)
}

const ONESIE_HEADER = Uint8Array.of(0x08, 25)

export function makeEncryptedPart({
  key,
  iv,
  payload,
  algorithm = 1,
  hmacKey = key.subarray(16)
}) {
  const encryptedContent = encryptCtr(key, iv, payload)
  const hmac = hmacSha256(hmacKey, encryptedContent, iv)

  return concat(
    bytesField(1, encryptedContent),
    bytesField(2, hmac),
    bytesField(3, iv),
    algorithm ? varintField(4, algorithm) : new Uint8Array(0)
  )
}

export function makeOnesieStream(partBytes) {
  return concat(umpPart(10, ONESIE_HEADER), umpPart(11, partBytes))
}

function readUmpVarint(bytes, start) {
  const first = bytes[start]

  if (first === undefined) throw new Error('truncated UMP varint')
  let size = 0

  for (let i = 1; i <= 5; i++) {
    if ((first & (128 >> (i - 1))) === 0) {
      size = i
      break
    }
  }

  if (!size) throw new Error('invalid UMP varint')
  let value = 0
  let shift = 0

  if (size !== 5) {
    shift = 8 - size
    value = first & ((1 << shift) - 1)
  }

  let p = start + 1

  for (let i = 1; i < size; i++) {
    value |= bytes[p++] << shift
    shift += 8
  }

  return [value >>> 0, p]
}

export function parseUmp(bytes) {
  const parts = []
  let p = 0

  while (p < bytes.length) {
    const [type, afterType] = readUmpVarint(bytes, p)
    const [length, afterLength] = readUmpVarint(bytes, afterType)
    const end = afterLength + length

    if (end > bytes.length) throw new Error('truncated UMP part')
    parts.push({ type, data: bytes.subarray(afterLength, end) })
    p = end
  }

  return parts
}

export function decodeEncryptedPart(bytes) {
  const fields = parseFields(bytes)
  const get = no =>
    fields.find(field => field.no === no && field.wire === 2)?.payload ??
    new Uint8Array(0)

  return {
    encryptedContent: get(1),
    hmac: get(2),
    iv: get(3),
    algorithm:
      fields.find(field => field.no === 4 && field.wire === 0)?.value ?? 0
  }
}
