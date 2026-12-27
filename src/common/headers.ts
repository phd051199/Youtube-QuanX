/** Headers that stop describing the body once a script rewrites it. */
const STALE_HEADERS = new Set([
  'content-length',
  'content-encoding',
  'etag',
  'last-modified',
  'content-md5',
  'digest',
  'cache-control'
])

export type Headers = Record<string, string>

/** Copy `headers`, minus the stale ones, and forbid caching the rewrite. */
export function rewrittenHeaders(headers: Headers | undefined): Headers {
  const out: Headers = {}

  for (const [name, value] of Object.entries(headers ?? {})) {
    if (!STALE_HEADERS.has(name.toLowerCase())) out[name] = value
  }

  out['Cache-Control'] = 'no-store'

  return out
}

/** Case-insensitive lookup that prefers an exact match when there is one. */
export function headerValue(
  headers: Headers,
  name: string
): string | undefined {
  const direct = headers[name]

  if (direct !== undefined) return direct
  const lower = name.toLowerCase()

  for (const key in headers) {
    if (key.toLowerCase() === lower) return headers[key]
  }

  return undefined
}
