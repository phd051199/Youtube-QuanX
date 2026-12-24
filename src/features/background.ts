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

function toggledItem(sub: SubSetting): number | undefined {
  return sub.settingBooleanRenderer?.enableServiceEndpoint
    ?.setClientSettingEndpoint?.settingData?.clientSettingEnum?.item
}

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

    if (!hasToggle) {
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
  }

  if (
    !setting.settingItems.some(
      item => item.backgroundPlayBackSettingRenderer != null
    )
  ) {
    setting.settingItems.push(
      SettingItem.create({
        backgroundPlayBackSettingRenderer:
          BackgroundPlayBackSettingRenderer.create({
            backgroundPlayback: true,
            download: true,
            downloadQualitySelection: true,
            smartDownload: true,
            icon: { iconType: BACKGROUND_SETTING_ICON }
          })
      })
    )
    bodyChanged = true
  }

  return bodyChanged
}
