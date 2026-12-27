import { encodeVarint, scanVarint } from '../../common/bytes'
import { AD_TEMPLATE_NAMES } from './markers'

export const FEED_ENVELOPE_FIELD = 474376530

const RENDERER_CONTENT = 172660663
const VIDEO_CONTEXT = 168777401
const RENDER_INFO = 172035250
const AD_BADGE_FIELD = 138592202
const FRAMEWORK_UPDATE = 777

const AD_RENDERER_FIELDS = new Set([
  49665642, 55514441, 73920376, 82182324, 84813246, 93065129, 106947817,
  136104733, 137341759, 137341794, 150805198, 150805689, 157152263, 157152273,
  157152280, 157152285, 157152291, 157152292, 171071888, 175333548, 175608736,
  191960355, 194442374, 194442375, 196922251, 424701016
])

const AD_TEMPLATES = new Set<string>(AD_TEMPLATE_NAMES)

const AD_TEMPLATE_PATTERN =
  /(?:^|[_./-])(?:ad|ads|advertisement|advertising|promoted|sponsored)(?:$|[_./-])/

const MAX_NODES = 8192
const MAX_DEPTH = 24
const MAX_BYTES = 24 << 20

/** Thrown by the recursive walk to unwind once a cap is hit. */
const OVER = 'envelope budget'

interface Budget {
  nodes: number
  bytes: number
}

/**
 * Wire-level view of one field on its original buffer. Callers reuse a single
 * `Head` while scanning instead of allocating an object per field, which was
 * the bulk of `readFields`' cost (it ran for every node and every descend
 * step, so the same bytes were parsed several times per envelope).
 */
interface Head {
  no: number
  wire: number
  /** Offset of the field's first byte (its tag). */
  start: number
  /** Offset of the payload for wire type 2, otherwise equal to `end`. */
  at: number
  /** Offset just past the field. */
  end: number
}

function newHead(): Head {
  return { no: 0, wire: 0, start: 0, at: 0, end: 0 }
}

/**
 * Decode the field at `pos` into `out`. Returns false when the bytes do not
 * form a complete field, which every caller treats as "bail out".
 */
function readField(buf: Uint8Array, pos: number, out: Head): boolean {
  const start = pos
  const [tag, afterTag] = scanVarint(buf, pos)

  if (afterTag > buf.length) return false
  const no = tag >>> 3

  if (no === 0) return false
  const wire = tag & 7

  out.no = no
  out.wire = wire
  out.start = start

  if (wire === 0) {
    const [, next] = scanVarint(buf, afterTag)

    if (next > buf.length) return false
    out.at = next
    out.end = next

    return true
  }

  if (wire === 2) {
    const [len, at] = scanVarint(buf, afterTag)
    const end = at + len

    if (end > buf.length) return false
    out.at = at
    out.end = end

    return true
  }

  // Fixed-width fields carry nothing we inspect; advance past them.
  const next = wire === 5 ? afterTag + 4 : wire === 1 ? afterTag + 8 : -1

  if (next < 0 || next > buf.length) return false
  out.at = next
  out.end = next

  return true
}

function isTextBytes(buf: Uint8Array): boolean {
  let i = 0

  while (i < buf.length) {
    const b = buf[i]

    if (b < 0x80) {
      if (b <= 0x08 || b === 0x0b || b === 0x0c || (b >= 0x0e && b <= 0x1f)) {
        return false
      }

      i++
      continue
    }

    let need: number
    let min: number
    let code: number

    if (b >= 0xc2 && b < 0xe0) {
      need = 1
      min = 0x80
      code = b & 0x1f
    } else if (b >= 0xe0 && b < 0xf0) {
      need = 2
      min = 0x800
      code = b & 0x0f
    } else if (b >= 0xf0 && b <= 0xf4) {
      need = 3
      min = 0x10000
      code = b & 0x07
    } else {
      return false
    }

    if (i + need >= buf.length) return false

    for (let k = 1; k <= need; k++) {
      const c = buf[i + k]

      if ((c & 0xc0) !== 0x80) return false
      code = (code << 6) | (c & 0x3f)
    }

    if (code < min || code > 0x10ffff) return false
    if (code >= 0xd800 && code <= 0xdfff) return false
    i += need + 1
  }

  return true
}

/**
 * Drop the `.eml` (or `.eml-<tag>`) suffix, split camelCase words and
 * lowercase — the same result the previous three regex passes produced, with
 * one string per step instead of six.
 */
function normaliseTemplate(uri: string): string {
  if (uri.length > 240) return ''
  let name = uri
  const bar = name.indexOf('|')

  if (bar !== -1) name = name.slice(0, bar)

  const low = name.toLowerCase()
  let cut = -1

  if (low.endsWith('.eml')) {
    cut = name.length - 4
  } else {
    const at = low.lastIndexOf('.eml-')

    if (at !== -1 && at + 5 < name.length) {
      let ok = true

      for (let i = at + 5; i < name.length; i++) {
        const c = low.charCodeAt(i)

        if (!(
          (c >= 0x30 && c <= 0x39) ||
          (c >= 0x61 && c <= 0x7a) ||
          c === 0x2d
        )) {
          ok = false
          break
        }
      }

      if (ok) cut = at
    }
  }

  if (cut !== -1) name = name.slice(0, cut)

  let out = ''
  let prev = -1

  for (let i = 0; i < name.length; i++) {
    const c = name.charCodeAt(i)

    if (
      c >= 0x41 &&
      c <= 0x5a &&
      ((prev >= 0x61 && prev <= 0x7a) || (prev >= 0x30 && prev <= 0x39))
    ) {
      out += '_'
    }

    out += name[i]
    prev = c
  }

  out = out.toLowerCase()
  if (out.length === 0 || out.length > 101) return ''

  const first = out.charCodeAt(0)

  if (first < 0x61 || first > 0x7a) return ''

  for (let i = 0; i < out.length; i++) {
    const c = out.charCodeAt(i)
    const ok =
      (c >= 0x61 && c <= 0x7a) ||
      (c >= 0x30 && c <= 0x39) ||
      c === 0x5f ||
      c === 0x2e ||
      c === 0x2f ||
      c === 0x2d

    if (!ok) return ''
  }

  return out
}

function isAdTemplate(name: string): boolean {
  return AD_TEMPLATES.has(name) || AD_TEMPLATE_PATTERN.test(name)
}

/**
 * Follow a chain of length-delimited fields; undefined if any link is gone.
 * Scans one level at a time and stops at the first match instead of decoding
 * every field of every level into an array.
 */
function descend(
  buf: Uint8Array,
  path: readonly number[]
): Uint8Array | undefined {
  let current = buf
  const head = newHead()

  for (const no of path) {
    let p = 0
    let next: Uint8Array | undefined

    while (p < current.length) {
      if (!readField(current, p, head)) return undefined

      if (head.no === no && head.wire === 2) {
        next = current.subarray(head.at, head.end)
        break
      }

      p = head.end
    }

    if (!next) return undefined
    current = next
  }

  return current
}

/** Content → videoInfo → videoContext → 3 → renderInfo → 1, the eml URI. */
const TEMPLATE_PATH = [1, VIDEO_CONTEXT, 3, RENDER_INFO, 1] as const

/** Content → videoInfo → videoContext → 5, the badge subtree. */
const BADGE_PATH = [1, VIDEO_CONTEXT, 5] as const

function templateOf(content: Uint8Array): string | undefined {
  const uri = descend(content, TEMPLATE_PATH)

  if (!uri || uri.length > 720 || !isTextBytes(uri)) return undefined

  return normaliseTemplate(String.fromCharCode(...uri))
}

function hasAdBadge(buf: Uint8Array, budget: Budget, depth: number): boolean {
  if (depth > 12 || budget.nodes <= 0) return false
  budget.nodes--
  const head = newHead()
  let p = 0

  while (p < buf.length) {
    if (!readField(buf, p, head)) return false
    p = head.end

    if (head.wire !== 2) continue

    if (head.no === AD_BADGE_FIELD || AD_RENDERER_FIELDS.has(head.no)) {
      return true
    }

    const payload = buf.subarray(head.at, head.end)

    if (!isTextBytes(payload) && hasAdBadge(payload, budget, depth + 1)) {
      return true
    }
  }

  return false
}

function isAdCard(content: Uint8Array): boolean {
  const name = templateOf(content)

  if (name && isAdTemplate(name)) return true
  const badge = descend(content, BADGE_PATH)

  return badge ? hasAdBadge(badge, { nodes: 256, bytes: 0 }, 0) : false
}

function concat(parts: Uint8Array[]): Uint8Array {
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

type WalkResult =
  /** Could not parse this node: keep its bytes as they arrived. */
  | undefined
  /** Drop this node entirely. */
  | null
  /** Possibly-rewritten bytes; `buf` itself when nothing matched. */
  | Uint8Array

function walk(
  buf: Uint8Array,
  budget: Budget,
  depth: number,
  card: boolean
): WalkResult {
  if (depth > MAX_DEPTH || budget.nodes >= MAX_NODES) throw new Error(OVER)
  if (budget.bytes + buf.length > MAX_BYTES) throw new Error(OVER)

  budget.nodes++
  budget.bytes += buf.length

  if (card && isAdCard(buf)) return null

  const head = newHead()
  let parts: Uint8Array[] | undefined
  // Bytes before this offset still have to be copied into `parts` once the
  // first change is seen. While `parts` is undefined nothing has been copied.
  let copied = 0
  let p = 0

  while (p < buf.length) {
    if (!readField(buf, p, head)) return undefined
    const fStart = head.start
    const fEnd = head.end
    const fNo = head.no
    const fWire = head.wire
    const fAt = head.at

    p = fEnd

    // Only length-delimited children can hold a renderer or a card.
    if (fWire !== 2) {
      if (parts) parts.push(buf.subarray(fStart, fEnd))
      continue
    }

    if (AD_RENDERER_FIELDS.has(fNo)) {
      if (!parts) {
        parts = []
        parts.push(buf.subarray(copied, fStart))
        copied = fEnd
      }

      continue
    }

    const payload = buf.subarray(fAt, fEnd)

    if (fNo === FRAMEWORK_UPDATE || isTextBytes(payload)) {
      if (parts) parts.push(buf.subarray(fStart, fEnd))
      continue
    }

    const next = walk(
      payload,
      budget,
      depth + 1,
      fNo === RENDERER_CONTENT && !card
    )

    if (next === null) {
      if (!parts) {
        parts = []
        parts.push(buf.subarray(copied, fStart))
        copied = fEnd
      }

      continue
    }

    if (next === undefined || next === payload) {
      if (parts) parts.push(buf.subarray(fStart, fEnd))
      continue
    }

    if (!parts) {
      parts = []
      parts.push(buf.subarray(copied, fStart))
      copied = fEnd
    }

    parts.push(encodeVarint((fNo << 3) | fWire), encodeVarint(next.length))
    parts.push(next)
  }

  return parts ? concat(parts) : buf
}

export function cleanEnvelopeField(data: Uint8Array): Uint8Array | undefined {
  const [len, start] = scanVarint(data, 0)

  if (start + len > data.length) return undefined
  const cleaned = cleanFeedEnvelope(data.subarray(start, start + len))

  if (cleaned === undefined) return undefined
  const head = encodeVarint(cleaned.length)
  const out = new Uint8Array(head.length + cleaned.length)

  out.set(head, 0)
  out.set(cleaned, head.length)

  return out
}

function cleanFeedEnvelope(payload: Uint8Array): Uint8Array | undefined {
  try {
    const result = walk(payload, { nodes: 0, bytes: 0 }, 0, false)

    if (result === null) return new Uint8Array(0)
    if (result === undefined || result === payload) return undefined

    return result
  } catch {
    return undefined
  }
}
