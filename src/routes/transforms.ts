import type { Ctx } from '../platform/store'
import type { Next } from '../protobuf/response/next'
import type { Player } from '../protobuf/response/player'
import type { Watch } from '../protobuf/response/watch'
import { removeFeedAds, stripPlayerAds } from '../features/ads/strip'
import { grantBackgroundPlayback } from '../features/background'
import { enableOnTheGo } from '../features/onthego'

export type Transform<M = unknown> = (msg: M, ctx: Ctx) => boolean

export function all<M>(...transforms: Transform<M>[]): Transform<M> {
  return (msg, ctx) => {
    let changed = false
    for (const transform of transforms) {
      if (transform(msg, ctx)) changed = true
    }
    return changed
  }
}

export const treatFeed: Transform = (msg, { ads }) => removeFeedAds(msg, ads)

export const treatPlayer = all<Player>(stripPlayerAds, grantBackgroundPlayback)

export const treatNext = all<Next>(treatFeed, enableOnTheGo)

export function treatWatch(msg: Watch, ctx: Ctx): boolean {
  let changed = false
  for (const content of msg.contents) {
    if (content.player && treatPlayer(content.player, ctx)) changed = true
    if (content.next && treatNext(content.next, ctx)) changed = true
  }
  return changed
}
