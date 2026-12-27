import { headerValue, type Headers } from '../common/headers'
import { HEADER_USER_AGENT } from '../constants'

function toBytes(
  data: ArrayBuffer | Uint8Array | null | undefined
): Uint8Array | undefined {
  if (data == null) return undefined

  return data instanceof Uint8Array ? data : new Uint8Array(data)
}

/** QuanX wants an ArrayBuffer; hand it the buffer only when nothing is shared. */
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
  get headers(): Headers {
    return $request.headers ?? {}
  },
  get bodyBytes(): Uint8Array | undefined {
    return toBytes($request.bodyBytes)
  }
}

export const response = {
  get headers(): Headers {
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
  headers?: Headers
  bodyBytes?: Uint8Array
}

export const EMPTY_RESPONSE: Done = {
  status: 200,
  headers: { 'Content-Type': 'text/plain' },
  bodyBytes: new Uint8Array()
}

/** Reply to QuanX, mapping the shape it expects onto our `Done`. */
export function done(result: Done = {}): void {
  const out: QxDone = {}

  if (result.status !== undefined) out.status = `HTTP/1.1 ${result.status}`
  if (result.headers) out.headers = result.headers
  if (result.bodyBytes) out.bodyBytes = toBuffer(result.bodyBytes)
  $done(out)
}

/** Hand the response back untouched. */
export function exit(): void {
  $done({})
}

/**
 * The only error boundary in the bundle: a throw is logged and answered with
 * `exit()` (or `onError`'s recovery), so QuanX never sees an uncaught error.
 */
export function runEntry(
  run: () => void,
  onError?: (e: unknown) => void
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

/** YouTube Music and YouTube keep separate onesie keys, split by user agent. */
export function appKey(headers: Headers): AppKey {
  const userAgent = headerValue(headers, HEADER_USER_AGENT) ?? ''

  return userAgent.includes('music') ? 'youtubeMusic' : 'youtube'
}
