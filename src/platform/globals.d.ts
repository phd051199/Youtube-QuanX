declare interface QxRequest {
  url: string
  headers: Record<string, string>
  bodyBytes?: ArrayBuffer | null
}

declare interface QxResponse {
  statusCode: number
  headers: Record<string, string>
  bodyBytes?: ArrayBuffer | null
}

declare interface QxDone {
  status?: string | number
  headers?: Record<string, string>
  body?: string
  bodyBytes?: ArrayBuffer
}

declare interface QxPrefs {
  valueForKey(key: string): string | null
  setValueForKey(value: string, key: string): boolean
}

declare const $request: QxRequest
declare const $response: QxResponse
declare const $prefs: QxPrefs
declare const $notify: (title: string, subtitle: string, body: string) => void
declare const $done: (result?: QxDone) => void
