const MAX_VARINT_BYTES = 10

export function readVarint(
  buf: Uint8Array,
  pos: number,
  maxBytes = MAX_VARINT_BYTES
): [value: number, next: number] {
  let value = 0
  let scale = 1
  let p = pos
  for (let i = 0; i < maxBytes; i++) {
    const byte = buf[p++]
    if (byte === undefined) throw new Error('Truncated protobuf varint')
    value += (byte & 0x7f) * scale
    if ((byte & 0x80) === 0) return [value, p]
    scale *= 128
  }
  throw new Error('Invalid protobuf varint')
}

export function scanVarint(
  buf: Uint8Array,
  pos: number,
  maxBytes = MAX_VARINT_BYTES
): [value: number, next: number] {
  let value = 0
  let shift = 0
  let p = pos
  for (let i = 0; i < maxBytes; i++) {
    const byte = buf[p++]
    if (byte === undefined) break
    value |= (byte & 0x7f) << shift
    if ((byte & 0x80) === 0) break
    shift += 7
  }
  return [value, p]
}

export function skipField(buf: Uint8Array, pos: number, wire: number): number {
  if (wire === 0) {
    while (buf[pos++] & 0x80);
    return pos
  }
  if (wire === 2) {
    const [len, start] = scanVarint(buf, pos)
    return start + len
  }
  if (wire === 5) return pos + 4
  if (wire === 1) return pos + 8
  throw new Error('unsupported wire type ' + wire)
}

export function encodeVarint(value: number): Uint8Array {
  const out: number[] = []
  let v = value >>> 0
  while (v > 0x7f) {
    out.push((v & 0x7f) | 0x80)
    v >>>= 7
  }
  out.push(v)
  return Uint8Array.from(out)
}

const nativeEncoder =
  typeof TextEncoder !== 'undefined' ? new TextEncoder() : undefined
const nativeDecoder =
  typeof TextDecoder !== 'undefined'
    ? new TextDecoder('utf-8', { ignoreBOM: true })
    : undefined

export function utf8Encode(value: string): Uint8Array {
  if (nativeEncoder) return nativeEncoder.encode(value)
  const out: number[] = []
  for (let i = 0; i < value.length; i++) {
    let code = value.charCodeAt(i)
    if (code < 0x80) {
      out.push(code)
    } else if (code < 0x800) {
      out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f))
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < value.length) {
      const next = value.charCodeAt(i + 1)
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00)
        i++
        out.push(
          0xf0 | (code >> 18),
          0x80 | ((code >> 12) & 0x3f),
          0x80 | ((code >> 6) & 0x3f),
          0x80 | (code & 0x3f)
        )
        continue
      }
      out.push(0xef, 0xbf, 0xbd)
    } else if (code >= 0xd800 && code <= 0xdfff) {
      out.push(0xef, 0xbf, 0xbd)
    } else {
      out.push(
        0xe0 | (code >> 12),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      )
    }
  }
  return Uint8Array.from(out)
}

export function utf8Decode(value: Uint8Array): string {
  if (nativeDecoder) return nativeDecoder.decode(value)
  let out = ''
  let i = 0
  while (i < value.length) {
    const b0 = value[i++]
    if (b0 < 0x80) {
      out += String.fromCharCode(b0)
    } else if (b0 < 0xe0) {
      const b1 = value[i++] & 0x3f
      out += String.fromCharCode(((b0 & 0x1f) << 6) | b1)
    } else if (b0 < 0xf0) {
      const b1 = value[i++] & 0x3f
      const b2 = value[i++] & 0x3f
      out += String.fromCharCode(((b0 & 0x0f) << 12) | (b1 << 6) | b2)
    } else {
      const b1 = value[i++] & 0x3f
      const b2 = value[i++] & 0x3f
      const b3 = value[i++] & 0x3f
      let code = ((b0 & 0x07) << 18) | (b1 << 12) | (b2 << 6) | b3
      code -= 0x10000
      out += String.fromCharCode(0xd800 + (code >> 10), 0xdc00 + (code & 0x3ff))
    }
  }
  return out
}

export function concatBytes(parts: Uint8Array[]): Uint8Array {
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

export function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false
  }
  return true
}

export function containsBytes(buf: Uint8Array, needle: Uint8Array): boolean {
  if (!needle.length) return true
  const last = buf.length - needle.length
  const first = needle[0]
  for (
    let i = buf.indexOf(first);
    i !== -1 && i <= last;
    i = buf.indexOf(first, i + 1)
  ) {
    let j = 1
    while (j < needle.length && buf[i + j] === needle[j]) j++
    if (j === needle.length) return true
  }
  return false
}

const ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

const BASE64_VALUE = new Int8Array(128).fill(-1)
for (let i = 0; i < ALPHABET.length; i++) {
  BASE64_VALUE[ALPHABET.charCodeAt(i)] = i
}

export function base64decode(s: string): Uint8Array {
  const clean = s.replace(/=+$/, '')
  const out = new Uint8Array((clean.length * 3) >> 2)
  let o = 0
  let buf = 0
  let bits = 0
  for (const ch of clean) {
    const code = ch.charCodeAt(0)
    buf = (buf << 6) | (code < 128 ? BASE64_VALUE[code] : -1)
    bits += 6
    if (bits >= 8) {
      bits -= 8
      out[o++] = (buf >> bits) & 255
    }
  }
  return out.subarray(0, o)
}

export function base64encode(bytes: Uint8Array): string {
  let out = ''
  let i = 0
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2]
    out +=
      ALPHABET[(n >> 18) & 63] +
      ALPHABET[(n >> 12) & 63] +
      ALPHABET[(n >> 6) & 63] +
      ALPHABET[n & 63]
  }
  const rest = bytes.length - i
  if (rest === 1) {
    const n = bytes[i] << 16
    out += ALPHABET[(n >> 18) & 63] + ALPHABET[(n >> 12) & 63] + '=='
  } else if (rest === 2) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8)
    out +=
      ALPHABET[(n >> 18) & 63] +
      ALPHABET[(n >> 12) & 63] +
      ALPHABET[(n >> 6) & 63] +
      '='
  }
  return out
}

export interface WireField {
  no: number
  wire: number
  data: Uint8Array
  raw: Uint8Array
}

export function encodeField(
  no: number,
  value: Uint8Array | string | number
): Uint8Array {
  if (typeof value === 'number') {
    return concatBytes([encodeVarint((no << 3) >>> 0), encodeVarint(value)])
  }
  const data = typeof value === 'string' ? utf8Encode(value) : value
  return concatBytes([
    encodeVarint(((no << 3) | 2) >>> 0),
    encodeVarint(data.length),
    data
  ])
}

export function encodePath(
  path: number[],
  value: Uint8Array | string | number
): Uint8Array {
  let out: Uint8Array | string | number = value
  for (let i = path.length - 1; i >= 0; i--) {
    out = encodeField(path[i], out)
  }
  return out as Uint8Array
}

export function parseWire(buf: Uint8Array): WireField[] {
  const fields: WireField[] = []
  let pos = 0
  while (pos < buf.length) {
    const start = pos
    const [tag, afterTag] = readVarint(buf, pos, 5)
    const no = tag >>> 3
    const wire = tag & 7
    if (!no) throw new Error('Invalid protobuf field')
    let dataStart = afterTag
    let end: number
    if (wire === 2) {
      const [len, afterLen] = readVarint(buf, afterTag, 5)
      dataStart = afterLen
      end = afterLen + len
    } else if (wire === 1) {
      end = afterTag + 8
    } else if (wire === 5) {
      end = afterTag + 4
    } else if (wire === 0) {
      let p = afterTag
      let count = 0
      for (;;) {
        const byte = buf[p++]
        if (byte === undefined) throw new Error('Truncated protobuf field')
        if (++count > MAX_VARINT_BYTES)
          throw new Error('Invalid protobuf field')
        if ((byte & 0x80) === 0) break
      }
      end = p
    } else {
      throw new Error('Unsupported protobuf wire type ' + wire)
    }
    if (end > buf.length) throw new Error('Truncated protobuf field')
    fields.push({
      no,
      wire,
      data: buf.subarray(dataStart, end),
      raw: buf.subarray(start, end)
    })
    pos = end
  }
  return fields
}

export function rewriteBinaryPath(
  bytes: Uint8Array,
  path: number[],
  transform: (bytes: Uint8Array) => Uint8Array
): Uint8Array {
  if (path.length === 0) return transform(bytes)
  const [no, ...rest] = path
  let changed = false
  const chunks = parseWire(bytes).flatMap(field => {
    if (field.no !== no || field.wire !== 2) return [field.raw]
    const data = rewriteBinaryPath(field.data, rest, transform)
    if (data && bytesEqual(data, field.data)) return [field.raw]
    changed = true
    return [encodeField(no, data)]
  })
  return changed ? concatBytes(chunks) : bytes
}

export function bytesField(
  bytes: Uint8Array,
  number: number,
  unique = false
): Uint8Array | undefined {
  let first: Uint8Array | undefined
  for (const field of parseWire(bytes)) {
    if (field.no !== number || field.wire !== 2) continue
    if (!unique) return field.data
    if (first) return undefined
    first = field.data
  }
  return first
}

export function binaryAt(
  bytes: Uint8Array,
  path: number[]
): Uint8Array | undefined {
  let current: Uint8Array | undefined = bytes
  for (const no of path) {
    if (!current) return undefined
    current = bytesField(current, no, true)
    if (!current) return undefined
  }
  return current
}
