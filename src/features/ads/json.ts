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

function isAdEntry(entry: unknown): boolean {
  if (!isObject(entry) || Array.isArray(entry)) return false
  const reel = (entry as { reelWatchEndpoint?: unknown }).reelWatchEndpoint

  if (isObject(reel)) {
    const params = (reel as { adClientParams?: unknown }).adClientParams

    if (isObject(params) && (params as { isAd?: unknown }).isAd === true) {
      return true
    }
  }

  const command = (entry as { command?: unknown }).command

  if (isObject(command)) {
    const inner = (command as { reelWatchEndpoint?: unknown }).reelWatchEndpoint

    if (isObject(inner)) {
      const params = (inner as { adClientParams?: unknown }).adClientParams

      if (isObject(params) && (params as { isAd?: unknown }).isAd === true) {
        return true
      }
    }
  }

  for (const key of Object.keys(entry)) {
    if (AD_RENDERERS.has(key)) return true
  }

  return false
}

export function stripAdsJson(root: unknown): boolean {
  let changed = false
  let nodes = 0
  const stack: unknown[] = [root]

  while (stack.length > 0) {
    if (++nodes > MAX_NODES) break
    const node = stack.pop()

    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i--) {
        if (isAdEntry(node[i])) {
          node.splice(i, 1)
          changed = true
          continue
        }

        if (isObject(node[i])) stack.push(node[i])
      }

      continue
    }

    if (!isObject(node)) continue

    for (const key of Object.keys(node)) {
      if (AD_KEYS.has(key)) {
        const value = node[key]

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
      const child = node[key]

      if (isObject(child)) stack.push(child)
    }
  }

  return changed
}

export function grantBackgroundJson(root: unknown): boolean {
  if (!isObject(root)) return false
  const player = isObject(root.playerResponse) ? root.playerResponse : root
  const status = (player as { playabilityStatus?: unknown }).playabilityStatus

  if (!isObject(status)) return false
  const render = (status as { backgroundPlayerRender?: unknown })
    .backgroundPlayerRender

  if (isObject(render)) {
    const ability = (render as { backgroundAbility?: unknown })
      .backgroundAbility

    if (
      isObject(ability) &&
      (ability as { active?: unknown }).active === true
    ) {
      return false
    }
  }

  status.backgroundPlayerRender = {
    backgroundAbility: { active: true }
  }

  return true
}
