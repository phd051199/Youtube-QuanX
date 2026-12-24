import { base64encode } from '../common/bytes'
import { saveKeys, type Ctx } from '../platform/store'
import type { Config } from '../protobuf/response/config'

export function captureOnesieKeys(msg: Config, ctx: Ctx): boolean {
  const hot =
    msg.responseContext?.globalConfigGroup?.hotConfigGroup?.mediaHotConfig
      ?.onesieHotConfig
  const { clientKey, encryptKey } = hot ?? {}

  if (!clientKey?.length || !encryptKey?.length) return false
  const next = {
    clientKey: base64encode(clientKey),
    encryptKey: base64encode(encryptKey)
  }
  const cached = ctx.keys[ctx.appKey]

  if (
    cached?.clientKey === next.clientKey &&
    cached?.encryptKey === next.encryptKey
  ) {
    return false
  }

  ctx.keys[ctx.appKey] = next
  saveKeys(ctx.keys)

  return false
}
