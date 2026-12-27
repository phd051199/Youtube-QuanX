import {
  BACKGROUND_PLAYBACK_SETTING_ITEM,
  BACKGROUND_SETTING_ICON,
  SETTING_CATEGORY_ID
} from '../constants'
import {
  BackgroundAbility,
  BackgroundSupportedRenderer,
  type Player
} from '../protobuf/response/player'
import {
  BackgroundPlayBackSettingRenderer,
  SettingBooleanRenderer,
  SettingItem,
  SubSetting,
  type Setting
} from '../protobuf/response/setting'

/** Allow background playback by enabling the player's background ability. */
export function grantBackgroundPlayback(player: Player): boolean {
  const status = player.playabilityStatus

  if (status?.backgroundPlayerRender?.backgroundAbility?.active === true) {
    return false
  }

  if (!status) return false
  status.backgroundPlayerRender = BackgroundSupportedRenderer.create({
    backgroundAbility: BackgroundAbility.create({ active: true })
  })

  return true
}

/** The client-setting toggle the Settings UI fires when the row is tapped. */
function settingToggleEndpoint(boolValue: boolean) {
  return {
    setClientSettingEndpoint: {
      settingData: {
        clientSettingEnum: { item: BACKGROUND_PLAYBACK_SETTING_ITEM },
        boolValue
      }
    }
  }
}

/** The setting item a SubSetting toggles, if it toggles one at all. */
function toggledItem(sub: SubSetting): number | undefined {
  return sub.settingBooleanRenderer?.enableServiceEndpoint
    ?.setClientSettingEndpoint?.settingData?.clientSettingEnum?.item
}

/** The Settings row for background playback, shown as the Premium feature. */
function backgroundSettingItem(): SettingItem {
  return SettingItem.create({
    backgroundPlayBackSettingRenderer: BackgroundPlayBackSettingRenderer.create(
      {
        backgroundPlayback: true,
        download: true,
        downloadQualitySelection: true,
        smartDownload: true,
        icon: { iconType: BACKGROUND_SETTING_ICON }
      }
    )
  })
}

/**
 * Add the background-playback toggle to the Downloads category and its row to
 * the settings list, each only when it is not already there.
 */
export function injectBackgroundSetting(setting: Setting): boolean {
  let bodyChanged = false

  // SettingItem is the only message that can hold a category collection, so a
  // typed pass over the top-level items replaces the old generic walk + cast.
  for (const {
    settingCategoryCollectionRenderer: parent
  } of setting.settingItems) {
    if (parent?.categoryId !== SETTING_CATEGORY_ID) continue
    const hasToggle = parent.subSettings.some(
      sub => toggledItem(sub) === BACKGROUND_PLAYBACK_SETTING_ITEM
    )

    if (hasToggle) continue

    parent.subSettings.push(
      SubSetting.create({
        settingBooleanRenderer: SettingBooleanRenderer.create({
          itemId: 0,
          enableServiceEndpoint: settingToggleEndpoint(true),
          disableServiceEndpoint: settingToggleEndpoint(false)
        })
      })
    )
    bodyChanged = true
  }

  const hasRow = setting.settingItems.some(
    item => item.backgroundPlayBackSettingRenderer != null
  )

  if (!hasRow) {
    setting.settingItems.push(backgroundSettingItem())
    bodyChanged = true
  }

  return bodyChanged
}
