import { utf8Decode, utf8Encode } from '../common/bytes'
import { MAX_BODY_BYTES } from '../common/limits'
import type { MessageType } from '../common/protobuf-ts/runtime'
import { routePath, routeSegment } from '../common/url'
import { grantBackgroundJson, stripAdsJson } from '../features/ads/json'
import { dropShortsAds } from '../features/ads/strip'
import { injectBackgroundSetting } from '../features/background'
import { setPremiumLogo } from '../features/guide'
import { captureOnesieKeys } from '../features/onesie'
import type { Ctx } from '../platform/store'
import { Browse } from '../protobuf/response/browse'
import { Config } from '../protobuf/response/config'
import { Guide } from '../protobuf/response/guide'
import { Next } from '../protobuf/response/next'
import { Player } from '../protobuf/response/player'
import { ReelItemWatch } from '../protobuf/response/reelItemWatch'
import { ResolveUrl } from '../protobuf/response/resolveUrl'
import { Search } from '../protobuf/response/search'
import { Setting } from '../protobuf/response/setting'
import { Shorts } from '../protobuf/response/shorts'
import { Watch } from '../protobuf/response/watch'
import {
  treatFeed,
  treatNext,
  treatPlayer,
  treatReelItemWatch,
  treatResolveUrl,
  treatWatch,
  type Transform
} from './transforms'

/** Returns the rewritten body, or undefined when the response is untouched. */
interface Route {
  run(body: Uint8Array, ctx: Ctx): Uint8Array | undefined
}

const JSON_START = 0x7b
const JSON_SNIFF_BYTES = 16

/** Bodies are protobuf unless a `{` shows up in the first few non-space bytes. */
function looksLikeJson(body: Uint8Array): boolean {
  for (let i = 0; i < body.length && i < JSON_SNIFF_BYTES; i++) {
    const byte = body[i]

    if (byte === 0x20 || byte === 0x09 || byte === 0x0a || byte === 0x0d) {
      continue
    }

    return byte === JSON_START
  }

  return false
}

function jsonRoute(transform: (root: unknown) => boolean): Route {
  return {
    run(body) {
      if (body.length > MAX_BODY_BYTES) return undefined
      let parsed: unknown

      try {
        parsed = JSON.parse(utf8Decode(body))
      } catch {
        return undefined
      }

      if (!transform(parsed)) return undefined

      return utf8Encode(JSON.stringify(parsed))
    }
  }
}

/** A protobuf route, optionally with a JSON twin for clients that ask for it. */
function route<M extends object>(
  type: MessageType<M>,
  transform: Transform<M>,
  json?: (root: unknown) => boolean
): Route {
  const binary: Route = {
    run(body, ctx) {
      const message = type.fromBinary(body)

      if (!transform(message, ctx)) return undefined

      return type.toBinary(message)
    }
  }

  if (!json) return binary
  const jsonPath = jsonRoute(json)

  return {
    run(body, ctx) {
      return looksLikeJson(body)
        ? jsonPath.run(body, ctx)
        : binary.run(body, ctx)
    }
  }
}

/** The player response appears as JSON too, where ads live under known keys. */
function treatPlayerJson(root: unknown): boolean {
  const ads = stripAdsJson(root)
  const background = grantBackgroundJson(root)

  return ads || background
}

/** URL's last segment → decoder + treatment. */
const ROUTES = new Map<string, Route>([
  ['browse', route(Browse, treatFeed)],
  ['next', route(Next, treatNext)],
  ['player', route(Player, treatPlayer, treatPlayerJson)],
  ['search', route(Search, treatFeed)],
  ['reel_watch_sequence', route(Shorts, dropShortsAds)],
  ['reel_item_watch', route(ReelItemWatch, treatReelItemWatch)],
  ['resolve_url', route(ResolveUrl, treatResolveUrl)],
  ['get_setting', route(Setting, injectBackgroundSetting)],
  ['get_watch', route(Watch, treatWatch)],
  ['guide', route(Guide, setPremiumLogo)],
  ['config', route(Config, captureOnesieKeys)],
  ['log_event', route(Config, captureOnesieKeys)]
])

export interface DispatchInput {
  url: string
  bodyBytes: Uint8Array | undefined
  ctx: Ctx
}

export interface DispatchResult {
  /** False when the URL is a route this script does not know. */
  known: boolean
  /** Undefined when the response is untouched. */
  body: Uint8Array | undefined
}

export function dispatch({
  url,
  bodyBytes,
  ctx
}: DispatchInput): DispatchResult {
  const handler = ROUTES.get(routeSegment(routePath(url)))

  if (!handler) return { known: false, body: undefined }
  if (bodyBytes == null) return { known: true, body: undefined }

  return { known: true, body: handler.run(bodyBytes, ctx) }
}
