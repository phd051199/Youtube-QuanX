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

interface Budget {
  nodes: number
  bytes: number
}

interface RawField {
  no: number
  wire: number
  payload: Uint8Array | undefined
  start: number
  end: number
}

function readFields(buf: Uint8Array): RawField[] | undefined {
  const fields: RawField[] = []
  let p = 0

  while (p < buf.length) {
    const start = p
    const [tag, afterTag] = scanVarint(buf, p)

    if (afterTag > buf.length) return undefined
    p = afterTag
    const no = tag >>> 3
    const wire = tag & 7

    if (no === 0) return undefined

    if (wire === 2) {
      const [len, at] = scanVarint(buf, p)
      const end = at + len

      if (end > buf.length) return undefined
      fields.push({ no, wire, payload: buf.subarray(at, end), start, end })
      p = end
      continue
    }

    if (wire === 0) {
      const [, next] = scanVarint(buf, p)

      if (next > buf.length) return undefined
      p = next
    } else if (wire === 5) {
      p += 4
    } else if (wire === 1) {
      p += 8
    } else {
      return undefined
    }

    if (p > buf.length) return undefined
    fields.push({ no, wire, payload: undefined, start, end: p })
  }

  return fields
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

function field(fields: RawField[], no: number): Uint8Array | undefined {
  for (const f of fields) {
    if (f.no === no && f.wire === 2) return f.payload
  }

  return undefined
}

function normaliseTemplate(uri: string): string {
  if (uri.length > 240) return ''
  const name = uri
    .split('|')[0]
    .replace(/\.eml(?:-[a-z0-9-]+)?$/i, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()

  return /^[a-z][a-z0-9_./-]{0,100}$/.test(name) ? name : ''
}

function isAdTemplate(name: string): boolean {
  return AD_TEMPLATES.has(name) || AD_TEMPLATE_PATTERN.test(name)
}

function templateOf(content: Uint8Array): string | undefined {
  const contentFields = readFields(content)

  if (!contentFields) return undefined
  const inner = field(contentFields, 1)

  if (!inner) return undefined
  const innerFields = readFields(inner)

  if (!innerFields) return undefined
  const context = field(innerFields, VIDEO_CONTEXT)

  if (!context) return undefined
  const contextFields = readFields(context)

  if (!contextFields) return undefined
  const info = field(contextFields, 3)

  if (!info) return undefined
  const infoFields = readFields(info)

  if (!infoFields) return undefined
  const render = field(infoFields, RENDER_INFO)

  if (!render) return undefined
  const renderFields = readFields(render)

  if (!renderFields) return undefined
  const uri = field(renderFields, 1)

  if (!uri || uri.length > 720 || !isTextBytes(uri)) return undefined

  return normaliseTemplate(String.fromCharCode(...uri))
}

function hasAdBadge(buf: Uint8Array, budget: Budget, depth: number): boolean {
  if (depth > 12 || budget.nodes <= 0) return false
  budget.nodes--
  const fields = readFields(buf)

  if (!fields) return false

  for (const f of fields) {
    if (f.wire !== 2 || !f.payload) continue
    if (f.no === AD_BADGE_FIELD || AD_RENDERER_FIELDS.has(f.no)) return true

    if (!isTextBytes(f.payload) && hasAdBadge(f.payload, budget, depth + 1)) {
      return true
    }
  }

  return false
}

function isAdCard(content: Uint8Array): boolean {
  const name = templateOf(content)

  if (name && isAdTemplate(name)) return true
  const contentFields = readFields(content)

  if (!contentFields) return false
  const inner = field(contentFields, 1)

  if (!inner) return false
  const innerFields = readFields(inner)

  if (!innerFields) return false
  const context = field(innerFields, VIDEO_CONTEXT)

  if (!context) return false
  const contextFields = readFields(context)

  if (!contextFields) return false
  const badge = field(contextFields, 5)

  if (!badge) return false

  return hasAdBadge(badge, { nodes: 256, bytes: 0 }, 0)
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

function walk(
  buf: Uint8Array,
  budget: Budget,
  depth: number,
  card: boolean
): Uint8Array | null | undefined {
  if (depth > MAX_DEPTH) throw new Error('envelope budget')

  if (budget.nodes >= MAX_NODES || budget.bytes + buf.length > MAX_BYTES) {
    throw new Error('envelope budget')
  }

  budget.nodes++
  budget.bytes += buf.length
  const fields = readFields(buf)

  if (!fields) return undefined
  if (card && isAdCard(buf)) return null

  const parts: Uint8Array[] = []
  let changed = false

  for (const f of fields) {
    const raw = buf.subarray(f.start, f.end)

    if (f.wire !== 2 || !f.payload) {
      parts.push(raw)
      continue
    }

    if (AD_RENDERER_FIELDS.has(f.no)) {
      changed = true
      continue
    }

    if (f.no === FRAMEWORK_UPDATE || isTextBytes(f.payload)) {
      parts.push(raw)
      continue
    }

    const next = walk(
      f.payload,
      budget,
      depth + 1,
      f.no === RENDERER_CONTENT && !card
    )

    if (next === null) {
      changed = true
      continue
    }

    if (next === undefined || next === f.payload) {
      parts.push(raw)
      continue
    }

    changed = true
    parts.push(encodeVarint((f.no << 3) | f.wire), encodeVarint(next.length))
    parts.push(next)
  }

  if (!changed) return buf

  return concat(parts)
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

export function cleanFeedEnvelope(payload: Uint8Array): Uint8Array | undefined {
  try {
    const result = walk(payload, { nodes: 0, bytes: 0 }, 0, false)

    if (result === null) return new Uint8Array(0)
    if (result === undefined || result === payload) return undefined

    return result
  } catch {
    return undefined
  }
}
