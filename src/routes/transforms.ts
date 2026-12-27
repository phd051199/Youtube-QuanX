import { removeFeedAds, stripPlayerAds } from '../features/ads/strip'
import { grantBackgroundPlayback } from '../features/background'
import type { Ctx } from '../platform/store'
import type { Next } from '../protobuf/response/next'
import type { Player } from '../protobuf/response/player'
import type { ReelItemWatch } from '../protobuf/response/reelItemWatch'
import type { ResolveUrl } from '../protobuf/response/resolveUrl'
import type { Watch } from '../protobuf/response/watch'

/** A treatment reports whether it changed the message; only then is it re-encoded. */
export type Transform<M = unknown> = (msg: M, ctx: Ctx) => boolean

/** Run every treatment, OR-ing the results, and never short-circuit. */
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

export const treatNext = all<Next>(treatFeed)

/** resolve_url nests a player response inside its endpoint. */
export const treatResolveUrl: Transform<ResolveUrl> = (msg, ctx) => {
  const player = msg.endpoint?.watch?.embedded?.response?.player

  return player ? treatPlayer(player, ctx) : false
}

export const treatReelItemWatch: Transform<ReelItemWatch> = (msg, ctx) =>
  msg.playerResponse ? treatPlayer(msg.playerResponse, ctx) : false

/** A watch page holds several contents, each with its own player and next. */
export function treatWatch(msg: Watch, ctx: Ctx): boolean {
  let changed = false

  for (const content of msg.contents) {
    if (content.player && treatPlayer(content.player, ctx)) changed = true
    if (content.next && treatNext(content.next, ctx)) changed = true
  }

  return changed
}
