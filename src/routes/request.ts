import { HEADER_CONTENT_ENCODING, HEADER_HOT_HASH } from '../constants'
import {
  base64decode,
  bytesEqual,
  scanVarint,
  skipField
} from '../common/bytes'
import type { AppKey } from '../platform/runtime'
import { saveKeys, type KeyConfigMap } from '../platform/store'
import { routePath, routeSegment } from '../common/url'

export type RequestResult =
  | { action: 'headers'; headers: Record<string, string> }
  | { action: 'empty' }
  | { action: 'pass' }

export interface RequestInput {
  url: string
  headers: Record<string, string>
  appKey: AppKey
  bodyBytes: Uint8Array | undefined
  keys: KeyConfigMap
}

function handleLogEvent({
  headers,
  appKey,
  bodyBytes,
  keys
}: RequestInput): RequestResult {
  const dropHotHash = !keys[appKey]?.clientKey
  const next: Record<string, string> = {}
  let changed = false
  for (const [name, value] of Object.entries(headers)) {
    const lower = name.toLowerCase()
    if (
      (bodyBytes != null && lower === HEADER_CONTENT_ENCODING) ||
      (dropHotHash && lower === HEADER_HOT_HASH)
    ) {
      changed = true
      continue
    }
    next[name] = value
  }
  return changed ? { action: 'headers', headers: next } : { action: 'pass' }
}

function handleInitPlayback({
  appKey,
  bodyBytes,
  keys
}: RequestInput): RequestResult {
  const cached = keys[appKey]
  const encryptKey = cached?.encryptKey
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
    delete keys[appKey]
    saveKeys(keys)
  }
  return { action: 'empty' }
}

export function handleRequest(input: RequestInput): RequestResult {
  switch (routeSegment(routePath(input.url))) {
    case 'log_event':
      return handleLogEvent(input)
    case 'initplayback':
      return handleInitPlayback(input)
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
