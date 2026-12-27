import { ownKeys } from '../../common/object'
import { AD_RENDERER_NAMES } from './markers'

const AD_KEYS = new Set([
  'adPlacements',
  'adSlots',
  'playerAds',
  'adParams',
  'adNextParams',
  'adBreakParams',
  'adBreakHeartbeatParams',
  'pageadViewthroughconversion',
  'prefetchedPrerollAdBreakResponse',
  'playerCompanionAd',
  'instreamPlayerCtaAd',
  'ssdaiAdsConfig'
])

const AD_RENDERERS = new Set<string>(AD_RENDERER_NAMES)

/** Large opaque blobs that never contain ads worth scanning. */
const SKIP_KEYS = new Set([
  'responseContext',
  'frameworkUpdates',
  'trackingParams',
  'clickTrackingParams'
])

const MAX_NODES = 8192

function isObject(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object'
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return isObject(value) && !Array.isArray(value)
}

/** `reelWatchEndpoint.adClientParams.isAd === true`, at either depth. */
function isAdReelEndpoint(value: unknown): boolean {
  if (!isPlainObject(value)) return false
  const params = value.adClientParams

  return isPlainObject(params) && params.isAd === true
}

function isAdEntry(entry: unknown): boolean {
  if (!isPlainObject(entry)) return false

  if (isAdReelEndpoint(entry.reelWatchEndpoint)) return true

  if (
    isPlainObject(entry.command) &&
    isAdReelEndpoint(entry.command.reelWatchEndpoint)
  ) {
    return true
  }

  return ownKeys(entry).some(key => AD_RENDERERS.has(key))
}

/** Strip ad keys, ad renderers and ad entries from a parsed JSON response. */
export function stripAdsJson(root: unknown): boolean {
  let changed = false
  let nodes = 0
  const stack: unknown[] = [root]

  while (stack.length > 0) {
    if (++nodes > MAX_NODES) break
    const node = stack.pop()

    if (Array.isArray(node)) {
      // Backwards so splicing never skips the neighbour behind us.
      for (let i = node.length - 1; i >= 0; i--) {
        const child: unknown = node[i]

        if (isAdEntry(child)) {
          node.splice(i, 1)
          changed = true
        } else if (isObject(child)) {
          stack.push(child)
        }
      }

      continue
    }

    if (!isObject(node)) continue

    for (const key of ownKeys(node)) {
      const value = node[key]

      if (AD_KEYS.has(key)) {
        // Arrays are emptied, everything else deleted, so both shapes clean.
        if (Array.isArray(value)) {
          if (value.length > 0) {
            node[key] = []
            changed = true
          }
        } else if (value !== undefined) {
          delete node[key]
          changed = true
        }

        continue
      }

      if (AD_RENDERERS.has(key)) {
        delete node[key]
        changed = true
        continue
      }

      if (SKIP_KEYS.has(key)) continue
      if (isObject(value)) stack.push(value)
    }
  }

  return changed
}

export function grantBackgroundJson(root: unknown): boolean {
  if (!isObject(root)) return false
  const player = isObject(root.playerResponse) ? root.playerResponse : root
  const status = player.playabilityStatus

  if (!isObject(status)) return false
  const render = status.backgroundPlayerRender

  if (
    isObject(render) &&
    isObject(render.backgroundAbility) &&
    render.backgroundAbility.active === true
  ) {
    return false
  }

  status.backgroundPlayerRender = {
    backgroundAbility: { active: true }
  }

  return true
}
