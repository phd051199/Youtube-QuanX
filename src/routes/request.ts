import {
  base64decode,
  bytesEqual,
  scanVarint,
  skipField
} from '../common/bytes'
import type { Headers } from '../common/headers'
import { routePath, routeSegment } from '../common/url'
import {
  HEADER_CONTENT_ENCODING,
  HEADER_HOT_HASH,
  HEADER_IF_MODIFIED_SINCE,
  HEADER_IF_NONE_MATCH
} from '../constants'
import type { AppKey } from '../platform/runtime'
import { saveKeys, type KeyConfigMap } from '../platform/store'

export type RequestResult =
  | { action: 'headers'; headers: Headers }
  | { action: 'empty'; contentType?: string }
  | { action: 'pass' }

export interface RequestInput {
  readonly url: string
  readonly headers: Headers
  readonly appKey: AppKey
  readonly bodyBytes: Uint8Array | undefined
  readonly keys: KeyConfigMap
}

const PASS: RequestResult = { action: 'pass' }

/**
 * Copy `headers` minus the names `drop` matches, remembering whether anything
 * went away. Returns undefined when nothing matched.
 */
function withoutHeaders(
  headers: Headers,
  drop: (lower: string) => boolean
): Headers | undefined {
  const kept: Headers = {}
  let dropped = false

  for (const [name, value] of Object.entries(headers)) {
    if (drop(name.toLowerCase())) {
      dropped = true
      continue
    }

    kept[name] = value
  }

  return dropped ? kept : undefined
}

function handleLogEvent(input: RequestInput): RequestResult {
  let hasKey = false
  const next = withoutHeaders(input.headers, lower => {
    // A gzipped body the hook exposes would no longer match once rewritten.
    if (lower === HEADER_CONTENT_ENCODING) return input.bodyBytes != null
    if (lower !== HEADER_HOT_HASH) return false

    // The hot hash is only valid alongside a cached onesie key.
    hasKey ||= Boolean(input.keys[input.appKey]?.clientKey)

    return !hasKey
  })

  return next ? { action: 'headers', headers: next } : PASS
}

/** Drop conditional-cache headers so YouTube sends the body again. */
function handleCacheBust(input: RequestInput): RequestResult {
  const next = withoutHeaders(
    input.headers,
    lower =>
      lower === HEADER_IF_NONE_MATCH || lower === HEADER_IF_MODIFIED_SINCE
  )

  if (!next) return PASS
  next['Cache-Control'] = 'no-cache'

  return { action: 'headers', headers: next }
}

/**
 * The onesie handshake: initplayback carries the client key encrypted with the
 * cached encrypt key. A mismatch means the cached pair is stale, so drop it
 * and answer locally rather than letting playback run with a dead key.
 */
function handleInitPlayback(input: RequestInput): RequestResult {
  const keys = input.keys
  const cached = keys[input.appKey]
  const encryptKey = cached?.encryptKey
  const body = encryptKey ? input.bodyBytes : undefined
  const encrypted = body ? encryptedClientKeyOf(body) : undefined

  if (
    encryptKey &&
    encrypted &&
    bytesEqual(encrypted, base64decode(encryptKey))
  ) {
    return PASS
  }

  if (cached) {
    delete keys[input.appKey]
    saveKeys(keys)
  }

  return { action: 'empty' }
}

export function handleRequest(input: RequestInput): RequestResult {
  const path = routePath(input.url)

  // Answered locally: an empty ad_break is a player response with no ads.
  if (path.endsWith('/player/ad_break')) {
    return { action: 'empty', contentType: 'application/x-protobuf' }
  }

  switch (routeSegment(path)) {
    case 'log_event':
      return handleLogEvent(input)
    case 'initplayback':
      return handleInitPlayback(input)
    case 'browse':
    case 'guide':
      return handleCacheBust(input)
    default:
      return PASS
  }
}

/**
 * Skip the field whose tag has already been read (`tag`) and whose value
 * starts at `valuePos`. Returns the next field's offset, or undefined when the
 * wire type is unknown or the field does not fit.
 *
 * Callers must bail out on undefined: `scanVarint` and `skipField` return
 * positions outside the buffer for hostile input, and a loop that trusted them
 * can spin forever (a length varint can decode to a huge or negative span).
 */
function skipFieldSafely(
  buf: Uint8Array,
  valuePos: number,
  tag: number
): number | undefined {
  const next = skipField(buf, valuePos, tag & 7)

  return next > valuePos && next <= buf.length ? next : undefined
}

/** Read a length-delimited payload at `pos`, or undefined when it does not fit. */
function lengthDelimited(
  buf: Uint8Array,
  pos: number
): [payload: Uint8Array, next: number] | undefined {
  const [len, start] = scanVarint(buf, pos)
  const end = start + len

  if (end > buf.length || end < start) return undefined

  return [buf.subarray(start, end), end]
}

/**
 * The handshake carries `encryptedClientKey` as field 5 inside the message in
 * field 3 (both length-delimited). Returns the raw bytes, or undefined when the
 * body is not shaped that way.
 */
function encryptedClientKeyOf(body: Uint8Array): Uint8Array | undefined {
  let p = 0

  while (p < body.length) {
    const [tag, afterTag] = scanVarint(body, p)
    const wire = tag & 7

    p = afterTag

    if (tag >>> 3 !== 3 || wire !== 2) {
      const next = skipFieldSafely(body, p, tag)

      if (next === undefined) return undefined
      p = next
      continue
    }

    const [len, start] = scanVarint(body, p)
    const end = start + len

    if (end > body.length || end < start) return undefined

    let i = start

    // The nested fields are scanned in the outer buffer, so the end offset is
    // absolute and the loop must stop at `end` even when `end` is bogus.
    while (i < end) {
      const [inner, afterInner] = scanVarint(body, i)
      const innerNo = inner >>> 3
      const innerWire = inner & 7

      i = afterInner

      if (innerNo === 5 && innerWire === 2) {
        const key = lengthDelimited(body, i)

        return key?.[0]
      }

      const next = skipFieldSafely(body, i, inner)

      if (next === undefined) return undefined
      i = next
    }

    return undefined
  }

  return undefined
}
