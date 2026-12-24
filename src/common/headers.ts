const STALE_HEADERS = new Set([
  'content-length',
  'content-encoding',
  'etag',
  'last-modified',
  'content-md5',
  'digest',
  'cache-control'
])

export function rewrittenHeaders(
  headers: Record<string, string> | undefined
): Record<string, string> {
  const out: Record<string, string> = {}

  for (const [name, value] of Object.entries(headers ?? {})) {
    if (!STALE_HEADERS.has(name.toLowerCase())) out[name] = value
  }

  out['Cache-Control'] = 'no-store'

  return out
}

export function headerValue(
  headers: Record<string, string>,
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
