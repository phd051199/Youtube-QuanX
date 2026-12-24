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
    get keys() {
      return (keys ??= loadKeys())
    }
  })

  if (result.action === 'headers') done({ headers: result.headers })
  else if (result.action === 'empty') {
    done(
      result.contentType
        ? {
            ...EMPTY_RESPONSE,
            headers: { 'Content-Type': result.contentType }
          }
        : EMPTY_RESPONSE
    )
  } else exit()
})
