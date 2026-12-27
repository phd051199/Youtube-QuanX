export type Node = Record<string, unknown>

/** Anything the walkers descend into: a JSON object or an array of them. */
export type Json = Node | Json[]

/** Drop in place, no allocation, so the caller can tell whether it changed. */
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

function isTraversable(value: unknown): value is Json {
  return (
    value != null && typeof value === 'object' && !ArrayBuffer.isView(value)
  )
}

/** Own enumerable keys, so prototype noise never leaks into the walk. */
export function ownKeys(node: Node): string[] {
  return Object.keys(node)
}

/** True only for a key the object itself enumerates, not one it inherits. */
export function isOwn(node: Node, key: string): boolean {
  return Object.prototype.propertyIsEnumerable.call(node, key)
}

/**
 * Depth-first walk over every object reachable from `root`; arrays are
 * traversed but never visited. Stops at the first truthy `visit`.
 */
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

    for (const key of ownKeys(item)) {
      const child = item[key]

      if (isTraversable(child)) stack.push(child)
    }
  }

  return false
}
