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

export function loadKeys(): KeyConfigMap {
  return readJSON<KeyConfigMap>(STORAGE.config) ?? {}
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

interface StoredAdCache {
  version?: string
  whiteNo: number[]
  blackNo: number[]
  whiteEml: string[]
  blackEml: string[]
}

export function createAdCache(stored?: StoredAdCache): AdCache {
  return {
    whiteNo: new Set(stored?.whiteNo ?? []),
    blackNo: new Set(stored?.blackNo ?? []),
    whiteEml: new Set(stored?.whiteEml ?? []),
    blackEml: new Set([DEFAULT_BLACK_EML, ...(stored?.blackEml ?? [])]),
    dirty: false
  }
}

export function loadAdCache(): AdCache {
  const stored = readJSON<StoredAdCache>(STORAGE.ads)
  return createAdCache(stored?.version === ADS_VERSION ? stored : undefined)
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
}

export function createCtx(appKey: AppKey): Ctx {
  return { appKey, keys: loadKeys(), ads: loadAdCache() }
}
