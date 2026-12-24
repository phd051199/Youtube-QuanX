const SBOX = new Uint8Array([
  0x63, 0x7c, 0x77, 0x7b, 0xf2, 0x6b, 0x6f, 0xc5, 0x30, 0x01, 0x67, 0x2b, 0xfe,
  0xd7, 0xab, 0x76, 0xca, 0x82, 0xc9, 0x7d, 0xfa, 0x59, 0x47, 0xf0, 0xad, 0xd4,
  0xa2, 0xaf, 0x9c, 0xa4, 0x72, 0xc0, 0xb7, 0xfd, 0x93, 0x26, 0x36, 0x3f, 0xf7,
  0xcc, 0x34, 0xa5, 0xe5, 0xf1, 0x71, 0xd8, 0x31, 0x15, 0x04, 0xc7, 0x23, 0xc3,
  0x18, 0x96, 0x05, 0x9a, 0x07, 0x12, 0x80, 0xe2, 0xeb, 0x27, 0xb2, 0x75, 0x09,
  0x83, 0x2c, 0x1a, 0x1b, 0x6e, 0x5a, 0xa0, 0x52, 0x3b, 0xd6, 0xb3, 0x29, 0xe3,
  0x2f, 0x84, 0x53, 0xd1, 0x00, 0xed, 0x20, 0xfc, 0xb1, 0x5b, 0x6a, 0xcb, 0xbe,
  0x39, 0x4a, 0x4c, 0x58, 0xcf, 0xd0, 0xef, 0xaa, 0xfb, 0x43, 0x4d, 0x33, 0x85,
  0x45, 0xf9, 0x02, 0x7f, 0x50, 0x3c, 0x9f, 0xa8, 0x51, 0xa3, 0x40, 0x8f, 0x92,
  0x9d, 0x38, 0xf5, 0xbc, 0xb6, 0xda, 0x21, 0x10, 0xff, 0xf3, 0xd2, 0xcd, 0x0c,
  0x13, 0xec, 0x5f, 0x97, 0x44, 0x17, 0xc4, 0xa7, 0x7e, 0x3d, 0x64, 0x5d, 0x19,
  0x73, 0x60, 0x81, 0x4f, 0xdc, 0x22, 0x2a, 0x90, 0x88, 0x46, 0xee, 0xb8, 0x14,
  0xde, 0x5e, 0x0b, 0xdb, 0xe0, 0x32, 0x3a, 0x0a, 0x49, 0x06, 0x24, 0x5c, 0xc2,
  0xd3, 0xac, 0x62, 0x91, 0x95, 0xe4, 0x79, 0xe7, 0xc8, 0x37, 0x6d, 0x8d, 0xd5,
  0x4e, 0xa9, 0x6c, 0x56, 0xf4, 0xea, 0x65, 0x7a, 0xae, 0x08, 0xba, 0x78, 0x25,
  0x2e, 0x1c, 0xa6, 0xb4, 0xc6, 0xe8, 0xdd, 0x74, 0x1f, 0x4b, 0xbd, 0x8b, 0x8a,
  0x70, 0x3e, 0xb5, 0x66, 0x48, 0x03, 0xf6, 0x0e, 0x61, 0x35, 0x57, 0xb9, 0x86,
  0xc1, 0x1d, 0x9e, 0xe1, 0xf8, 0x98, 0x11, 0x69, 0xd9, 0x8e, 0x94, 0x9b, 0x1e,
  0x87, 0xe9, 0xce, 0x55, 0x28, 0xdf, 0x8c, 0xa1, 0x89, 0x0d, 0xbf, 0xe6, 0x42,
  0x68, 0x41, 0x99, 0x2d, 0x0f, 0xb0, 0x54, 0xbb, 0x16
])

const xtime = (a: number) => ((a << 1) ^ (a & 0x80 ? 0x1b : 0)) & 0xff

const T0 = new Uint32Array(256)
const T1 = new Uint32Array(256)
const T2 = new Uint32Array(256)
const T3 = new Uint32Array(256)

for (let i = 0; i < 256; i++) {
  const s = SBOX[i]
  const s2 = xtime(s)
  const s3 = s2 ^ s

  T0[i] = ((s2 << 24) | (s << 16) | (s << 8) | s3) >>> 0
  T1[i] = ((s3 << 24) | (s2 << 16) | (s << 8) | s) >>> 0
  T2[i] = ((s << 24) | (s3 << 16) | (s2 << 8) | s) >>> 0
  T3[i] = ((s << 24) | (s << 16) | (s3 << 8) | s2) >>> 0
}

function expandKey(key: Uint8Array): Uint8Array {
  const rk = new Uint8Array(176)

  rk.set(key)
  let rcon = 1

  for (let i = 16; i < 176; i += 4) {
    let t0 = rk[i - 4]
    let t1 = rk[i - 3]
    let t2 = rk[i - 2]
    let t3 = rk[i - 1]

    if (i % 16 === 0) {
      const first = t0

      t0 = SBOX[t1] ^ rcon
      t1 = SBOX[t2]
      t2 = SBOX[t3]
      t3 = SBOX[first]
      rcon = xtime(rcon)
    }

    rk[i] = rk[i - 16] ^ t0
    rk[i + 1] = rk[i - 15] ^ t1
    rk[i + 2] = rk[i - 14] ^ t2
    rk[i + 3] = rk[i - 13] ^ t3
  }

  return rk
}

const ROUND_KEYS = new WeakMap<Uint8Array, Uint32Array>()

function roundKeysOf(key: Uint8Array): Uint32Array {
  let words = ROUND_KEYS.get(key)

  if (words) return words
  const rk = expandKey(key)

  words = new Uint32Array(44)

  for (let i = 0; i < 44; i++) {
    words[i] =
      ((rk[i * 4] << 24) |
        (rk[i * 4 + 1] << 16) |
        (rk[i * 4 + 2] << 8) |
        rk[i * 4 + 3]) >>>
      0
  }

  ROUND_KEYS.set(key, words)

  return words
}

export function aesCtr(
  key: Uint8Array,
  iv: Uint8Array,
  data: Uint8Array
): Uint8Array {
  const rk = roundKeysOf(key)
  const out = new Uint8Array(data.length)
  let c0 = ((iv[0] << 24) | (iv[1] << 16) | (iv[2] << 8) | iv[3]) >>> 0
  let c1 = ((iv[4] << 24) | (iv[5] << 16) | (iv[6] << 8) | iv[7]) >>> 0
  let c2 = ((iv[8] << 24) | (iv[9] << 16) | (iv[10] << 8) | iv[11]) >>> 0
  let c3 = ((iv[12] << 24) | (iv[13] << 16) | (iv[14] << 8) | iv[15]) >>> 0
  const ks = new Uint8Array(16)

  for (let off = 0; off < data.length; off += 16) {
    let s0 = (c0 ^ rk[0]) >>> 0
    let s1 = (c1 ^ rk[1]) >>> 0
    let s2 = (c2 ^ rk[2]) >>> 0
    let s3 = (c3 ^ rk[3]) >>> 0

    for (let r = 1; r < 10; r++) {
      const k = r * 4
      const t0 =
        (T0[s0 >>> 24] ^
          T1[(s1 >>> 16) & 255] ^
          T2[(s2 >>> 8) & 255] ^
          T3[s3 & 255] ^
          rk[k]) >>>
        0
      const t1 =
        (T0[s1 >>> 24] ^
          T1[(s2 >>> 16) & 255] ^
          T2[(s3 >>> 8) & 255] ^
          T3[s0 & 255] ^
          rk[k + 1]) >>>
        0
      const t2 =
        (T0[s2 >>> 24] ^
          T1[(s3 >>> 16) & 255] ^
          T2[(s0 >>> 8) & 255] ^
          T3[s1 & 255] ^
          rk[k + 2]) >>>
        0
      const t3 =
        (T0[s3 >>> 24] ^
          T1[(s0 >>> 16) & 255] ^
          T2[(s1 >>> 8) & 255] ^
          T3[s2 & 255] ^
          rk[k + 3]) >>>
        0

      s0 = t0
      s1 = t1
      s2 = t2
      s3 = t3
    }

    const k = 40
    const f0 =
      ((SBOX[s0 >>> 24] << 24) |
        (SBOX[(s1 >>> 16) & 255] << 16) |
        (SBOX[(s2 >>> 8) & 255] << 8) |
        SBOX[s3 & 255]) >>>
      0
    const f1 =
      ((SBOX[s1 >>> 24] << 24) |
        (SBOX[(s2 >>> 16) & 255] << 16) |
        (SBOX[(s3 >>> 8) & 255] << 8) |
        SBOX[s0 & 255]) >>>
      0
    const f2 =
      ((SBOX[s2 >>> 24] << 24) |
        (SBOX[(s3 >>> 16) & 255] << 16) |
        (SBOX[(s0 >>> 8) & 255] << 8) |
        SBOX[s1 & 255]) >>>
      0
    const f3 =
      ((SBOX[s3 >>> 24] << 24) |
        (SBOX[(s0 >>> 16) & 255] << 16) |
        (SBOX[(s1 >>> 8) & 255] << 8) |
        SBOX[s2 & 255]) >>>
      0
    const o0 = (f0 ^ rk[k]) >>> 0
    const o1 = (f1 ^ rk[k + 1]) >>> 0
    const o2 = (f2 ^ rk[k + 2]) >>> 0
    const o3 = (f3 ^ rk[k + 3]) >>> 0

    ks[0] = (o0 >>> 24) & 255
    ks[1] = (o0 >>> 16) & 255
    ks[2] = (o0 >>> 8) & 255
    ks[3] = o0 & 255
    ks[4] = (o1 >>> 24) & 255
    ks[5] = (o1 >>> 16) & 255
    ks[6] = (o1 >>> 8) & 255
    ks[7] = o1 & 255
    ks[8] = (o2 >>> 24) & 255
    ks[9] = (o2 >>> 16) & 255
    ks[10] = (o2 >>> 8) & 255
    ks[11] = o2 & 255
    ks[12] = (o3 >>> 24) & 255
    ks[13] = (o3 >>> 16) & 255
    ks[14] = (o3 >>> 8) & 255
    ks[15] = o3 & 255

    const n = Math.min(16, data.length - off)

    for (let i = 0; i < n; i++) out[off + i] = data[off + i] ^ ks[i]

    c3 = (c3 + 1) >>> 0

    if (c3 === 0) {
      c2 = (c2 + 1) >>> 0

      if (c2 === 0) {
        c1 = (c1 + 1) >>> 0
        if (c1 === 0) c0 = (c0 + 1) >>> 0
      }
    }
  }

  return out
}

const K256 = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
  0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
])

class Sha256 {
  private readonly h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c,
    0x1f83d9ab, 0x5be0cd19
  ])
  private readonly buf = new Uint8Array(64)
  private readonly w = new Uint32Array(64)
  private bufLen = 0
  private total = 0

  update(data: Uint8Array): this {
    const len = data.length

    this.total += len
    let off = 0

    if (this.bufLen > 0) {
      const take = Math.min(64 - this.bufLen, len)

      this.buf.set(data.subarray(0, take), this.bufLen)
      this.bufLen += take
      off = take

      if (this.bufLen === 64) {
        this.block(this.buf, 0)
        this.bufLen = 0
      }
    }

    while (off + 64 <= len) {
      this.block(data, off)
      off += 64
    }

    if (off < len) {
      this.buf.set(data.subarray(off), 0)
      this.bufLen = len - off
    }

    return this
  }

  digest(): Uint8Array {
    const bytes = this.total

    this.buf[this.bufLen++] = 0x80

    if (this.bufLen > 56) {
      this.buf.fill(0, this.bufLen)
      this.block(this.buf, 0)
      this.bufLen = 0
    }

    this.buf.fill(0, this.bufLen)
    const hi = Math.floor(bytes / 0x20000000)
    const lo = (bytes << 3) >>> 0

    this.buf[56] = (hi >>> 24) & 0xff
    this.buf[57] = (hi >>> 16) & 0xff
    this.buf[58] = (hi >>> 8) & 0xff
    this.buf[59] = hi & 0xff
    this.buf[60] = (lo >>> 24) & 0xff
    this.buf[61] = (lo >>> 16) & 0xff
    this.buf[62] = (lo >>> 8) & 0xff
    this.buf[63] = lo & 0xff
    this.block(this.buf, 0)

    const out = new Uint8Array(32)

    for (let i = 0; i < 8; i++) {
      out[i * 4] = (this.h[i] >>> 24) & 0xff
      out[i * 4 + 1] = (this.h[i] >>> 16) & 0xff
      out[i * 4 + 2] = (this.h[i] >>> 8) & 0xff
      out[i * 4 + 3] = this.h[i] & 0xff
    }

    return out
  }

  private block(data: Uint8Array, off: number): void {
    const w = this.w

    for (let i = 0; i < 16; i++) {
      const j = off + i * 4

      w[i] =
        (data[j] << 24) | (data[j + 1] << 16) | (data[j + 2] << 8) | data[j + 3]
    }

    for (let i = 16; i < 64; i++) {
      const a = w[i - 15]
      const b = w[i - 2]
      const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3)
      const s1 =
        ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10)

      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0
    }

    const h = this.h
    let a = h[0]
    let b = h[1]
    let c = h[2]
    let d = h[3]
    let e = h[4]
    let f = h[5]
    let g = h[6]
    let hh = h[7]

    for (let i = 0; i < 64; i++) {
      const S1 =
        ((e >>> 6) | (e << 26)) ^
        ((e >>> 11) | (e << 21)) ^
        ((e >>> 25) | (e << 7))
      const ch = (e & f) ^ (~e & g)
      const t1 = (hh + S1 + ch + K256[i] + w[i]) | 0
      const S0 =
        ((a >>> 2) | (a << 30)) ^
        ((a >>> 13) | (a << 19)) ^
        ((a >>> 22) | (a << 10))
      const maj = (a & b) ^ (a & c) ^ (b & c)
      const t2 = (S0 + maj) | 0

      hh = g
      g = f
      f = e
      e = (d + t1) | 0
      d = c
      c = b
      b = a
      a = (t1 + t2) | 0
    }

    h[0] = (h[0] + a) | 0
    h[1] = (h[1] + b) | 0
    h[2] = (h[2] + c) | 0
    h[3] = (h[3] + d) | 0
    h[4] = (h[4] + e) | 0
    h[5] = (h[5] + f) | 0
    h[6] = (h[6] + g) | 0
    h[7] = (h[7] + hh) | 0
  }
}

function sha256(data: Uint8Array): Uint8Array {
  return new Sha256().update(data).digest()
}

export function hmacSha256(
  key: Uint8Array,
  ...chunks: Uint8Array[]
): Uint8Array {
  const k = key.length > 64 ? sha256(key) : key
  const pad = new Uint8Array(64)

  pad.set(k)
  const inner = new Sha256()
  const block = new Uint8Array(64)

  for (let i = 0; i < 64; i++) block[i] = pad[i] ^ 0x36
  inner.update(block)
  for (const chunk of chunks) inner.update(chunk)
  const innerHash = inner.digest()

  for (let i = 0; i < 64; i++) block[i] = pad[i] ^ 0x5c

  return new Sha256().update(block).update(innerHash).digest()
}
