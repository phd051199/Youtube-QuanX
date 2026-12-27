import { utf8Encode } from '../../common/bytes'
import type { Node } from '../../common/object'
import { UnknownFieldHandler } from '../../common/protobuf-ts/runtime'
import type { AdCache } from '../../platform/store'
import { isAdBuffer } from './markers'

/**
 * Classify an unknown field by its payload. Verdicts are memoised per field
 * number in prefs so a response only pays for the markers it has not seen.
 */
export function isAdField(
  field: { no: number; data: Uint8Array },
  cache: AdCache
): boolean {
  const { no } = field

  if (cache.whiteNo.has(no)) return false
  if (cache.blackNo.has(no)) return true
  const ad = isAdBuffer(field.data)

  if (ad) cache.blackNo.add(no)
  else cache.whiteNo.add(no)
  cache.dirty = true

  return ad
}

function hasAdField(msg: unknown): boolean {
  return UnknownFieldHandler.list(msg).some(field => isAdBuffer(field.data))
}

/** The layout name that identifies a feed card, `|` suffix stripped. */
function emlOf(node: Node): string {
  const renderInfo = node.renderInfo as
    { layoutRender?: { eml?: string } } | undefined

  return renderInfo?.layoutRender?.eml?.split('|')[0] ?? ''
}

/** The embedded video payload a card carries, if it carries one. */
function videoContentOf(node: Node): unknown {
  const videoInfo = node.videoInfo as
    { videoContext?: { videoContent?: unknown } } | undefined

  return videoInfo?.videoContext?.videoContent
}

/**
 * Classify a feed card: the eml layout name is the strongest signal, the
 * embedded video's unknown fields are the fallback.
 */
export function isAdEmlNode(node: Node, cache: AdCache): boolean {
  const eml = emlOf(node)

  if (cache.whiteEml.has(eml)) return false
  if (cache.blackEml.has(eml) || isAdBuffer(utf8Encode(eml))) return true
  const videoContent = videoContentOf(node)

  if (!videoContent) return false
  const ad = hasAdField(videoContent)

  if (eml) {
    if (ad) cache.blackEml.add(eml)
    else cache.whiteEml.add(eml)
    cache.dirty = true
  }

  return ad
}
