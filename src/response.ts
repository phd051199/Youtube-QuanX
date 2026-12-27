import { rewrittenHeaders } from './common/headers'
import {
  appKey,
  done,
  exit,
  notify,
  request,
  response,
  runEntry
} from './platform/runtime'
import { createCtx } from './platform/store'
import { dispatch } from './routes/response'

runEntry(() => {
  const ctx = createCtx(appKey(request.headers))
  const { known, body } = dispatch({
    url: request.url,
    bodyBytes: response.bodyBytes,
    ctx
  })

  // Persist ad verdicts once, before deciding how to answer.
  ctx.flush()

  if (!known) {
    notify('YouTube Enhance', 'Script needs an update', 'Update all resources')

    return exit()
  }

  if (body) {
    return done({
      headers: rewrittenHeaders(response.headers),
      bodyBytes: body
    })
  }

  exit()
})
