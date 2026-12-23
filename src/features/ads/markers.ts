import { containsBytes } from '../../common/bytes'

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
  'reelAd'
]

const MARKER_BYTES: Uint8Array[] = AD_MARKERS.map(marker =>
  Uint8Array.from(marker, ch => ch.charCodeAt(0))
)

const MARKERS_BY_FIRST: (Uint8Array[] | undefined)[] = []

for (const marker of MARKER_BYTES) {
  const first = marker[0]
  const bucket = MARKERS_BY_FIRST[first]
  if (bucket) bucket.push(marker)
  else MARKERS_BY_FIRST[first] = [marker]
}

const PAGEAD_BYTES = Uint8Array.from('pagead', ch => ch.charCodeAt(0))

const PAGEAD_MIN_LENGTH = 1000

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
  if (len === 0) return false
  if (len >= PAGEAD_MIN_LENGTH && containsBytes(data, PAGEAD_BYTES)) return true
  for (let i = 0; i < len; i++) {
    if (markerAt(data, i, len)) return true
  }
  return false
}
