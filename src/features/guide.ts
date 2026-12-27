import { ICON_YOUTUBE_LOGO, ICON_YOUTUBE_PREMIUM_LOGO } from '../constants'
import type { Guide } from '../protobuf/response/guide'

/** Swap the YouTube logo in the guide drawer for the Premium one. */
export function setPremiumLogo(guide: Guide): boolean {
  let bodyChanged = false

  for (const list of [guide.items, guide.offlineItems]) {
    for (const item of list) {
      const icon =
        item.mobileTopbarRenderer?.topbarLogo?.topbarLogoRenderer?.iconImage

      if (icon?.iconType !== ICON_YOUTUBE_LOGO) continue
      icon.iconType = ICON_YOUTUBE_PREMIUM_LOGO
      bodyChanged = true
    }
  }

  return bodyChanged
}
