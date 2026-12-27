import { scanVarint } from '../../common/bytes'
import { isOwn, removeWhere, walkObjects, type Node } from '../../common/object'
import { UnknownFieldHandler } from '../../common/protobuf-ts/runtime'
import type { AdCache } from '../../platform/store'
import type { Player } from '../../protobuf/response/player'
import type { Shorts } from '../../protobuf/response/shorts'
import { cleanEnvelopeField, FEED_ENVELOPE_FIELD } from './envelope'
import { isAdBuffer } from './markers'
import { isAdEmlNode, isAdField } from './verdicts'

/** True when any unknown field under `obj` satisfies `predicate`. */
function someUnknownField(
  obj: unknown,
  predicate: (data: Uint8Array) => boolean
): boolean {
  return walkObjects(obj, item =>
    UnknownFieldHandler.list(item).some(field => predicate(field.data))
  )
}

/**
 * Shorts mark an ad with an `isAd` flag buried in an unknown field: the
 * `{ 0x82, 0x01, <len> }` wrapper (field 16) around `{ 0x08, 0x01 }` (field 1
 * = true). Both are scanned as raw bytes because the message is untyped.
 */
const AD_FLAG_WRAPPER = [0x82, 0x01] as const
const AD_FLAG_BODY = [0x08, 0x01] as const

function hasIsAdFlag(data: Uint8Array): boolean {
  const length = data.length

  for (let i = 0; i + 1 < length; i++) {
    if (data[i] !== AD_FLAG_WRAPPER[0] || data[i + 1] !== AD_FLAG_WRAPPER[1]) {
      continue
    }

    const [size, start] = scanVarint(data, i + 2, 4)

    if (size < 2 || start + size > length) continue
    const end = start + size

    for (let j = start; j + 1 < end; j++) {
      if (data[j] === AD_FLAG_BODY[0] && data[j + 1] === AD_FLAG_BODY[1]) {
        return true
      }
    }
  }

  return false
}

function hasShortsAd(entry: unknown): boolean {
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

/** An ad item is one whose unknown fields or eml layout say so. */
function isAdItem(item: unknown, cache: AdCache): boolean {
  return walkObjects(item, node => {
    for (const field of UnknownFieldHandler.list(node)) {
      if (isAdField(field, cache)) return true
    }

    // renderInfo only exists on nodes that can carry an eml layout.
    if (isOwn(node, 'renderInfo')) {
      return isAdEmlNode(node, cache)
    }

    return false
  })
}

/**
 * A section goes away when one of its item holders was emptied by ad removal,
 * or when it holds ad fields and no surviving items at all.
 */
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
      hasAd = UnknownFieldHandler.list(item).some(field =>
        isAdField(field, cache)
      )
    }

    return false
  })

  if (hitEmptied) return true

  return !hasItems && hasAd
}

/** Clean feed envelopes, then drop ad items and the sections they empty. */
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

    if (removeWhere(sections, s => shouldDropSection(s, emptied, cache))) {
      changed = true
    }
  }

  return changed
}

export function stripPlayerAds(player: Player): boolean {
  let changed = false

  // Repeated ad slots are emptied in place so the message keeps its shape.
  for (const slots of [player.adPlacements, player.adSlots]) {
    if (!slots?.length) continue
    slots.length = 0
    changed = true
  }

  if (player.playbackTracking?.pageadViewthroughconversion) {
    delete player.playbackTracking.pageadViewthroughconversion
    changed = true
  }

  if (removeWhere(UnknownFieldHandler.list(player), f => isAdBuffer(f.data))) {
    changed = true
  }

  return changed
}
