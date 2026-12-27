import { gzipSync, Gunzip } from 'fflate'

import { bytesEqual } from '../common/bytes'
import { aesCtr, hmacSha256 } from '../common/crypto'
import {
  LimitExceeded,
  MAX_BODY_BYTES,
  MAX_GZIP_BYTES,
  MAX_UMP_FRAMES
} from '../common/limits'
import {
  AES_KEY_BYTES,
  GZIP_FAST,
  HEADER_TYPE_ONESIE,
  PART_ENCRYPTED,
  PART_HEADER
} from '../constants'
import {
  CompressionAlgorithm,
  EncryptedInnertubeResponsePart
} from '../protobuf/ump/encrypted'
import { OnesieHeader } from '../protobuf/ump/onesieHeader'

interface UmpPart {
  type: number
  data: Uint8Array
}

/**
 * UMP frames are length-prefixed with a prefix-coded varint: the high bits of
 * the first byte say how many bytes follow (1..5 total).
 */
const UMP_VARINT_MAX = 5

function umpVarintSize(value: number): number {
  if (value < 1 << 7) return 1
  if (value < 1 << 14) return 2
  if (value < 1 << 21) return 3
  if (value < 1 << 28) return 4

  return UMP_VARINT_MAX
}

class UmpReader {
  private offset = 0

  constructor(private readonly buffer: Uint8Array) {}

  hasNext(): boolean {
    return this.offset < this.buffer.length
  }

  position(): number {
    return this.offset
  }

  private readU8(): number {
    if (this.offset >= this.buffer.length) {
      throw new Error('Truncated UMP part')
    }

    return this.buffer[this.offset++]
  }

  private readVarInt(): number {
    const first = this.readU8()
    let size = 0

    for (let i = 1; i <= UMP_VARINT_MAX; i++) {
      if ((first & (128 >> (i - 1))) === 0) {
        size = i
        break
      }
    }

    if (size < 1) throw new Error('Invalid size')

    // A 5-byte varint spends the whole first byte on the length, so the value
    // starts at the second byte; shorter forms keep `8 - size` low bits.
    let value = 0
    let shift = size === UMP_VARINT_MAX ? 0 : 8 - size

    if (shift > 0) value = first & ((1 << shift) - 1)

    for (let i = 1; i < size; i++) {
      value |= this.readU8() << shift
      shift += 8
    }

    return value
  }

  readPart(): UmpPart {
    const type = this.readVarInt()
    const length = this.readVarInt()

    if (length > this.buffer.length - this.offset) {
      throw new LimitExceeded('UMP part length')
    }

    const data = this.buffer.subarray(this.offset, this.offset + length)

    this.offset += length

    return { type, data }
  }
}

class UmpWriter {
  private buffer: Uint8Array
  private length = 0

  constructor(initialCapacity = 1024, prefix?: Uint8Array) {
    this.buffer = new Uint8Array(initialCapacity)

    if (prefix) {
      this.buffer.set(prefix)
      this.length = prefix.length
    }
  }

  private expand(size: number): void {
    if (this.length + size <= this.buffer.length) return
    const next = new Uint8Array(
      Math.max(this.buffer.length * 2, this.length + size)
    )

    next.set(this.buffer)
    this.buffer = next
  }

  /** Write `value` as an `size`-byte prefix-coded varint at the cursor. */
  private writeVarIntAt(value: number, size: number): void {
    const buffer = this.buffer
    let pos = this.length

    // A 5-byte varint is the escape form: a fixed 0xf0 marker and then the
    // value little-endian in the four bytes that follow.
    if (size === UMP_VARINT_MAX) {
      buffer[pos++] = 0xf0
    } else {
      // Otherwise the first byte holds the low `8 - size` bits of the value
      // under `size - 1` continuation bits, and the rest follows big-endian.
      const valueBits = 8 - size

      buffer[pos++] =
        (value & ((1 << valueBits) - 1)) | ((0xff << (valueBits + 1)) & 0xff)
      value >>>= valueBits
    }

    for (let i = 1; i < size; i++) {
      buffer[pos++] = value & 0xff
      value >>>= 8
    }

    this.length = pos
  }

  writePart(part: UmpPart): void {
    const typeSize = umpVarintSize(part.type)
    const lengthSize = umpVarintSize(part.data.length)

    this.expand(typeSize + lengthSize + part.data.length)
    this.writeVarIntAt(part.type, typeSize)
    this.writeVarIntAt(part.data.length, lengthSize)
    this.buffer.set(part.data, this.length)
    this.length += part.data.length
  }

  getBuffer(): Uint8Array {
    return this.buffer.subarray(0, this.length)
  }
}

/**
 * The onesie key is one blob: the first 16 bytes drive AES-128-CTR, the rest
 * key the HMAC-SHA256 that authenticates the ciphertext.
 */
class OnesieCipher {
  private readonly aesKey: Uint8Array
  private readonly hmacKey: Uint8Array

  constructor(key: Uint8Array) {
    this.aesKey = key.subarray(0, AES_KEY_BYTES)
    this.hmacKey = key.subarray(AES_KEY_BYTES)
  }

  decrypt(part: EncryptedInnertubeResponsePart): Uint8Array {
    return aesCtr(this.aesKey, part.iv, part.encryptedContent)
  }

  encrypt(part: EncryptedInnertubeResponsePart, plain: Uint8Array): void {
    part.encryptedContent = aesCtr(this.aesKey, part.iv, plain)
    part.hmac = hmacSha256(this.hmacKey, part.encryptedContent, part.iv)
  }
}

/** BROTLI payloads are not handled; the caller passes the frame through. */
export class UnsupportedCompression extends Error {
  constructor(name: string) {
    super(`Unsupported compression: ${name}`)
    this.name = 'UnsupportedCompression'
  }
}

const GUNZIP_CHUNK_BYTES = 4 << 10

/** Gunzip in small pushes so an inflated bomb trips the cap mid-stream. */
function gunzipBounded(data: Uint8Array, limit: number): Uint8Array {
  const chunks: Uint8Array[] = []
  let total = 0
  const stream = new Gunzip(chunk => {
    if (chunk.length === 0) return
    total += chunk.length
    if (total > limit) throw new LimitExceeded('body size')
    chunks.push(chunk)
  })

  for (let offset = 0; offset < data.length; offset += GUNZIP_CHUNK_BYTES) {
    const end = Math.min(offset + GUNZIP_CHUNK_BYTES, data.length)

    stream.push(data.subarray(offset, end), end === data.length)
  }

  const plain = new Uint8Array(total)
  let at = 0

  for (const chunk of chunks) {
    plain.set(chunk, at)
    at += chunk.length
  }

  return plain
}

/** NONE payloads still carry gzip magic; honour it rather than trusting the enum. */
function isGzipped(
  payload: Uint8Array,
  algorithm: CompressionAlgorithm
): boolean {
  if (algorithm === CompressionAlgorithm.GZIP) return true

  return (
    algorithm === CompressionAlgorithm.NONE &&
    payload.length >= 2 &&
    payload[0] === 0x1f &&
    payload[1] === 0x8b
  )
}

/**
 * Decrypt, clean and re-encrypt one onesie frame. Returns `partBytes` itself
 * when nothing changed, so the caller can skip re-framing the stream.
 */
function processOnesiePart(
  partBytes: Uint8Array,
  cipher: OnesieCipher,
  handler: (body: Uint8Array) => Uint8Array
): Uint8Array {
  const part = EncryptedInnertubeResponsePart.fromBinary(partBytes)
  const payload = cipher.decrypt(part)
  const algorithm = part.compressionAlgorithm

  if (algorithm === CompressionAlgorithm.BROTLI) {
    throw new UnsupportedCompression('BROTLI')
  }

  const gzipped = isGzipped(payload, algorithm)

  if (gzipped && payload.length > MAX_GZIP_BYTES) {
    throw new LimitExceeded('gzip payload')
  }

  const plain = gzipped ? gunzipBounded(payload, MAX_BODY_BYTES) : payload

  if (plain.length > MAX_BODY_BYTES) throw new LimitExceeded('body size')
  const rewritten = handler(plain)

  if (rewritten === plain || bytesEqual(rewritten, plain)) return partBytes
  cipher.encrypt(part, gzipped ? gzipSync(rewritten, GZIP_FAST) : rewritten)

  return EncryptedInnertubeResponsePart.toBinary(part)
}

/**
 * Walk the UMP stream, rewriting the onesie frame after an ONESIE header.
 * The writer only starts on the first real change, so an untouched stream is
 * returned as the original buffer.
 */
export function rewriteUmpStream(
  body: Uint8Array,
  key: Uint8Array,
  handler: (body: Uint8Array) => Uint8Array
): Uint8Array {
  const cipher = new OnesieCipher(key)
  const reader = new UmpReader(body)
  let writer: UmpWriter | undefined
  let inOnesie = false
  let frames = 0

  while (reader.hasNext()) {
    if (++frames > MAX_UMP_FRAMES) throw new LimitExceeded('UMP frame count')
    const partStart = reader.position()
    const part = reader.readPart()

    if (part.type === PART_HEADER) {
      inOnesie = OnesieHeader.fromBinary(part.data).type === HEADER_TYPE_ONESIE
    } else if (part.type === PART_ENCRYPTED && inOnesie) {
      const rewritten = processOnesiePart(part.data, cipher, handler)

      inOnesie = false

      if (rewritten !== part.data) {
        // Replay the frames seen so far verbatim, then the rewritten one.
        writer ??= new UmpWriter(body.length, body.subarray(0, partStart))
        writer.writePart({ type: part.type, data: rewritten })
        continue
      }
    }

    if (writer) writer.writePart(part)
  }

  return writer ? writer.getBuffer() : body
}
