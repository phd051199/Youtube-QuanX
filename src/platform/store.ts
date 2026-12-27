import { ADS_VERSION, DEFAULT_BLACK_EML, STORAGE } from '../constants'
import type { AppKey } from './runtime'

/**
 * The persisted documents. Their shapes and keys are shared with earlier
 * releases: renaming a field or a key loses every user's data, so reads
 * validate and fall back to empty state instead of throwing.
 */

function readJSON(key: string): unknown {
  const raw = $prefs.valueForKey(key)

  if (!raw) return undefined

  try {
    return JSON.parse(raw) as unknown
  } catch {
    console.log(`YouTube: discarding unreadable ${key}`)

    return undefined
  }
}

function writeJSON(key: string, value: unknown): void {
  $prefs.setValueForKey(JSON.stringify(value), key)
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value != null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

/** Read a JSON array of numbers, dropping anything else. */
function numberSet(value: unknown): Set<number> {
  if (!Array.isArray(value)) return new Set()

  return new Set(
    value.filter((item): item is number => typeof item === 'number')
  )
}

/** Read a JSON array of strings, dropping anything else. */
function stringSet(value: unknown): Set<string> {
  if (!Array.isArray(value)) return new Set()

  return new Set(
    value.filter((item): item is string => typeof item === 'string')
  )
}

export interface KeyConfig {
  clientKey: string
  encryptKey: string
}

export type KeyConfigMap = Partial<Record<AppKey, KeyConfig>>

const APP_KEYS: readonly AppKey[] = ['youtube', 'youtubeMusic']

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

export function loadKeys(): KeyConfigMap {
  const stored = asRecord(readJSON(STORAGE.config))

  if (!stored) return {}
  const keys: KeyConfigMap = {}

  for (const app of APP_KEYS) {
    const entry = asRecord(stored[app])
    const clientKey = entry?.clientKey
    const encryptKey = entry?.encryptKey

    if (!isNonEmptyString(clientKey) || !isNonEmptyString(encryptKey)) {
      continue
    }

    keys[app] = { clientKey, encryptKey }
  }

  return keys
}

export function saveKeys(keys: KeyConfigMap): void {
  writeJSON(STORAGE.config, keys)
}

export interface AdCache {
  whiteNo: Set<number>
  blackNo: Set<number>
  whiteEml: Set<string>
  blackEml: Set<string>
  /** Set by any verdict change; the run persists the cache once at the end. */
  dirty: boolean
}

function createAdCache(stored?: unknown): AdCache {
  const record = asRecord(stored)

  return {
    whiteNo: numberSet(record?.whiteNo),
    blackNo: numberSet(record?.blackNo),
    whiteEml: stringSet(record?.whiteEml),
    // The default entrypoint layout is always an ad, cached or not.
    blackEml: stringSet(record?.blackEml).add(DEFAULT_BLACK_EML),
    dirty: false
  }
}

/** Verdicts from an older ADS_VERSION are discarded once, not merged. */
function loadAdCache(): AdCache {
  const record = asRecord(readJSON(STORAGE.ads))

  return createAdCache(record?.version === ADS_VERSION ? record : undefined)
}

function saveAdCache(cache: AdCache): void {
  if (!cache.dirty) return
  writeJSON(STORAGE.ads, {
    version: ADS_VERSION,
    whiteNo: [...cache.whiteNo],
    blackNo: [...cache.blackNo],
    whiteEml: [...cache.whiteEml],
    blackEml: [...cache.blackEml]
  })
}

export interface Ctx {
  appKey: AppKey
  keys: KeyConfigMap
  ads: AdCache
  flush(): void
}

/**
 * Per-run state. Both documents load lazily: a request hook that never reads
 * keys or the ad cache never touches `$prefs`.
 */
export function createCtx(appKey: AppKey): Ctx {
  let keys: KeyConfigMap | undefined
  let ads: AdCache | undefined

  return {
    appKey,
    get keys() {
      return (keys ??= loadKeys())
    },
    set keys(value) {
      keys = value
    },
    get ads() {
      return (ads ??= loadAdCache())
    },
    flush() {
      // Only write the ad cache if a verdict actually changed it.
      if (ads) saveAdCache(ads)
    }
  }
}
