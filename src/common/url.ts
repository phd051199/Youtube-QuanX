export function routePath(url: string): string {
  return url.split('?')[0].replace(/\/+$/, '')
}

export function routeSegment(path: string): string {
  const slash = path.lastIndexOf('/')

  return slash === -1 ? path : path.slice(slash + 1)
}
