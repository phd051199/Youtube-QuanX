// Protocol identifiers and tunables only. Data a single feature is built from
// (the ad marker list, the AES and SHA tables) stays with that feature.

/** Request and response header names, lower-cased for comparison. */
export const HEADER_USER_AGENT = 'user-agent'
export const HEADER_CONTENT_ENCODING = 'content-encoding'
export const HEADER_HOT_HASH = 'x-youtube-hot-hash-data'
export const HEADER_IF_NONE_MATCH = 'if-none-match'
export const HEADER_IF_MODIFIED_SINCE = 'if-modified-since'

/** Settings ids the background-playback row is built from. */
export const SETTING_CATEGORY_ID = 10135
export const BACKGROUND_PLAYBACK_SETTING_ITEM = 151
export const BACKGROUND_SETTING_ICON = 1093

/** Guide drawer logo icons. */
export const ICON_YOUTUBE_LOGO = 158
export const ICON_YOUTUBE_PREMIUM_LOGO = 537

/** The onesie key is AES-128 plus an HMAC key: the first 16 bytes are the AES half. */
export const AES_KEY_BYTES = 16
export const GZIP_FAST = { level: 1, mem: 8 } as const

/** UMP part types and the onesie header's type value. */
export const PART_HEADER = 10
export const PART_ENCRYPTED = 11
export const HEADER_TYPE_ONESIE = 25

/** $prefs keys. Renaming one loses every user's stored state. */
export const STORAGE = {
  config: 'YouTubeConfig',
  ads: 'YouTubeAdvertiseInfo'
} as const

/** Bump when the marker or verdict logic changes, so old verdicts are discarded. */
export const ADS_VERSION = '1.1'
export const DEFAULT_BLACK_EML = 'inline_injection_entrypoint_layout.eml'
