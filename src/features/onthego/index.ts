import { ON_THE_GO_ID } from '../../constants'
import type { Next } from '../../protobuf/response/next'
import { rewriteMenu, scanMenu } from './menu'
import { makeOnTheGoPanel, panelIdentifier } from './panel'
import { prepareOnTheGoResources } from './resources'

export function enableOnTheGo(message: Next): boolean {
  try {
    return injectOnTheGo(message)
  } catch (error) {
    console.log('YouTube on-the-go: ' + String(error))
    return false
  }
}

function injectOnTheGo(message: Next): boolean {
  const overlay = message.playerOverlays?.renderer
  if (!overlay?.overflowMenu || !Array.isArray(message.engagementPanels)) {
    return false
  }
  const scan = scanMenu(overlay.overflowMenu)
  if (!scan) return false
  const { source, speed, replacement } = scan
  let panel = message.engagementPanels.find(
    item => panelIdentifier(item) === ON_THE_GO_ID
  )
  if (panel && replacement === undefined) return false
  const resources = panel ? undefined : prepareOnTheGoResources(message)
  if (!panel) {
    if (!resources) return false
    panel = makeOnTheGoPanel(message, source, resources.template, speed)
    if (!panel) return false
  }
  overlay.overflowMenu = rewriteMenu(overlay.overflowMenu, scan)
  if (resources) {
    message.frameworkUpdates = resources.framework
    message.engagementPanels.push(panel)
  }
  return true
}
