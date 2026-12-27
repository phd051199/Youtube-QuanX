export const MAX_BODY_BYTES = 8 << 20
export const MAX_FIELDS = 100_000
export const MAX_DEPTH = 48
export const MAX_UMP_FRAMES = 50_000
export const MAX_GZIP_BYTES = 8 << 20

/**
 * Raised when a hostile payload exceeds a cap. The UMP path treats it as
 * "leave the response alone" rather than "the key is bad".
 */
export class LimitExceeded extends Error {
  constructor(what: string) {
    super('limit: ' + what)
    this.name = 'LimitExceeded'
  }
}

export function isLimitExceeded(error: unknown): boolean {
  return error instanceof Error && error.name === 'LimitExceeded'
}
