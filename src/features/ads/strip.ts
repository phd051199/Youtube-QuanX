import { scanVarint } from '../../common/bytes'
import { removeWhere, walkObjects, type Node } from '../../common/object'
import { UnknownFieldHandler } from '../../common/protobuf-ts/runtime'
import type { AdCache } from '../../platform/store'
import type { Player } from '../../protobuf/response/player'
import type { Shorts } from '../../protobuf/response/shorts'
import { cleanEnvelopeField, FEED_ENVELOPE_FIELD } from './envelope'
import { isAdBuffer } from './markers'
import { isAdEmlNode, isAdField } from './verdicts'

function someUnknownField(
  obj: unknown,
  predicate: (data: Uint8Array) => boolean
): boolean {
  return walkObjects(obj, item =>
    UnknownFieldHandler.list(item).some(field => predicate(field.data))
  )
}

function hasIsAdFlag(data: Uint8Array): boolean {
  const length = data.length

  for (let i = 0; i + 1 < length; i++) {
    if (data[i] !== 0x82 || data[i + 1] !== 0x01) continue
    const [size, start] = scanVarint(data, i + 2, 4)

    if (size < 2 || start + size > length) continue
    const end = start + size

    for (let j = start; j + 1 < end; j++) {
      if (data[j] === 0x08 && data[j + 1] === 0x01) return true
    }
  }

  return false
}

export function hasShortsAd(entry: unknown): boolean {
  return someUnknownField(entry, data => isAdBuffer(data) || hasIsAdFlag(data))
}

export function dropShortsAds(shorts: Shorts): boolean {
  return removeWhere(
    shorts.entries,
    entry =>
      Boolean(entry.command?.reelWatchEndpoint?.adClientParams?.isAd) ||
      hasShortsAd(entry)
  )
}

function isAdItem(item: unknown, cache: AdCache): boolean {
  return walkObjects(item, node => {
    for (const field of UnknownFieldHandler.list(node)) {
      if (isAdField(field, cache)) return true
    }

    if (Object.prototype.propertyIsEnumerable.call(node, 'renderInfo')) {
      return isAdEmlNode(node, cache)
    }

    return false
  })
}

function shouldDropSection(
  section: unknown,
  emptied: Set<object>,
  cache: AdCache
): boolean {
  let hasItems = false
  let hasAd = false
  const hitEmptied = walkObjects(section, item => {
    if (emptied.size > 0 && emptied.has(item)) return true
    if (hasItems) return false
    const items = item.richItemContents

    if (Array.isArray(items) && items.length > 0) {
      hasItems = true

      return false
    }

    if (!hasAd) {
      for (const field of UnknownFieldHandler.list(item)) {
        if (isAdField(field, cache)) {
          hasAd = true
          break
        }
      }
    }

    return false
  })

  if (hitEmptied) return true
  if (hasItems) return false

  return hasAd
}

export function removeFeedAds(msg: unknown, cache: AdCache): boolean {
  let changed = false
  const emptied = new Set<object>()
  const itemHolders: Node[] = []
  const sectionHolders: Node[] = []

  walkObjects(msg, item => {
    for (const field of UnknownFieldHandler.list(item)) {
      if (field.no !== FEED_ENVELOPE_FIELD) continue
      const cleaned = cleanEnvelopeField(field.data)

      if (cleaned) {
        field.data = cleaned
        changed = true
      }
    }

    if (Array.isArray(item.richItemContents)) itemHolders.push(item)

    if (Array.isArray(item.sectionListSupportedRenderers)) {
      sectionHolders.push(item)
    }

    return false
  })

  for (const parent of itemHolders) {
    const items = parent.richItemContents as unknown[]
    const hadItems = items.length > 0

    if (removeWhere(items, entry => isAdItem(entry, cache))) changed = true
    if (hadItems && items.length === 0) emptied.add(parent)
  }

  for (const parent of sectionHolders) {
    const sections = parent.sectionListSupportedRenderers as unknown[]

    if (
      removeWhere(sections, section =>
        shouldDropSection(section, emptied, cache)
      )
    ) {
      changed = true
    }
  }

  return changed
}

export function stripPlayerAds(player: Player): boolean {
  let changed = false

  if (player.adPlacements?.length) {
    player.adPlacements.length = 0
    changed = true
  }

  if (player.adSlots?.length) {
    player.adSlots.length = 0
    changed = true
  }

  if (player.playbackTracking?.pageadViewthroughconversion) {
    delete player.playbackTracking.pageadViewthroughconversion
    changed = true
  }

  const fields = UnknownFieldHandler.list(player)

  if (removeWhere(fields, field => isAdBuffer(field.data))) changed = true

  return changed
}
