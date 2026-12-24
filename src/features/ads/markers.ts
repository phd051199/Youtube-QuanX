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

const MARKER_BYTES: Uint8Array[] = AD_MARKERS.map(marker =>
  Uint8Array.from(marker, ch => ch.charCodeAt(0))
)

const PAGEAD_BYTES = Uint8Array.from('pagead', ch => ch.charCodeAt(0))

const PAGEAD_MIN_LENGTH = 1000

const MIN_MARKER_LENGTH = MARKER_BYTES.reduce(
  (min, marker) => Math.min(min, marker.length),
  Infinity
)

const MARKERS_BY_FIRST: (Uint8Array[] | undefined)[] = []

for (const marker of MARKER_BYTES) {
  const first = marker[0]
  const bucket = MARKERS_BY_FIRST[first]

  if (bucket) bucket.push(marker)
  else MARKERS_BY_FIRST[first] = [marker]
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

export function isAdBuffer(data: Uint8Array): boolean {
  const len = data.length

  if (len < MIN_MARKER_LENGTH) return false
  if (len >= PAGEAD_MIN_LENGTH && containsBytes(data, PAGEAD_BYTES)) return true

  for (let i = 0; i <= len - MIN_MARKER_LENGTH; i++) {
    if (markerAt(data, i, len)) return true
  }

  return false
}
