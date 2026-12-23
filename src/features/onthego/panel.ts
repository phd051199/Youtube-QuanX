import {
  binaryAt,
  bytesEqual,
  bytesField,
  concatBytes,
  encodeField,
  encodePath,
  parseWire,
  readVarint,
  utf8Decode
} from '../../common/bytes'
import {
  BINDING_TYPE,
  CHAPTERS_PANELS,
  ENDPOINT_FIELD,
  MENU_CONTEXT_PATH,
  ON_THE_GO_ID,
  PANEL_STATES,
  SHOW_PANEL_FIELD,
  VIDEO_ID_PATTERN
} from '../../constants'
import { UnknownFieldHandler } from '../../common/protobuf-ts/runtime'
import { EngagementPanel, type Next } from '../../protobuf/response/next'
import { statePath } from './menu'

function payloadOf(field: { data: Uint8Array }): Uint8Array {
  const [len, next] = readVarint(field.data, 0, 5)
  return field.data.subarray(next, next + len)
}

function unknownFieldOf(message: unknown, no: number): Uint8Array | undefined {
  const field = UnknownFieldHandler.list(message).find(
    field => field.no === no && field.wireType === 2
  )
  return field && payloadOf(field)
}

export function panelIdentifier(panel: EngagementPanel): string | undefined {
  if (!panel.renderer) return undefined
  const fields = UnknownFieldHandler.list(panel.renderer)
  const structured = fields.find(
    field => field.no === 18 && field.wireType === 2
  )
  const plain = fields.find(field => field.no === 1 && field.wireType === 2)
  const id =
    (structured && binaryAt(payloadOf(structured), [3])) ??
    (plain && payloadOf(plain))
  return id && utf8Decode(id)
}

const TRANSPORT = [
  [
    1,
    6,
    176991,
    'youtube_fill_experimental/skip_previous_24pt',
    'Previous video',
    'previous'
  ],
  [
    2,
    4,
    176993,
    'youtube_outline_experimental/skip10_back_24pt',
    'Rewind',
    'seek.backward'
  ],
  [
    3,
    3,
    176994,
    'youtube_outline_experimental/skip10_forward_24pt',
    'Fast forward',
    'seek.forward'
  ],
  [
    4,
    5,
    176988,
    'youtube_fill_experimental/skip_next_24pt',
    'Next video',
    'next'
  ]
] as const

function onTheGoButton(
  icon: string,
  label: string,
  command: Uint8Array,
  id?: string
): Uint8Array {
  return encodeField(
    461054335,
    concatBytes([
      encodeField(2, icon),
      encodeField(4, command),
      encodeField(5, label),
      ...(id
        ? [encodeField(17, 'id.player_controls.' + id + '.button')]
        : [encodeField(28, 1), encodeField(29, 1)])
    ])
  )
}

function thumbnailModelOf(thumbnails: Uint8Array): Uint8Array {
  return concatBytes(
    parseWire(thumbnails).map(field => {
      if (field.no !== 1 || field.wire !== 2) return field.raw
      return encodeField(
        1,
        concatBytes(
          parseWire(field.data).map(part =>
            part.wire === 0 && (part.no === 2 || part.no === 3)
              ? encodeField(part.no + 2, readVarint(part.data, 0)[0])
              : part.raw
          )
        )
      )
    })
  )
}

function panelBindings(
  theme: Uint8Array,
  capabilities: Uint8Array
): Uint8Array {
  const subscriptions = [
    encodeField(
      1,
      concatBytes([
        encodeField(1, '/youtube/app/engagement_panel'),
        encodeField(2, 470855422),
        encodeField(3, 470855422)
      ])
    ),
    encodeField(
      1,
      concatBytes([
        encodeField(1, '/youtube/app/player_overlay'),
        encodeField(2, 470855423),
        encodeField(3, 470855423)
      ])
    ),
    ...PANEL_STATES.map(([name, no]) =>
      encodeField(
        1,
        concatBytes([
          encodeField(1, statePath(name)),
          encodeField(3, 1),
          encodeField(3, 2325),
          encodeField(3, no)
        ])
      )
    ),
    encodeField(2, BINDING_TYPE)
  ]
  return concatBytes([
    encodeField(188490103, concatBytes(subscriptions)),
    encodeField(
      212323971,
      concatBytes([encodeField(1, BINDING_TYPE), encodeField(2, 5)])
    ),
    encodeField(
      386334485,
      concatBytes([
        encodeField(
          1,
          concatBytes([encodePath([1, 1], theme), encodeField(2, 4)])
        ),
        encodeField(2, BINDING_TYPE)
      ])
    ),
    encodeField(
      386334486,
      concatBytes([
        encodeField(
          1,
          concatBytes([encodeField(1, capabilities), encodeField(2, 6)])
        ),
        encodeField(2, BINDING_TYPE)
      ])
    )
  ])
}

export function makeOnTheGoPanel(
  message: Next,
  sourceItem: Uint8Array,
  template: string,
  speedCommand: Uint8Array | undefined
): EngagementPanel | undefined {
  const nextResult = message.content?.nextResult
  if (!nextResult) return undefined
  const rawMetadata = unknownFieldOf(nextResult, 4)
  const metadata = rawMetadata && binaryAt(rawMetadata, [61479009])
  const metadataVideo = metadata && binaryAt(metadata, [17])
  const endpoint = unknownFieldOf(message, 9)
  const video = endpoint && binaryAt(endpoint, [48687757, 1])
  const title = metadata && binaryAt(metadata, [1, 1, 1])
  const author = metadata && binaryAt(metadata, [10, 1, 1])
  const thumbnails = metadata && bytesField(metadata, 2, true)
  if (
    !video ||
    !metadataVideo ||
    !bytesEqual(video, metadataVideo) ||
    !VIDEO_ID_PATTERN.test(utf8Decode(video)) ||
    !title ||
    !thumbnails
  ) {
    return undefined
  }
  const context = binaryAt(sourceItem, MENU_CONTEXT_PATH)
  const theme = context && binaryAt(context, [6, 386334485, 1, 1, 1])
  const capabilities = context && binaryAt(context, [6, 386334486, 1, 1])
  if (!theme || !capabilities) return undefined

  const panelTarget = concatBytes([
    encodeField(1, 1),
    encodeField(3, ON_THE_GO_ID)
  ])
  const models: Uint8Array[] = [
    encodePath([1, 1], title),
    ...(author ? [encodeField(2, author)] : []),
    encodePath(
      [3, 2329],
      concatBytes([
        ...TRANSPORT.map(([no, action, ve, icon, label, id]) =>
          encodeField(
            no,
            onTheGoButton(
              icon,
              label,
              encodePath(
                [ENDPOINT_FIELD, 327511066],
                concatBytes([encodeField(1, action), encodeField(2, ve)])
              ),
              id
            )
          )
        ),
        encodeField(5, 'Play'),
        encodeField(6, 'Pause'),
        encodeField(7, 'Replay')
      ])
    ),
    encodeField(5, thumbnailModelOf(thumbnails)),
    encodeField(
      6,
      onTheGoButton(
        'youtube_outline_experimental/headset_24pt',
        'Switch to audio mode',
        encodePath([ENDPOINT_FIELD, 300135747, 2], panelTarget)
      )
    ),
    encodeField(
      12,
      onTheGoButton(
        'youtube_outline_experimental/video_24pt',
        'Switch to video mode',
        encodePath([ENDPOINT_FIELD, 300413109, 2], panelTarget)
      )
    )
  ]
  if (speedCommand) {
    models.push(
      encodeField(
        9,
        onTheGoButton(
          'youtube_outline_experimental/speedometer_24pt',
          'Playback speed',
          speedCommand
        )
      )
    )
  }
  let chaptersId: string | undefined
  for (const panel of message.engagementPanels) {
    const id = panelIdentifier(panel)
    if (id && CHAPTERS_PANELS.includes(id)) chaptersId ??= id
  }
  if (chaptersId) {
    models.push(
      encodeField(
        8,
        onTheGoButton(
          'youtube_outline_experimental/view_list_24pt',
          'Chapters',
          encodePath(
            [ENDPOINT_FIELD, SHOW_PANEL_FIELD],
            concatBytes([
              encodeField(3, ON_THE_GO_ID),
              encodeField(
                10,
                concatBytes([encodeField(1, 1), encodeField(3, chaptersId)])
              )
            ])
          )
        )
      )
    )
  }

  return EngagementPanel.fromBinary(
    encodeField(
      138681066,
      concatBytes([
        encodePath([2, 138681548, 1, 1, 1], 'On-the-go'),
        encodePath(
          [3, 49399797, 1, 50195462, 1, 153515154, 172660663],
          concatBytes([
            encodePath(
              [1, 168777401],
              concatBytes([
                encodePath([3, 172035250, 1], template),
                encodePath([5, BINDING_TYPE, 1, 2325], concatBytes(models)),
                encodeField(6, panelBindings(theme, capabilities))
              ])
            ),
            encodePath([2, 183314536, 1], template)
          ])
        ),
        encodeField(5, 282218),
        encodeField(6, 1),
        encodeField(15, 1),
        encodeField(17, 3),
        encodeField(18, panelTarget),
        encodeField(20, 1),
        encodeField(21, 2),
        encodeField(21, 1),
        encodeField(36, 2)
      ])
    )
  )
}
