import { containsBytes } from '../../common/bytes'

export const AD_TEMPLATE_NAMES = [
  'video_display_full_buttoned_layout',
  'video_display_full_layout',
  'full_width_square_image_layout',
  'full_width_portrait_image_layout',
  'landscape_image_wide_button_layout',
  'square_image_layout',
  'text_image_button_layout',
  'grid_ads_image_layout',
  'carousel_headered_layout',
  'carousel_footered_layout',
  'brand_video_shelf',
  'statement_banner',
  'brand_banner',
  'premium_offer',
  'inline_injection_entrypoint_layout'
] as const

export const AD_RENDERER_NAMES = [
  'adBreakServiceRenderer',
  'adBreakRenderer',
  'adPlacementRenderer',
  'adSlotRenderer',
  'displayAdRenderer',
  'inFeedAdLayoutRenderer',
  'promotedSparklesWebRenderer',
  'searchPyvRenderer',
  'promotedVideoRenderer',
  'compactPromotedVideoRenderer',
  'compactPromotedItemRenderer',
  'carouselAdRenderer',
  'videoMastheadAdRenderer',
  'videoMastheadAdV3Renderer',
  'playerLegacyDesktopWatchAdsRenderer',
  'adPreviewRenderer',
  'adMessageRenderer'
] as const

const AD_MARKERS = [
  'eml.ad',
  'eml_ad',
  'pagead/',
  'yt-ads-web-view-id',
  'compact_promoted',
  'grid_promoted',
  'promoted_sparkles',
  'promoted_discovery',
  'promoted_15_click',
  'promoted_native_text',
  '.promoted_video',
  '_promoted_video',
  'promoted_app_install',
  'promoted_text_banner',
  ...AD_TEMPLATE_NAMES,
  'shopping_ad_info_card',
  '.display_ad',
  '_display_ad',
  '.infeed_ad',
  '_infeed_ad',
  '.ad_slot',
  '_ad_slot',
  '.ad_badge',
  '_ad_badge',
  '.native_ad_badge',
  '_native_ad_badge',
  '.simple_ad_badge',
  '_simple_ad_badge',
  'YTIReelNonVideoAdsCustomData',
  'reelNonVideoAdsCustomData',
  'YTIReelNonVideoAdsCustomData_reelNonVideoAdsCustomData',
  'adsVideoWithContext',
  'ads_video_with_context',
  'shorts_ad',
  'shortsAd',
  'reel_ad',
  'reelAd',
  ...AD_RENDERER_NAMES,
  'adBreakParams',
  'adBreakHeartbeatParams',
  'prefetchedPrerollAdBreakResponse',
  'playerCompanionAd',
  'instreamPlayerCtaAd',
  'ssdaiAdsConfig'
]

/** ASCII to bytes without `Uint8Array.from`'s mapper callback overhead. */
function asciiBytes(text: string): Uint8Array {
  const out = new Uint8Array(text.length)

  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i)

  return out
}

const PAGEAD = asciiBytes('pagead')

/** A bare `pagead/` only counts inside a payload of any real size. */
const PAGEAD_MIN_LENGTH = 1000

const MARKER_BYTES: Uint8Array[] = AD_MARKERS.map(asciiBytes)

const MIN_MARKER_LENGTH = Math.min(...MARKER_BYTES.map(m => m.length))

/** Bucket markers by first byte so each scan only tries plausible matches. */
const MARKERS_BY_FIRST: (Uint8Array[] | undefined)[] = []

for (const marker of MARKER_BYTES) {
  const bucket = MARKERS_BY_FIRST[marker[0]]

  if (bucket) bucket.push(marker)
  else MARKERS_BY_FIRST[marker[0]] = [marker]
}

function markerAt(data: Uint8Array, i: number, len: number): boolean {
  const candidates = MARKERS_BY_FIRST[data[i]]

  if (!candidates) return false

  for (const marker of candidates) {
    if (i + marker.length > len) continue
    let j = 1

    while (j < marker.length && data[i + j] === marker[j]) j++
    if (j === marker.length) return true
  }

  return false
}

/** Does this unknown-field payload look like ad traffic? */
export function isAdBuffer(data: Uint8Array): boolean {
  const len = data.length

  if (len < MIN_MARKER_LENGTH) return false
  if (len >= PAGEAD_MIN_LENGTH && containsBytes(data, PAGEAD)) return true

  for (let i = 0; i <= len - MIN_MARKER_LENGTH; i++) {
    if (markerAt(data, i, len)) return true
  }

  return false
}
