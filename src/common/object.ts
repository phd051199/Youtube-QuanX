export type Node = Record<string, unknown>

/** Anything the walkers descend into: a JSON object or an array of them. */
export type Json = Node | Json[]

export function removeWhere<T>(
  items: T[],
  drop: (item: T) => boolean
): boolean {
  const length = items.length
  let write = 0

  for (let read = 0; read < length; read++) {
    const item = items[read]

    if (!drop(item)) {
      if (write !== read) items[write] = item
      write++
    }
  }

  if (write === length) return false
  items.length = write

  return true
}

export function isTraversable(value: unknown): value is Json {
  return (
    value != null && typeof value === 'object' && !ArrayBuffer.isView(value)
  )
}

export function walkObjects(
  root: unknown,
  visit: (item: Node) => boolean | void
): boolean {
  const stack: Json[] = isTraversable(root) ? [root] : []

  while (stack.length > 0) {
    const item = stack.pop()!

    if (Array.isArray(item)) {
      for (let i = item.length - 1; i >= 0; i--) {
        const child: unknown = item[i]

        if (isTraversable(child)) stack.push(child)
      }

      continue
    }

    if (visit(item)) return true

    for (const key in item) {
      if (!Object.prototype.hasOwnProperty.call(item, key)) continue
      const child = item[key]

      if (isTraversable(child)) stack.push(child)
    }
  }

  return false
}

export function walk(
  obj: unknown,
  key: string,
  visit: (parent: Node) => boolean | void
): boolean {
  return walkObjects(obj, item => {
    if (Object.prototype.propertyIsEnumerable.call(item, key)) {
      return visit(item)
    }

    return false
  })
}
