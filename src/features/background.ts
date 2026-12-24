import { walk } from '../common/object'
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
  SettingCategoryCollectionRenderer,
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

  walk(setting.settingItems, 'categoryId', node => {
    const parent = node as unknown as SettingCategoryCollectionRenderer

    if (parent.categoryId !== SETTING_CATEGORY_ID) return false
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

    return false
  })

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
