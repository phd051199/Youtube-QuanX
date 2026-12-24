import { ADS_VERSION, DEFAULT_BLACK_EML, STORAGE } from '../constants'
import type { AppKey } from './runtime'

export function readJSON<T>(key: string): T | undefined {
  const raw = $prefs.valueForKey(key)

  if (!raw) return undefined

  try {
    return JSON.parse(raw) as T
  } catch {
    console.log(`YouTube: discarding unreadable ${key}`)

    return undefined
  }
}

export function writeJSON(key: string, value: unknown): void {
  $prefs.setValueForKey(JSON.stringify(value), key)
}

export interface KeyConfig {
  clientKey: string
  encryptKey: string
}

export type KeyConfigMap = Partial<Record<AppKey, KeyConfig>>

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value != null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function numberSet(value: unknown): Set<number> {
  if (!Array.isArray(value)) return new Set()

  return new Set(
    value.filter((item): item is number => typeof item === 'number')
  )
}

function stringSet(value: unknown): Set<string> {
  if (!Array.isArray(value)) return new Set()

  return new Set(
    value.filter((item): item is string => typeof item === 'string')
  )
}

export function loadKeys(): KeyConfigMap {
  const stored = asRecord(readJSON<unknown>(STORAGE.config))

  if (!stored) return {}
  const keys: KeyConfigMap = {}

  for (const app of ['youtube', 'youtubeMusic'] as const) {
    const entry = asRecord(stored[app])

    if (!entry) continue
    const { clientKey, encryptKey } = entry

    if (
      typeof clientKey === 'string' &&
      clientKey.length > 0 &&
      typeof encryptKey === 'string' &&
      encryptKey.length > 0
    ) {
      keys[app] = { clientKey, encryptKey }
    }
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
  dirty: boolean
}

export function createAdCache(stored?: unknown): AdCache {
  const record = asRecord(stored)

  return {
    whiteNo: numberSet(record?.whiteNo),
    blackNo: numberSet(record?.blackNo),
    whiteEml: stringSet(record?.whiteEml),
    blackEml: stringSet(record?.blackEml).add(DEFAULT_BLACK_EML),
    dirty: false
  }
}

export function loadAdCache(): AdCache {
  const record = asRecord(readJSON<unknown>(STORAGE.ads))

  return createAdCache(record?.version === ADS_VERSION ? record : undefined)
}

export function saveAdCache(cache: AdCache): void {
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
      if (ads) saveAdCache(ads)
    }
  }
}
