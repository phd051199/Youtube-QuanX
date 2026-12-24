import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  UA_IOS,
  base64,
  bytesField,
  bytesOf,
  concat,
  decodeUtf8,
  messageField,
  parseFields,
  payloadOf,
  runResponse,
  stringField,
  utf8,
  valuesOf,
  varintField
} from './helpers.mjs'

const API = 'https://youtubei.googleapis.com/youtubei/v1'

function playerOf(result) {
  return bytesOf(result.out.bodyBytes)
}

function hasText(bytes, text) {
  return Buffer.from(bytes).includes(Buffer.from(text))
}

function descend(bytes, path) {
  let current = bytes

  for (const no of path) {
    current = payloadOf(current, no)
    assert.ok(current, `missing field ${no}`)
  }

  return current
}

function playerMessage(...fields) {
  return concat(...fields)
}

function browseFromSections(sections) {
  const sectionList = concat(
    ...sections.map(section => messageField(1, section))
  )
  const content = messageField(49399797, sectionList)

  return messageField(9, content)
}

function section(items, extra = new Uint8Array(0)) {
  const itemSection = concat(...items.map(item => messageField(1, item)), extra)

  return messageField(50195462, itemSection)
}

function envelopePayload() {
  const render = stringField(1, 'video_display_full_buttoned_layout.eml')
  const info = messageField(172035250, render)
  const context = messageField(3, info)
  const inner = messageField(168777401, context)
  const content = messageField(1, inner)

  return messageField(172660663, content)
}

test('player protobuf strips ads, patches background and rewrites headers', () => {
  const input = playerMessage(
    messageField(7),
    messageField(2),
    messageField(9, messageField(18, stringField(1, 'http://x/pagead/'))),
    messageField(68),
    bytesField(100, utf8('pagead/'))
  )
  const result = runResponse({
    url: `${API}/player?prettyPrint=false`,
    bodyBytes: input,
    headers: {
      'Content-Type': 'application/x-protobuf',
      'Content-Length': '999',
      ETag: '"x"',
      'Cache-Control': 'no-cache',
      'X-Keep': '1'
    }
  })
  const out = playerOf(result)

  assert.equal(result.out.headers['Content-Type'], 'application/x-protobuf')
  assert.equal(result.out.headers['X-Keep'], '1')
  assert.equal(result.out.headers['Cache-Control'], 'no-store')
  assert.ok(!('Content-Length' in result.out.headers))
  assert.ok(!('ETag' in result.out.headers))

  const fields = parseFields(out)

  assert.equal(
    fields.some(field => field.no === 7),
    false
  )
  assert.equal(
    fields.some(field => field.no === 68),
    false
  )
  assert.equal(
    fields.some(field => field.no === 100),
    false
  )
  const tracking = parseFields(payloadOf(out, 9))

  assert.equal(
    tracking.some(field => field.no === 18),
    false
  )
  const status = payloadOf(out, 2)
  const background = descend(status, [11, 64657230])

  assert.deepEqual(valuesOf(background, 1), [1])
})

test('unchanged player protobuf passes through without re-encoding', () => {
  const background = messageField(11, messageField(64657230, varintField(1, 1)))
  const input = messageField(2, background)
  const result = runResponse({
    url: `${API}/player?prettyPrint=false`,
    bodyBytes: input
  })

  assert.deepEqual(result.out, {})
})

test('player JSON strips ads and grants background playback', () => {
  const input = utf8(
    JSON.stringify({
      adPlacements: [{ x: 1 }],
      adSlots: [],
      playbackTracking: { pageadViewthroughconversion: { baseUrl: 'x' } },
      playabilityStatus: {
        backgroundPlayerRender: { backgroundAbility: { active: true } }
      },
      keep: { a: 1 },
      adSlotRenderer: { x: 1 },
      items: [
        { reelWatchEndpoint: { adClientParams: { isAd: true } } },
        { keep: 1 }
      ]
    })
  )
  const result = runResponse({
    url: `${API}/player?prettyPrint=false`,
    bodyBytes: input
  })
  const parsed = JSON.parse(decodeUtf8(playerOf(result)))

  assert.deepEqual(parsed.adPlacements, [])
  assert.deepEqual(parsed.adSlots, [])
  assert.deepEqual(parsed.playbackTracking, {})
  assert.equal(
    parsed.playabilityStatus.backgroundPlayerRender.backgroundAbility.active,
    true
  )
  assert.deepEqual(parsed.keep, { a: 1 })
  assert.equal('adSlotRenderer' in parsed, false)
  assert.deepEqual(parsed.items, [{ keep: 1 }])
})

test('player JSON with an empty playability status gets background support', () => {
  const input = utf8(' \n{"adPlacements":[{}],"playabilityStatus":{}}\n')
  const result = runResponse({
    url: `${API}/player?prettyPrint=false`,
    bodyBytes: input
  })
  const parsed = JSON.parse(decodeUtf8(playerOf(result)))

  assert.deepEqual(parsed.adPlacements, [])
  assert.deepEqual(parsed.playabilityStatus.backgroundPlayerRender, {
    backgroundAbility: { active: true }
  })
})

test('guide replaces the YouTube logo with the Premium logo', () => {
  const iconImage = varintField(1, 158)
  const topbarRenderer = messageField(1, iconImage)
  const topbarLogo = messageField(95143705, topbarRenderer)
  const mobileTopbar = messageField(9, topbarLogo)
  const item = messageField(123267149, mobileTopbar)
  const input = messageField(4, item)

  const result = runResponse({
    url: `${API}/guide?prettyPrint=false`,
    bodyBytes: input
  })
  const out = playerOf(result)
  const patched = descend(out, [4, 123267149, 9, 95143705, 1])

  assert.deepEqual(valuesOf(patched, 1), [537])
})

test('config response captures onesie keys into prefs', () => {
  const clientKey = utf8('client-key-123456')
  const encryptKey = utf8('encrypt-key-654321')
  const onesie = concat(bytesField(1, clientKey), bytesField(2, encryptKey))
  const input = messageField(
    1,
    messageField(
      16,
      messageField(7, messageField(138536474, messageField(146311580, onesie)))
    )
  )
  const result = runResponse({ url: `${API}/config`, bodyBytes: input })

  assert.deepEqual(result.out, {})
  assert.deepEqual(JSON.parse(result.store.YouTubeConfig), {
    youtube: {
      clientKey: base64(clientKey),
      encryptKey: base64(encryptKey)
    }
  })
})

test('unknown routes notify the user and exit untouched', () => {
  const result = runResponse({
    url: `${API}/unknown`,
    bodyBytes: utf8('abc')
  })

  assert.deepEqual(result.out, {})
  assert.deepEqual(
    result.logs.find(entry => entry[0] === 'notify'),
    [
      'notify',
      'YouTube Enhance',
      'Script needs an update',
      'Update all resources'
    ]
  )
})

test('shorts drops flagged, marked and isAd-flagged entries', () => {
  const adFlagged = messageField(
    1,
    messageField(139608561, messageField(16, varintField(1, 1)))
  )
  const adMarked = bytesField(999, utf8('_ad_badge'))
  const adRawFlag = bytesField(998, Uint8Array.of(0x82, 0x01, 0x02, 0x08, 0x01))
  const normal = bytesField(1000, utf8('normal'))
  const input = concat(
    messageField(2, adFlagged),
    messageField(2, adMarked),
    messageField(2, adRawFlag),
    messageField(2, normal)
  )

  const result = runResponse({
    url: `${API}/reel/reel_watch_sequence`,
    bodyBytes: input
  })
  const out = playerOf(result)
  const entries = parseFields(out).filter(
    field => field.no === 2 && field.wire === 2
  )

  assert.equal(entries.length, 1)
  assert.equal(hasText(out, '_ad_badge'), false)
  assert.equal(hasText(out, 'normal'), true)
  assert.deepEqual(result.store, {})
})

test('browse removes ad items, cleans feed envelopes and caches verdicts', () => {
  const normal = concat(
    bytesField(778, utf8('normal')),
    bytesField(474376530, envelopePayload())
  )
  const ad = bytesField(777, utf8('_ad_badge'))
  const input = browseFromSections([section([normal, ad])])

  const result = runResponse({ url: `${API}/browse`, bodyBytes: input })
  const out = playerOf(result)

  assert.equal(hasText(out, '_ad_badge'), false)
  assert.equal(hasText(out, 'video_display_full_buttoned_layout'), false)
  assert.equal(hasText(out, 'normal'), true)

  const sectionList = descend(out, [9, 49399797])
  const sections = parseFields(sectionList).filter(field => field.no === 1)

  assert.equal(sections.length, 1)
  const itemSection = payloadOf(sections[0].payload, 50195462)
  const items = parseFields(itemSection).filter(
    field => field.no === 1 && field.wire === 2
  )

  assert.equal(items.length, 1)

  const cache = JSON.parse(result.store.YouTubeAdvertiseInfo)

  assert.equal(cache.version, '1.1')
  assert.ok(cache.blackNo.includes(777))
  assert.ok(!cache.blackNo.includes(778))
  assert.ok(cache.whiteNo.includes(778))
  assert.ok(cache.blackEml.includes('inline_injection_entrypoint_layout.eml'))
})

test('browse drops sections whose items were all ads', () => {
  const ad = bytesField(777, utf8('_ad_badge'))
  const normal = bytesField(778, utf8('normal'))
  const adSection = section([ad], bytesField(780, utf8('SECTION1')))
  const keepSection = section([normal], bytesField(780, utf8('SECTION2')))
  const input = browseFromSections([adSection, keepSection])

  const result = runResponse({ url: `${API}/browse`, bodyBytes: input })
  const out = playerOf(result)

  assert.equal(hasText(out, 'SECTION1'), false)
  assert.equal(hasText(out, 'SECTION2'), true)
  assert.equal(hasText(out, '_ad_badge'), false)
  const sectionList = descend(out, [9, 49399797])
  const sections = parseFields(sectionList).filter(field => field.no === 1)

  assert.equal(sections.length, 1)
})

test('browse ignores outdated and malformed ad cache shapes', () => {
  const ad = bytesField(777, utf8('_ad_badge'))
  const normal = bytesField(778, utf8('normal'))
  const input = browseFromSections([section([normal, ad])])

  const outdated = runResponse({
    url: `${API}/browse`,
    bodyBytes: input,
    prefs: {
      YouTubeAdvertiseInfo: JSON.stringify({
        version: '1.0',
        whiteNo: [],
        blackNo: [778],
        whiteEml: [],
        blackEml: []
      })
    }
  })
  const outdatedOut = playerOf(outdated)

  assert.equal(hasText(outdatedOut, 'normal'), true)
  assert.equal(hasText(outdatedOut, '_ad_badge'), false)
  const outdatedCache = JSON.parse(outdated.store.YouTubeAdvertiseInfo)

  assert.equal(outdatedCache.version, '1.1')
  assert.ok(outdatedCache.blackNo.includes(777))
  assert.ok(outdatedCache.whiteNo.includes(778))

  const malformed = runResponse({
    url: `${API}/browse`,
    bodyBytes: input,
    prefs: {
      YouTubeAdvertiseInfo: JSON.stringify({
        version: '1.1',
        whiteNo: 'oops',
        blackNo: [777, 'bad'],
        whiteEml: {},
        blackEml: null
      })
    }
  })
  const malformedOut = playerOf(malformed)

  assert.equal(hasText(malformedOut, 'normal'), true)
  assert.equal(hasText(malformedOut, '_ad_badge'), false)
  const malformedCache = JSON.parse(malformed.store.YouTubeAdvertiseInfo)

  assert.equal(malformedCache.version, '1.1')
  assert.ok(malformedCache.blackNo.includes(777))
})

test('resolve_url and reel_item_watch strip embedded player ads', () => {
  const player = messageField(7)
  const resolveInput = messageField(
    2,
    messageField(
      48687757,
      messageField(68146959, messageField(68202535, messageField(1, player)))
    )
  )
  const resolved = runResponse({
    url: `${API}/navigation/resolve_url`,
    bodyBytes: resolveInput
  })
  const embedded = descend(
    playerOf(resolved),
    [2, 48687757, 68146959, 68202535, 1]
  )

  assert.equal(
    parseFields(embedded).some(field => field.no === 7),
    false
  )

  const reelInput = messageField(4, player)
  const reel = runResponse({
    url: `${API}/reel/reel_item_watch`,
    bodyBytes: reelInput
  })
  const embeddedReel = payloadOf(playerOf(reel), 4)

  assert.equal(
    parseFields(embeddedReel).some(field => field.no === 7),
    false
  )
})

test('known route without a body sends exit untouched', () => {
  const result = runResponse({
    url: `${API}/browse`,
    bodyBytes: undefined,
    requestHeaders: { 'User-Agent': UA_IOS }
  })

  assert.deepEqual(result.out, {})
})
