import {
  binaryAt,
  bytesField,
  concatBytes,
  containsBytes,
  encodeField,
  encodePath,
  parseWire,
  rewriteBinaryPath,
  utf8Decode,
  utf8Encode,
  type WireField
} from '../../common/bytes'
import {
  COMMANDS_FIELD,
  ENDPOINT_FIELD,
  KEPT_MODEL_FIELDS,
  MENU_CONTEXT_PATH,
  MENU_MODEL_PATH,
  MENU_PATH,
  ON_THE_GO_ID,
  ON_THE_GO_MENU_ID,
  PREMIUM_BROWSE_ID,
  PREMIUM_UPSELL_BROWSE_ID,
  SHOW_PANEL_FIELD
} from '../../constants'

export const statePath = (name: string) =>
  `/youtube/app/on_the_go_${name}_state`

const PREMIUM_UPSELL = utf8Encode(PREMIUM_UPSELL_BROWSE_ID)
const PREMIUM_BROWSE_ID_BYTES = utf8Encode(PREMIUM_BROWSE_ID)

export interface MenuScan {
  fields: WireField[]
  source: Uint8Array
  speed?: Uint8Array
  replacement?: number
  insertion: number
}

export function scanMenu(overflowMenu: Uint8Array): MenuScan | undefined {
  const menu = binaryAt(overflowMenu, MENU_PATH)
  if (!menu) return undefined
  const fields = parseWire(menu)
  let source: Uint8Array | undefined
  let speed: Uint8Array | undefined
  let replacement: number | undefined
  let insertion = fields.length
  for (const [index, item] of fields.entries()) {
    if (item.no !== 1 || item.wire !== 2) continue
    const model = binaryAt(item.data, MENU_MODEL_PATH)
    const state = model && bytesField(model, 10, true)
    if (!model || !state) continue
    const id = utf8Decode(state)
    if (id === ON_THE_GO_MENU_ID) {
      if (
        !containsBytes(model, PREMIUM_UPSELL) &&
        !containsBytes(model, PREMIUM_BROWSE_ID_BYTES)
      ) {
        return undefined
      }
      replacement = index
      source = item.data
    }
    if (id.endsWith('/menu_item_additional_settings')) insertion = index
    source ??= item.data
    if (id.endsWith('/menu_item_playback_speed')) {
      const commands = binaryAt(model, [4, 4, COMMANDS_FIELD])
      if (commands) {
        for (const command of parseWire(commands)) {
          if (
            command.no === 1 &&
            binaryAt(command.data, [ENDPOINT_FIELD, 443434441])
          ) {
            speed = command.data
          }
        }
      }
    }
  }
  if (!source) return undefined
  return { fields, source, speed, replacement, insertion }
}

function onTheGoAction(): Uint8Array {
  const trigger = statePath('menu_trigger')
  return encodeField(
    COMMANDS_FIELD,
    concatBytes([
      encodePath([1, 241780379, 1], 1),
      encodePath([1, ENDPOINT_FIELD, 423731020], new Uint8Array()),
      encodePath(
        [1, ENDPOINT_FIELD, 204158123, COMMANDS_FIELD],
        concatBytes([
          encodePath(
            [1, 170382720],
            concatBytes([
              encodeField(1, trigger),
              encodeField(
                2,
                concatBytes([encodeField(1, trigger), encodeField(2, 1)])
              )
            ])
          ),
          encodePath(
            [1, ENDPOINT_FIELD, SHOW_PANEL_FIELD, 10],
            concatBytes([encodeField(1, 1), encodeField(3, ON_THE_GO_ID)])
          )
        ])
      )
    ])
  )
}

export function rewriteMenu(
  overflowMenu: Uint8Array,
  scan: MenuScan
): Uint8Array {
  const { fields, source, replacement, insertion } = scan
  let entry = rewriteBinaryPath(source, MENU_MODEL_PATH, model =>
    concatBytes([
      ...parseWire(model)
        .filter(field => KEPT_MODEL_FIELDS.has(field.no))
        .map(field => field.raw),
      encodeField(
        4,
        concatBytes([
          encodeField(2, 'youtube_outline_experimental/headset_24pt'),
          encodeField(3, 'On-the-go'),
          encodeField(4, onTheGoAction())
        ])
      ),
      encodeField(10, ON_THE_GO_MENU_ID),
      encodeField(12, 1)
    ])
  )
  entry = rewriteBinaryPath(
    entry,
    [...MENU_CONTEXT_PATH, 6, 188490103, 1, 1],
    () => utf8Encode(ON_THE_GO_MENU_ID)
  )
  entry = rewriteBinaryPath(entry, [153515154, 3, 396644439, 1], () =>
    utf8Encode('menu_item_on_the_go')
  )
  const chunks = fields.map(field => field.raw)
  chunks.splice(
    replacement ?? insertion,
    replacement === undefined ? 0 : 1,
    encodeField(1, entry)
  )
  return rewriteBinaryPath(overflowMenu, MENU_PATH, () => concatBytes(chunks))
}
