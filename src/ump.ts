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

  if (!stored || !body) return done(EMPTY_RESPONSE)

  const key = base64decode(stored)

  // A key that is only the AES half cannot carry an HMAC: treat it as stale.
  if (key.length <= AES_KEY_BYTES) return recover()

  const rewritten = rewriteUmpStream(body, key, plain => {
    const message = OnesieInnertubeResponse.fromBinary(plain)

    return treatWatch(message, ctx)
      ? OnesieInnertubeResponse.toBinary(message)
      : plain
  })

  ctx.flush()

  // Unchanged bytes need no header rewrite, so QuanX can pass them through.
  done(
    rewritten === body
      ? { bodyBytes: rewritten }
      : { headers: rewrittenHeaders(response.headers), bodyBytes: rewritten }
  )
}

/**
 * Pass the response through unchanged. Limit and compression failures keep the
 * cached key (the payload was hostile, not the key); anything else — a short
 * key, or a decrypt/parse failure — drops it so the next config response
 * refills it.
 */
function recover(error?: unknown): void {
  const keepKey =
    error !== undefined &&
    (isLimitExceeded(error) || error instanceof UnsupportedCompression)

  if (!keepKey && ctx.keys[ctx.appKey]) {
    delete ctx.keys[ctx.appKey]
    saveKeys(ctx.keys)
  }

  const body = response.bodyBytes

  done(body ? { bodyBytes: body } : EMPTY_RESPONSE)
}

runEntry(run, recover)
