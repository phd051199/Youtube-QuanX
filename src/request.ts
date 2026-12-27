import {
  EMPTY_RESPONSE,
  appKey,
  done,
  exit,
  request,
  runEntry
} from './platform/runtime'
import { loadKeys, type KeyConfigMap } from './platform/store'
import { handleRequest } from './routes/request'

runEntry(() => {
  const headers = request.headers
  let keys: KeyConfigMap | undefined

  const result = handleRequest({
    url: request.url,
    headers,
    appKey: appKey(headers),
    get bodyBytes() {
      return request.bodyBytes
    },
    // Read lazily: most routes never need the stored onesie keys.
    get keys() {
      return (keys ??= loadKeys())
    }
  })

  if (result.action === 'headers') return done({ headers: result.headers })

  if (result.action === 'empty') {
    return done(
      result.contentType
        ? { ...EMPTY_RESPONSE, headers: { 'Content-Type': result.contentType } }
        : EMPTY_RESPONSE
    )
  }

  exit()
})
