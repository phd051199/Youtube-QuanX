import { isAdBuffer } from './markers'
import type { AdCache } from '../../platform/store'
import { UnknownFieldHandler } from '../../common/protobuf-ts/runtime'
import { utf8Encode } from '../../common/bytes'
import { walk } from '../../common/object'

export function isAdField(
  field: { no: number; data: Uint8Array },
  cache: AdCache
): boolean {
  const { no } = field
  if (cache.whiteNo.has(no)) return false
  if (cache.blackNo.has(no)) return true
  const ad = isAdBuffer(field.data)
  cache[ad ? 'blackNo' : 'whiteNo'].add(no)
  cache.dirty = true
  return ad
}

function hasAdField(msg: unknown): boolean {
  return UnknownFieldHandler.list(msg).some(field => isAdBuffer(field.data))
}

export function isAdByEml(msg: unknown, cache: AdCache): boolean {
  return walk(msg, 'renderInfo', parent => {
    const eml =
      (
        parent.renderInfo as { layoutRender?: { eml?: string } }
      ).layoutRender?.eml?.split('|')[0] ?? ''
    if (cache.whiteEml.has(eml)) return false
    if (cache.blackEml.has(eml) || isAdBuffer(utf8Encode(eml))) return true
    const videoContent = (
      parent.videoInfo as { videoContext?: { videoContent?: unknown } }
    )?.videoContext?.videoContent
    if (!videoContent) return false
    const ad = hasAdField(videoContent)
    if (eml) {
      cache[ad ? 'blackEml' : 'whiteEml'].add(eml)
      cache.dirty = true
    }
    return ad
  })
}
