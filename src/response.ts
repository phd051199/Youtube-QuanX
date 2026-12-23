import {
  appKey,
  done,
  exit,
  notify,
  request,
  response,
  runEntry
} from './platform/runtime'
import { createCtx, saveAdCache } from './platform/store'
import { dispatch } from './routes/response'

runEntry(() => {
  const ctx = createCtx(appKey(request.headers))
  const { known, body } = dispatch({
    url: request.url,
    bodyBytes: response.bodyBytes,
    ctx
  })
  saveAdCache(ctx.ads)
  if (!known) {
    notify('YouTube Enhance', 'Script needs an update', 'Update all resources')
    exit()
  } else if (body) {
    done({ bodyBytes: body })
  } else {
    exit()
  }
})
