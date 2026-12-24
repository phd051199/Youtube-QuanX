import { headerValue } from '../common/headers'
import { HEADER_USER_AGENT } from '../constants'

function toBytes(
  data: ArrayBuffer | Uint8Array | null | undefined
): Uint8Array | undefined {
  if (data == null) return undefined

  return data instanceof Uint8Array ? data : new Uint8Array(data)
}

function toBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = bytes.buffer as ArrayBuffer

  return bytes.byteOffset === 0 && bytes.byteLength === buffer.byteLength
    ? buffer
    : buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
}

export const request = {
  get url(): string {
    return $request.url
  },
  get headers(): Record<string, string> {
    return $request.headers ?? {}
  },
  get bodyBytes(): Uint8Array | undefined {
    return toBytes($request.bodyBytes)
  }
}

export const response = {
  get headers(): Record<string, string> {
    return $response.headers ?? {}
  },
  get bodyBytes(): Uint8Array | undefined {
    return toBytes($response.bodyBytes)
  }
}

export function notify(title: string, subtitle = '', body = ''): void {
  $notify(title, subtitle, body)
}

export interface Done {
  status?: number
  headers?: Record<string, string>
  bodyBytes?: Uint8Array
}

export const EMPTY_RESPONSE: Done = {
  status: 200,
  headers: { 'Content-Type': 'text/plain' },
  bodyBytes: new Uint8Array()
}

export function done(result: Done = {}): void {
  const out: QxDone = {}

  if (result.status !== undefined) out.status = `HTTP/1.1 ${result.status}`
  if (result.headers) out.headers = result.headers
  if (result.bodyBytes) out.bodyBytes = toBuffer(result.bodyBytes)
  $done(out)
}

export function exit(): void {
  $done({})
}

export function runEntry(
  run: () => void,
  onError?: (error: unknown) => void
): void {
  try {
    run()
  } catch (e) {
    console.log(String(e))
    if (!onError) return exit()

    try {
      onError(e)
    } catch (e2) {
      console.log(String(e2))
      exit()
    }
  }
}

export type AppKey = 'youtube' | 'youtubeMusic'

export function appKey(headers: Record<string, string>): AppKey {
  const userAgent = headerValue(headers, HEADER_USER_AGENT) ?? ''

  return userAgent.includes('music') ? 'youtubeMusic' : 'youtube'
}
