export const HEADER_USER_AGENT = 'user-agent'
export const HEADER_CONTENT_ENCODING = 'content-encoding'
export const HEADER_HOT_HASH = 'x-youtube-hot-hash-data'

export const SETTING_CATEGORY_ID = 10135
export const BACKGROUND_PLAYBACK_SETTING_ITEM = 151
export const BACKGROUND_SETTING_ICON = 1093

export const ICON_YOUTUBE_LOGO = 158
export const ICON_YOUTUBE_PREMIUM_LOGO = 537

export const AES_KEY_BYTES = 16
export const GZIP_FAST = { level: 1, mem: 8 } as const

export const PART_HEADER = 10
export const PART_ENCRYPTED = 11
export const HEADER_TYPE_ONESIE = 25

export const ON_THE_GO_ID = 'on-the-go'
export const ON_THE_GO_MENU_ID =
  '/youtube/app/player_overflow_menu/menu_item_on_the_go'

export const ON_THE_GO_BUNDLE_TEMPLATE = 'on_the_go_controls.eml-fe|19d846b5'

export const PREMIUM_UPSELL_BROWSE_ID = 'PApremium_upsell'
export const PREMIUM_BROWSE_ID = 'SPunlimited'

export const MENU_PATH = [66439850]
export const MENU_MODEL_PATH = [
  153515154, 172660663, 1, 168777401, 5, 407694004
]
export const MENU_CONTEXT_PATH = [153515154, 172660663, 1, 168777401]
export const KEPT_MODEL_FIELDS = new Set([1, 2, 13, 17])

export const COMMANDS_FIELD = 170382688
export const ENDPOINT_FIELD = 169495254
export const SHOW_PANEL_FIELD = 138681778

export const BINDING_TYPE = 413471385
export const PANEL_STATES = [
  ['menu_trigger', 14],
  ['audio_only', 18]
] as const
export const CHAPTERS_PANELS = [
  'engagement-panel-macro-markers-auto-chapters',
  'engagement-panel-macro-markers-description-chapters'
]
export const VIDEO_ID_PATTERN = /^[\w-]{11}$/

export const LAYOUT_FIELD = 196886555
export const FRAGMENT_FIELD = 426171394
export const REPORT_FIELD = 328964737
export const LAYOUT_DEP_FIELD = 5
export const FRAGMENT_DEP_FIELD = 3

export const STORAGE = {
  config: 'YouTubeConfig',
  ads: 'YouTubeAdvertiseInfo'
} as const

export const ADS_VERSION = '1.0'
export const DEFAULT_BLACK_EML = 'inline_injection_entrypoint_layout.eml'
