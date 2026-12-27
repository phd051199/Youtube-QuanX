const MAX_VARINT_BYTES = 10

/** Read a base-128 varint; stops at the buffer end instead of throwing. */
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

export function encodeVarint(value: number): Uint8Array {
  const bytes: number[] = []
  let v = value >>> 0

  while (v > 0x7f) {
    bytes.push((v & 0x7f) | 0x80)
    v >>>= 7
  }

  bytes.push(v)

  return Uint8Array.from(bytes)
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

const nativeEncoder =
  typeof TextEncoder !== 'undefined' ? new TextEncoder() : undefined
const nativeDecoder =
  typeof TextDecoder !== 'undefined'
    ? new TextDecoder('utf-8', { ignoreBOM: true })
    : undefined

/** Fallback encoder for hosts without TextEncoder. */
function encodeUtf8Fallback(value: string): Uint8Array {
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

export function utf8Encode(value: string): Uint8Array {
  return nativeEncoder ? nativeEncoder.encode(value) : encodeUtf8Fallback(value)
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
      out += String.fromCharCode(((b0 & 0x1f) << 6) | (value[i++] & 0x3f))
    } else if (b0 < 0xf0) {
      const b1 = value[i++] & 0x3f
      const b2 = value[i++] & 0x3f

      out += String.fromCharCode(((b0 & 0x0f) << 12) | (b1 << 6) | b2)
    } else {
      const b1 = value[i++] & 0x3f
      const b2 = value[i++] & 0x3f
      const b3 = value[i++] & 0x3f
      const code = (((b0 & 0x07) << 18) | (b1 << 12) | (b2 << 6) | b3) - 0x10000

      out += String.fromCharCode(0xd800 + (code >> 10), 0xdc00 + (code & 0x3ff))
    }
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
  let written = 0
  let buf = 0
  let bits = 0

  for (const ch of clean) {
    const code = ch.charCodeAt(0)

    buf = (buf << 6) | (code < 128 ? BASE64_VALUE[code] : -1)
    bits += 6

    if (bits >= 8) {
      bits -= 8
      out[written++] = (buf >> bits) & 255
    }
  }

  return out.subarray(0, written)
}

/** Emit `chars` base64 symbols of the 24-bit group `n`, most significant first. */
function symbolsOf(n: number, chars: number): string {
  let out = ''

  for (let k = 0; k < chars; k++) {
    out += ALPHABET[(n >> (18 - 6 * k)) & 63]
  }

  return out
}

export function base64encode(bytes: Uint8Array): string {
  let out = ''
  let i = 0

  for (; i + 2 < bytes.length; i += 3) {
    out += symbolsOf((bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2], 4)
  }

  const rest = bytes.length - i

  if (rest === 1) out += symbolsOf(bytes[i] << 16, 2) + '=='
  else if (rest === 2)
    out += symbolsOf((bytes[i] << 16) | (bytes[i + 1] << 8), 3) + '='

  return out
}
