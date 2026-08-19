/** Stable failures owned by adaptive visual routing and delegation. */
export type VisionErrorCode =
  | 'VISION_INVALID_ASSET'
  | 'VISION_ASSET_FORBIDDEN'
  | 'VISION_URL_FORBIDDEN'
  | 'VISION_URL_NETWORK'
  | 'VISION_URL_TIMEOUT'
  | 'VISION_TOO_MANY_ASSETS'
  | 'VISION_MODEL_UNSUPPORTED'
  | 'VISION_STRUCTURE_INVALID'
  | 'VISION_CANCELLED'
  | 'VISION_TIMEOUT'
  | 'VISION_DURABILITY_FAILED'
  | 'VISION_UNAVAILABLE'

/** Error with a machine-readable code that remains useful outside DSH type packages. */
export class VisionError extends Error {
  readonly code: VisionErrorCode

  constructor(message: string, code: VisionErrorCode, options?: ErrorOptions) {
    super(message, options)
    this.name = 'VisionError'
    this.code = code
  }
}

/** Convert an aborted operation to one stable failure. */
export function visionAbort(signal: AbortSignal): VisionError {
  return new VisionError('visual operation was cancelled', 'VISION_CANCELLED', { cause: signal.reason })
}
