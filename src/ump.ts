import { base64decode } from './common/bytes'
import { rewrittenHeaders } from './common/headers'
import { isLimitExceeded } from './common/limits'
import { AES_KEY_BYTES } from './constants'
import { rewriteUmpStream, UnsupportedCompression } from './features/ump'
import {
  EMPTY_RESPONSE,
  appKey,
  done,
  request,
  response,
  runEntry
} from './platform/runtime'
import { createCtx, saveKeys } from './platform/store'
import { OnesieInnertubeResponse } from './protobuf/ump/encrypted'
import { treatWatch } from './routes/transforms'

const ctx = createCtx(appKey(request.headers))

function run(): void {
  const stored = ctx.keys[ctx.appKey]?.clientKey
  const body = response.bodyBytes

  if (!stored || !body) {
    done(EMPTY_RESPONSE)

    return
  }

  const key = base64decode(stored)

  if (key.length <= AES_KEY_BYTES) return recover()
  const rewritten = rewriteUmpStream(body, key, plain => {
    const message = OnesieInnertubeResponse.fromBinary(plain)

    return treatWatch(message, ctx)
      ? OnesieInnertubeResponse.toBinary(message)
      : plain
  })

  ctx.flush()
  done(
    rewritten === body
      ? { bodyBytes: rewritten }
      : { headers: rewrittenHeaders(response.headers), bodyBytes: rewritten }
  )
}

function recover(error?: unknown): void {
  if (
    error === undefined ||
    (!isLimitExceeded(error) && !(error instanceof UnsupportedCompression))
  ) {
    if (ctx.keys[ctx.appKey]) {
      delete ctx.keys[ctx.appKey]
      saveKeys(ctx.keys)
    }
  }

  const body = response.bodyBytes

  if (body) done({ bodyBytes: body })
  else done(EMPTY_RESPONSE)
}

runEntry(run, recover)
