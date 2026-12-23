import type { Ctx } from '../platform/store'
import type { MessageType } from '../common/protobuf-ts/runtime'
import { Browse } from '../protobuf/response/browse'
import { Config } from '../protobuf/response/config'
import { Guide } from '../protobuf/response/guide'
import { Next } from '../protobuf/response/next'
import { Player } from '../protobuf/response/player'
import { Search } from '../protobuf/response/search'
import { Setting } from '../protobuf/response/setting'
import { Shorts } from '../protobuf/response/shorts'
import { Watch } from '../protobuf/response/watch'
import { dropShortsAds } from '../features/ads/strip'
import { injectBackgroundSetting } from '../features/background'
import { setPremiumLogo } from '../features/guide'
import { captureOnesieKeys } from '../features/onesie'
import { routePath, routeSegment } from '../common/url'
import {
  treatFeed,
  treatNext,
  treatPlayer,
  treatWatch,
  type Transform
} from './transforms'

interface Route {
  run(body: Uint8Array, ctx: Ctx): Uint8Array | undefined
}

function route<M extends object>(
  type: MessageType<M>,
  transform: Transform<M>
): Route {
  return {
    run(body, ctx) {
      const message = type.fromBinary(body)
      if (!transform(message, ctx)) return undefined
      return type.toBinary(message)
    }
  }
}

const ROUTES = new Map<string, Route>([
  ['browse', route(Browse, treatFeed)],
  ['next', route(Next, treatNext)],
  ['player', route(Player, treatPlayer)],
  ['search', route(Search, treatFeed)],
  ['reel_watch_sequence', route(Shorts, dropShortsAds)],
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
  known: boolean
  body?: Uint8Array
}

export function dispatch({
  url,
  bodyBytes,
  ctx
}: DispatchInput): DispatchResult {
  const route = ROUTES.get(routeSegment(routePath(url)))
  if (!route) return { known: false }
  if (bodyBytes == null) return { known: true }
  return { known: true, body: route.run(bodyBytes, ctx) }
}
