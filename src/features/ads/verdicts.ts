import { utf8Encode } from '../../common/bytes'
import type { Node } from '../../common/object'
import { UnknownFieldHandler } from '../../common/protobuf-ts/runtime'
import type { AdCache } from '../../platform/store'
import { isAdBuffer } from './markers'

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

export function isAdEmlNode(node: Node, cache: AdCache): boolean {
  const eml =
    (
      node.renderInfo as { layoutRender?: { eml?: string } } | undefined
    )?.layoutRender?.eml?.split('|')[0] ?? ''

  if (cache.whiteEml.has(eml)) return false
  if (cache.blackEml.has(eml) || isAdBuffer(utf8Encode(eml))) return true
  const videoContent = (
    node.videoInfo as { videoContext?: { videoContent?: unknown } } | undefined
  )?.videoContext?.videoContent

  if (!videoContent) return false
  const ad = hasAdField(videoContent)

  if (eml) {
    cache[ad ? 'blackEml' : 'whiteEml'].add(eml)
    cache.dirty = true
  }

  return ad
}
