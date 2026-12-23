import {
  EMPTY_RESPONSE,
  appKey,
  done,
  exit,
  request,
  runEntry
} from './platform/runtime'
import { loadKeys } from './platform/store'
import { handleRequest } from './routes/request'

runEntry(() => {
  const keys = loadKeys()
  const result = handleRequest({
    url: request.url,
    headers: request.headers,
    appKey: appKey(request.headers),
    bodyBytes: request.bodyBytes,
    keys
  })
  if (result.action === 'headers') done({ headers: result.headers })
  else if (result.action === 'empty') done(EMPTY_RESPONSE)
  else exit()
})
