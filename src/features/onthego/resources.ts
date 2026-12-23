import { gunzipSync } from 'fflate'
import {
  base64decode,
  binaryAt,
  bytesEqual,
  bytesField,
  concatBytes,
  containsBytes,
  encodeField,
  parseWire,
  readVarint,
  rewriteBinaryPath,
  utf8Decode,
  utf8Encode,
  type WireField
} from '../../common/bytes'
import {
  FRAGMENT_DEP_FIELD,
  FRAGMENT_FIELD,
  LAYOUT_DEP_FIELD,
  LAYOUT_FIELD,
  ON_THE_GO_BUNDLE_TEMPLATE,
  REPORT_FIELD
} from '../../constants'
import type { Next } from '../../protobuf/response/next'
import { ON_THE_GO_RESOURCES_GZIP_BASE64 } from './bundle'

function fieldsOf(bytes: Uint8Array, no: number): WireField[] {
  return parseWire(bytes).filter(field => field.no === no && field.wire === 2)
}

interface Pack {
  layouts: { id: string; resource: Uint8Array }[]
  fragments: Map<string, Uint8Array>
  ids: Set<string>
}

let cachedPack: Pack | undefined

function pack(): Pack | undefined {
  if (!ON_THE_GO_RESOURCES_GZIP_BASE64) return undefined
  if (cachedPack) return cachedPack
  const indexed: Pack = { layouts: [], fragments: new Map(), ids: new Set() }
  for (const entry of parseWire(
    gunzipSync(base64decode(ON_THE_GO_RESOURCES_GZIP_BASE64))
  )) {
    const id = resourceIdOf(entry.data)
    if (!id) continue
    indexed.ids.add(id)
    const fragment = binaryAt(entry.data, [FRAGMENT_FIELD])
    const resource = binaryAt(entry.data, [LAYOUT_FIELD])
    if (fragment) indexed.fragments.set(id, fragment)
    else if (resource) indexed.layouts.push({ id, resource })
  }
  return (cachedPack = indexed)
}

function resourceIdOf(update: Uint8Array): string | undefined {
  const resource =
    binaryAt(update, [LAYOUT_FIELD]) ?? binaryAt(update, [FRAGMENT_FIELD])
  const id = resource && bytesField(resource, 1, true)
  return id && utf8Decode(id)
}

function idsUnder(ids: Set<string>, name: string): string[] {
  const prefix = name.slice(0, name.indexOf('|') + 1)
  const matches: string[] = []
  if (!prefix) return matches
  for (const id of ids) {
    if (id.startsWith(prefix)) matches.push(id)
  }
  return matches
}

function bindTemplateReferences(
  bytes: Uint8Array,
  replacements: [Uint8Array, Uint8Array][],
  depth = 0
): Uint8Array {
  for (const [before, after] of replacements) {
    if (bytesEqual(bytes, before)) return after
  }
  if (depth === 96) return bytes
  let fields: WireField[]
  try {
    fields = parseWire(bytes)
  } catch {
    return bytes
  }
  let changed = false
  const chunks = fields.map(field => {
    if (field.wire !== 2) return field.raw
    const data = bindTemplateReferences(field.data, replacements, depth + 1)
    if (data === field.data) return field.raw
    changed = true
    return encodeField(field.no, data)
  })
  return changed ? concatBytes(chunks) : bytes
}

interface OnTheGoResources {
  template: string
  framework: Uint8Array
}

function collectResources(updates: Uint8Array): {
  available: Set<string>
  defined: Set<string>
} {
  const available = new Set<string>()
  const defined = new Set<string>()
  for (const field of parseWire(updates)) {
    if (field.no !== 1 || field.wire !== 2) continue
    const id = resourceIdOf(field.data)
    if (id) {
      available.add(id)
      defined.add(id)
    }
    const report = binaryAt(field.data, [REPORT_FIELD])
    if (!report) continue
    for (const item of parseWire(report)) {
      if (item.no !== 1 || item.wire !== 2) continue
      const name = binaryAt(item.data, [1])
      const status = parseWire(item.data).find(
        part => part.no === 2 && part.wire === 0
      )
      if (name && status && [1, 2].includes(readVarint(status.data, 0)[0])) {
        available.add(utf8Decode(name))
      }
    }
  }
  return { available, defined }
}

function contentHash(bytes: Uint8Array): string {
  let hash = 2166136261
  // eslint-disable-next-line @typescript-eslint/prefer-for-of
  for (let i = 0; i < bytes.length; i++) {
    hash = Math.imul(hash ^ bytes[i], 16777619)
  }
  return (hash >>> 0).toString(16)
}

export function prepareOnTheGoResources(
  message: Next
): OnTheGoResources | undefined {
  const framework = message.frameworkUpdates
  const updates = framework && binaryAt(framework, [2])
  if (!updates) return undefined
  const { available, defined } = collectResources(updates)
  const existing = idsUnder(available, ON_THE_GO_BUNDLE_TEMPLATE)
  if (existing.length === 1) {
    return { template: existing[0], framework: framework }
  }
  const bundled = pack()
  if (!bundled) return undefined
  const missing: Uint8Array[] = []
  const neededFragments: string[] = []
  let template = ON_THE_GO_BUNDLE_TEMPLATE
  for (const { id: originalId, resource: captured } of bundled.layouts) {
    let resource = captured
    let id = originalId
    const replacements: [Uint8Array, Uint8Array][] = []
    for (const dep of fieldsOf(resource, LAYOUT_DEP_FIELD)) {
      const name = utf8Decode(dep.data)
      if (available.has(name)) continue
      if (bundled.fragments.has(name)) {
        neededFragments.push(name)
        continue
      }
      if (bundled.ids.has(name)) continue
      const matches = idsUnder(available, name)
      if (matches.length !== 1) return undefined
      replacements.push([dep.data, utf8Encode(matches[0])])
    }
    if (replacements.length) {
      resource = bindTemplateReferences(resource, replacements)
      if (replacements.some(([before]) => containsBytes(resource, before))) {
        return undefined
      }
      id = id.split('|')[0] + '|' + contentHash(binaryAt(resource, [2])!)
      resource = concatBytes(
        parseWire(resource).flatMap(field => {
          if (field.no === 4) return []
          if (field.no === 1 && field.wire === 2) {
            return [encodeField(1, id)]
          }
          return [field.raw]
        })
      )
      if (originalId === template) template = id
    }
    if (!defined.has(id)) {
      missing.push(encodeField(1, encodeField(LAYOUT_FIELD, resource)))
    }
  }
  const attached = new Set<string>()
  for (const id of neededFragments) {
    if (available.has(id) || attached.has(id)) continue
    const fragment = bundled.fragments.get(id)
    if (!fragment) return undefined
    attached.add(id)
    for (const dep of fieldsOf(fragment, FRAGMENT_DEP_FIELD)) {
      const name = utf8Decode(dep.data)
      if (!available.has(name) && !attached.has(name)) {
        neededFragments.push(name)
      }
    }
    if (!defined.has(id)) {
      missing.push(encodeField(1, encodeField(FRAGMENT_FIELD, fragment)))
    }
  }
  return {
    template,
    framework: missing.length
      ? rewriteBinaryPath(framework, [2], () =>
          concatBytes([updates, ...missing])
        )
      : framework
  }
}
