import { utf8Decode, utf8Encode } from '../../common/bytes'
import { LimitExceeded, MAX_BODY_BYTES, MAX_DEPTH, MAX_FIELDS } from '../limits'

const WireType = {
  Varint: 0,
  Bit64: 1,
  LengthDelimited: 2,
  StartGroup: 3,
  EndGroup: 4,
  Bit32: 5
} as const

const ScalarType = {
  DOUBLE: 1,
  FLOAT: 2,
  INT64: 3,
  UINT64: 4,
  INT32: 5,
  FIXED64: 6,
  FIXED32: 7,
  BOOL: 8,
  STRING: 9,
  BYTES: 12,
  UINT32: 13,
  SFIXED32: 15,
  SFIXED64: 16,
  SINT32: 17,
  SINT64: 18
} as const

const RepeatType = { NO: 0, PACKED: 1, UNPACKED: 2 } as const

interface FieldInfo {
  no: number
  name: string
  kind: 'scalar' | 'enum' | 'message' | 'map'
  T?: any
  repeat?: number
  opt?: boolean
  localName?: string
  _tag?: number
  _tagSize?: number
  _T?: any
}

interface UnknownField {
  no: number
  wireType: number
  data: Uint8Array
}

const UNKNOWN = Symbol.for('protobuf-ts/unknown')

const SIZE = Symbol('protobuf-size')

const EMPTY_UNKNOWN_FIELDS: UnknownField[] = Object.freeze(
  []
) as unknown as UnknownField[]

export const UnknownFieldHandler = {
  onRead(
    _typeName: string,
    message: any,
    fieldNo: number,
    wireType: number,
    data: Uint8Array
  ): void {
    let container = message[UNKNOWN]

    if (!Array.isArray(container)) {
      container = message[UNKNOWN] = []
    }

    container.push({ no: fieldNo, wireType, data })
  },
  list(message: any): UnknownField[] {
    const list = message?.[UNKNOWN]

    return Array.isArray(list) ? list : EMPTY_UNKNOWN_FIELDS
  }
}

class BinaryReader {
  pos = 0
  readonly len: number
  fields = 0
  depth = 0

  constructor(readonly buf: Uint8Array) {
    this.len = buf.length
  }

  countField(): void {
    if (++this.fields > MAX_FIELDS) throw new LimitExceeded('field count')
  }

  enter(): void {
    if (++this.depth > MAX_DEPTH) throw new LimitExceeded('message depth')
  }

  leave(): void {
    this.depth--
  }

  private varint(): number {
    let result = 0
    let shift = 0

    for (let i = 0; i < 10; i++) {
      const b = this.buf[this.pos++]

      if (b === undefined) throw new RangeError('premature EOF')
      result |= (b & 0x7f) << shift
      if ((b & 0x80) === 0) return result >>> 0
      shift += 7
    }

    throw new Error('invalid varint')
  }

  uint32(): number {
    return this.varint()
  }

  int32(): number {
    return this.varint() | 0
  }

  bool(): boolean {
    return this.varint() !== 0
  }

  bytes(): Uint8Array {
    const length = this.uint32()
    const end = this.pos + length

    if (end > this.len) throw new RangeError('premature EOF')
    const out = this.buf.subarray(this.pos, end)

    this.pos = end

    return out
  }

  string(): string {
    return utf8Decode(this.bytes())
  }

  skip(wireType: number): Uint8Array {
    const start = this.pos

    switch (wireType) {
      case 0:
        do {
          if (this.pos >= this.len) throw new RangeError('premature EOF')
        } while (this.buf[this.pos++] & 0x80)

        break
      case 1:
        this.pos += 8
        break

      case 2: {
        const length = this.uint32()

        this.pos += length
        break
      }

      case 5:
        this.pos += 4
        break

      case 3: {
        for (;;) {
          const tag = this.uint32()
          const wt = tag & 7

          if (wt === 4) break
          this.skip(wt)
        }

        break
      }

      default:
        throw new Error('cant skip wire type ' + wireType)
    }

    if (this.pos > this.len) throw new RangeError('premature EOF')

    return this.buf.subarray(start, this.pos)
  }
}

function scalarDefault(type: number): any {
  switch (type) {
    case ScalarType.BOOL:
      return false
    case ScalarType.STRING:
      return ''
    case ScalarType.BYTES:
      return new Uint8Array(0)
    default:
      return 0
  }
}

function readScalar(reader: BinaryReader, type: number): any {
  switch (type) {
    case ScalarType.STRING:
      return reader.string()
    case ScalarType.BYTES:
      return reader.bytes()
    case ScalarType.BOOL:
      return reader.bool()
    case ScalarType.INT32:
      return reader.int32()
    default:
      return reader.uint32()
  }
}

function varintSize(value: number): number {
  const v = value >>> 0

  if (v < 0x80) return 1
  if (v < 0x4000) return 2
  if (v < 0x200000) return 3
  if (v < 0x10000000) return 4

  return 5
}

function tagSize(fieldNo: number): number {
  return varintSize(((fieldNo << 3) | 0) >>> 0)
}

function fieldType(field: FieldInfo): any {
  return field._T ?? (field._T = field.T())
}

function writeVarint(out: Uint8Array, pos: number, value: number): number {
  let v = value >>> 0

  while (v > 0x7f) {
    out[pos++] = (v & 0x7f) | 0x80
    v >>>= 7
  }

  out[pos++] = v

  return pos
}

function writeTag(
  out: Uint8Array,
  pos: number,
  fieldNo: number,
  wireType: number
): number {
  return writeVarint(out, pos, ((fieldNo << 3) | wireType) >>> 0)
}

function writeInt32(out: Uint8Array, pos: number, value: number): number {
  if (value >= 0) return writeVarint(out, pos, value)

  for (let i = 0; i < 9; i++) {
    out[pos++] = (value & 0x7f) | 0x80
    value >>= 7
  }

  out[pos++] = 1

  return pos
}

function int32Size(value: number): number {
  if (value >= 0) return varintSize(value)

  return 10
}

function scalarSize(
  type: number,
  tag: number,
  value: any,
  emitDefault: boolean
): number {
  switch (type) {
    case ScalarType.STRING: {
      const n = utf8Length(value)

      if (n === 0 && !emitDefault) return 0

      return tag + varintSize(n) + n
    }

    case ScalarType.BYTES: {
      const n = value ? value.byteLength : 0

      if (n === 0 && !emitDefault) return 0

      return tag + varintSize(n) + n
    }

    case ScalarType.BOOL:
      if (value === false && !emitDefault) return 0

      return tag + 1
    case ScalarType.INT32:
      if (value === 0 && !emitDefault) return 0

      return tag + int32Size(value)
    default:
      if (value === 0 && !emitDefault) return 0

      return tag + varintSize(value)
  }
}

function writeScalarTo(
  out: Uint8Array,
  pos: number,
  type: number,
  tag: number,
  value: any,
  emitDefault: boolean
): number {
  switch (type) {
    case ScalarType.STRING: {
      const chunk = utf8Encode(value)

      if (chunk.length === 0 && !emitDefault) return pos
      pos = writeVarint(out, pos, tag | WireType.LengthDelimited)
      pos = writeVarint(out, pos, chunk.length)
      out.set(chunk, pos)

      return pos + chunk.length
    }

    case ScalarType.BYTES: {
      const n = value ? value.byteLength : 0

      if (n === 0 && !emitDefault) return pos
      pos = writeVarint(out, pos, tag | WireType.LengthDelimited)
      pos = writeVarint(out, pos, n)
      out.set(value, pos)

      return pos + n
    }

    case ScalarType.BOOL:
      if (value === false && !emitDefault) return pos
      pos = writeVarint(out, pos, tag | WireType.Varint)
      out[pos++] = value ? 1 : 0

      return pos
    case ScalarType.INT32:
      if (value === 0 && !emitDefault) return pos
      pos = writeVarint(out, pos, tag | WireType.Varint)

      return writeInt32(out, pos, value)
    default:
      if (value === 0 && !emitDefault) return pos
      pos = writeVarint(out, pos, tag | WireType.Varint)

      return writeVarint(out, pos, value)
  }
}

function utf8Length(str: string): number {
  let n = 0

  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i)

    if (code < 0x80) n += 1
    else if (code < 0x800) n += 2
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
      const next = str.charCodeAt(i + 1)

      if (next >= 0xdc00 && next <= 0xdfff) {
        n += 4
        i++
      } else {
        n += 3
      }
    } else n += 3
  }

  return n
}

function lowerCamelCase(name: string): string {
  return name.replace(/_([a-z0-9])/g, (_, ch: string) => ch.toUpperCase())
}

export class MessageType<T extends object> {
  readonly typeName: string
  readonly fields: FieldInfo[]
  /** Built on first read: most types are never decoded in a given run. */
  private _byNo: Map<number, FieldInfo> | undefined
  private _sorted: FieldInfo[] | undefined

  constructor(typeName: string, fields: FieldInfo[]) {
    this.typeName = typeName
    // Explicit literal instead of `{ ...field, ... }`: the spread copies the
    // whole object through the generic path and was the bulk of the cost of
    // constructing the ~70 types a response bundle declares at module scope.
    this.fields = fields.map(field => ({
      no: field.no,
      name: field.name,
      kind: field.kind,
      T: field.T,
      repeat: field.repeat ?? RepeatType.NO,
      opt: field.opt ?? (field.kind === 'message' && !field.repeat),
      localName: field.localName ?? lowerCamelCase(field.name),
      _tag: (field.no << 3) >>> 0,
      _tagSize: varintSize((field.no << 3) >>> 0),
      _T: field._T
    }))
  }

  get byNo(): Map<number, FieldInfo> {
    if (!this._byNo) {
      const byNo = new Map<number, FieldInfo>()

      for (const field of this.fields) byNo.set(field.no, field)
      this._byNo = byNo
    }

    return this._byNo
  }

  get sorted(): FieldInfo[] {
    this._sorted ??= this.fields.slice().sort((a, b) => a.no - b.no)

    return this._sorted
  }

  create(value?: Partial<T>): T {
    const message: any = {}

    for (const field of this.fields) {
      const name = field.localName!

      if (field.repeat) {
        message[name] = []
      } else if (field.kind === 'message') {
        continue
      } else if (field.kind === 'enum') {
        message[name] = 0
      } else {
        message[name] = scalarDefault(field.T)
      }
    }

    if (value !== undefined) this.mergePartial(message, value)

    return message as T
  }

  mergePartial(target: any, source: any): void {
    for (const field of this.fields) {
      const name = field.localName!
      const value = source[name]

      if (value === undefined) continue

      if (field.repeat) {
        const arr: any[] = (target[name] = [])

        for (const item of value) {
          arr.push(
            field.kind === 'message' ? fieldType(field).create(item) : item
          )
        }
      } else if (field.kind === 'message') {
        const T = fieldType(field)

        target[name] =
          target[name] === undefined
            ? T.create(value)
            : (T.mergePartial(target[name], value), target[name])
      } else {
        target[name] = value
      }
    }
  }

  fromBinary(data: Uint8Array): T {
    if (data.length > MAX_BODY_BYTES) throw new LimitExceeded('body size')
    const reader = new BinaryReader(data)

    return this.internalBinaryRead(reader, reader.len)
  }

  toBinary(message: T): Uint8Array {
    const out = new Uint8Array(this.sizeOf(message))

    this.writeTo(message, out, 0)

    return out
  }

  sizeOf(message: any): number {
    let size = 0

    for (const field of this.sorted) {
      const value = message[field.localName!]

      if (value === undefined) continue

      if (field.kind === 'message') {
        const T = fieldType(field)
        const tag = field._tagSize!

        if (field.repeat) {
          for (const item of value) {
            const n = T.sizeOf(item)

            size += tag + varintSize(n) + n
          }
        } else {
          const n = T.sizeOf(value)

          size += tag + varintSize(n) + n
        }
      } else if (field.kind === 'enum') {
        const tag = field._tagSize!

        if (field.repeat) {
          for (const item of value) size += tag + varintSize(item | 0)
        } else if (value !== 0) {
          size += tag + varintSize(value | 0)
        }
      } else if (field.repeat) {
        for (const item of value)
          size += scalarSize(field.T, field._tagSize!, item, true)
      } else {
        size += scalarSize(field.T, field._tagSize!, value, false)
      }
    }

    const unknown: UnknownField[] | undefined = message[UNKNOWN]

    if (unknown) {
      for (const field of unknown) {
        size += tagSize(field.no) + field.data.length
      }
    }

    message[SIZE] = size

    return size
  }

  writeTo(message: any, out: Uint8Array, pos: number): number {
    for (const field of this.sorted) {
      const value = message[field.localName!]

      if (value === undefined) continue

      if (field.kind === 'message') {
        const T = fieldType(field)
        const tag = field._tag!

        if (field.repeat) {
          for (const item of value) {
            pos = writeVarint(out, pos, tag | WireType.LengthDelimited)
            const n = item[SIZE] ?? T.sizeOf(item)

            pos = writeVarint(out, pos, n)
            pos = T.writeTo(item, out, pos)
          }
        } else {
          pos = writeVarint(out, pos, tag | WireType.LengthDelimited)
          const n = value[SIZE] ?? T.sizeOf(value)

          pos = writeVarint(out, pos, n)
          pos = T.writeTo(value, out, pos)
        }
      } else if (field.kind === 'enum') {
        const tag = field._tag!

        if (field.repeat) {
          for (const item of value) {
            pos = writeVarint(out, pos, tag | WireType.Varint)
            pos = writeVarint(out, pos, item | 0)
          }
        } else if (value !== 0) {
          pos = writeVarint(out, pos, tag | WireType.Varint)
          pos = writeVarint(out, pos, value | 0)
        }
      } else if (field.repeat) {
        for (const item of value) {
          pos = writeScalarTo(out, pos, field.T, field._tag!, item, true)
        }
      } else {
        pos = writeScalarTo(out, pos, field.T, field._tag!, value, false)
      }
    }

    const unknown: UnknownField[] | undefined = message[UNKNOWN]

    if (unknown) {
      for (const field of unknown) {
        pos = writeTag(out, pos, field.no, field.wireType)
        out.set(field.data, pos)
        pos += field.data.length
      }
    }

    return pos
  }

  internalBinaryRead(reader: BinaryReader, length: number, target?: any): T {
    const message: any = target ?? this.create()
    const end = reader.pos + length

    if (end > reader.len) throw new RangeError('premature EOF')
    reader.enter()

    try {
      return this.readFields(reader, end, message)
    } finally {
      reader.leave()
    }
  }

  private readFields(reader: BinaryReader, end: number, message: any): T {
    while (reader.pos < end) {
      reader.countField()
      const tag = reader.uint32()
      const fieldNo = tag >>> 3
      const wireType = tag & 7
      const field = this.byNo.get(fieldNo)

      if (!field) {
        const raw = reader.skip(wireType)

        UnknownFieldHandler.onRead(
          this.typeName,
          message,
          fieldNo,
          wireType,
          raw
        )
        continue
      }

      const name = field.localName!

      if (field.kind === 'message') {
        const T = fieldType(field)
        const len = reader.uint32()

        if (field.repeat) {
          message[name].push(T.internalBinaryRead(reader, len))
        } else {
          message[name] = T.internalBinaryRead(reader, len, message[name])
        }
      } else if (field.kind === 'enum') {
        const value = reader.int32()

        if (field.repeat) message[name].push(value)
        else message[name] = value
      } else {
        if (
          field.repeat &&
          wireType === WireType.LengthDelimited &&
          field.T !== ScalarType.STRING &&
          field.T !== ScalarType.BYTES
        ) {
          const len = reader.uint32()
          const stop = reader.pos + len

          while (reader.pos < stop) {
            message[name].push(readScalar(reader, field.T))
          }
        } else {
          const value = readScalar(reader, field.T)

          if (field.repeat) message[name].push(value)
          else message[name] = value
        }
      }
    }

    return message as T
  }
}
