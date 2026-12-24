import {
  base64decode,
  bytesEqual,
  scanVarint,
  skipField
} from '../common/bytes'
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
  | { action: 'headers'; headers: Record<string, string> }
  | { action: 'empty'; contentType?: string }
  | { action: 'pass' }

export interface RequestInput {
  readonly url: string
  readonly headers: Record<string, string>
  readonly appKey: AppKey
  readonly bodyBytes: Uint8Array | undefined
  readonly keys: KeyConfigMap
}

function handleLogEvent(input: RequestInput): RequestResult {
  const { headers } = input
  const next: Record<string, string> = {}
  let changed = false
  let keyChecked = false
  let hasKey = false

  for (const [name, value] of Object.entries(headers)) {
    const lower = name.toLowerCase()

    if (lower === HEADER_CONTENT_ENCODING && input.bodyBytes != null) {
      changed = true
      continue
    }

    if (lower === HEADER_HOT_HASH) {
      if (!keyChecked) {
        keyChecked = true
        hasKey = Boolean(input.keys[input.appKey]?.clientKey)
      }

      if (!hasKey) {
        changed = true
        continue
      }
    }

    next[name] = value
  }

  return changed ? { action: 'headers', headers: next } : { action: 'pass' }
}

function handleInitPlayback(input: RequestInput): RequestResult {
  const keys = input.keys
  const cached = keys[input.appKey]
  const encryptKey = cached?.encryptKey
  const bodyBytes = encryptKey ? input.bodyBytes : undefined
  const encryptedClientKey =
    encryptKey && bodyBytes ? encryptedClientKeyOf(bodyBytes) : undefined

  if (
    encryptKey &&
    encryptedClientKey &&
    bytesEqual(encryptedClientKey, base64decode(encryptKey))
  ) {
    return { action: 'pass' }
  }

  if (cached) {
    delete keys[input.appKey]
    saveKeys(keys)
  }

  return { action: 'empty' }
}

function handleCacheBust({ headers }: RequestInput): RequestResult {
  const next: Record<string, string> = {}
  let changed = false

  for (const [name, value] of Object.entries(headers)) {
    const lower = name.toLowerCase()

    if (lower === HEADER_IF_NONE_MATCH || lower === HEADER_IF_MODIFIED_SINCE) {
      changed = true
      continue
    }

    next[name] = value
  }

  if (!changed) return { action: 'pass' }
  next['Cache-Control'] = 'no-cache'

  return { action: 'headers', headers: next }
}

export function handleRequest(input: RequestInput): RequestResult {
  const path = routePath(input.url)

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
      return { action: 'pass' }
  }
}

function encryptedClientKeyOf(body: Uint8Array): Uint8Array | undefined {
  let p = 0

  while (p < body.length) {
    const [tag, afterTag] = scanVarint(body, p)

    p = afterTag
    const wire = tag & 7

    if (tag >>> 3 !== 3 || wire !== 2) {
      p = skipField(body, p, wire)
      continue
    }

    const [len, start] = scanVarint(body, p)
    const end = start + len
    let i = start

    while (i < end) {
      const [inner, afterInner] = scanVarint(body, i)

      i = afterInner

      if (inner >>> 3 === 5 && (inner & 7) === 2) {
        const [size, at] = scanVarint(body, i)

        return body.subarray(at, at + size)
      }

      i = skipField(body, i, inner & 7)
    }

    return undefined
  }

  return undefined
}
