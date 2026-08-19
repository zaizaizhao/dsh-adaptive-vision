/** Shared Host/browser data vocabulary. */

export type VisionImageMediaType = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'

/** Durable Harness image reference. */
export interface ImageAttachmentRef {
  readonly attachmentId: string
  readonly mediaType: VisionImageMediaType
  readonly bytes: number
  readonly width: number
  readonly height: number
  readonly name?: string
}

/** Auditable origin of one Session-authorized visual asset. */
export type VisionAssetSource =
  | { readonly kind: 'upload'; readonly name?: string }
  | { readonly kind: 'path'; readonly path: string }
  | { readonly kind: 'url'; readonly origin: string; readonly pathname: string }

/** Durable authorization recorded before a prompt may use an asset id. */
export interface VisionAssetEventData {
  readonly assetId: string
  readonly attachment: ImageAttachmentRef
  readonly source: VisionAssetSource
}

/** One browser image inside an atomic upload request. */
export interface VisionUploadImage {
  readonly data: string
  readonly mediaType: VisionImageMediaType
  readonly name?: string
}

/** Browser-to-Host upload request. API credentials never cross this interface. */
export interface VisionUploadRequest {
  readonly sessionId: string
  readonly images: readonly VisionUploadImage[]
}

/** Durable receipt for one admitted image. */
export interface VisionUploadedAsset {
  readonly assetId: string
  readonly mediaType: VisionImageMediaType
  readonly bytes: number
  readonly width: number
  readonly height: number
  readonly name?: string
}

/** Result returned to the intake adapter before it submits text parts. */
export interface VisionUploadResult {
  readonly toolName: string
  readonly assets: readonly VisionUploadedAsset[]
}

/** Model-facing selector accepted by the visual Tool. */
export type VisionAssetInput =
  | { readonly asset_id: string }
  | { readonly file_path: string }
  | { readonly url: string }

/** Optional intrinsic-pixel rectangle. */
export interface VisionRegion {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface VisionObservation {
  readonly region: string
  readonly fact: string
}

/** Structured child result, intentionally separating evidence and uncertainty. */
export interface VisionStructuredEvidence {
  readonly answer: string
  readonly ocr: string
  readonly observations: readonly VisionObservation[]
  readonly uncertainty: readonly string[]
}

/** Host-owned asset provenance returned beside child evidence. */
export interface VisionAssetTrace {
  readonly assetId: string
  readonly mediaType: VisionImageMediaType
  readonly bytes: number
  readonly width: number
  readonly height: number
}

/** Canonical foreground Tool result. */
export interface VisionToolResult {
  readonly childSessionId: string
  readonly evidence: VisionStructuredEvidence & {
    readonly assets: readonly VisionAssetTrace[]
    readonly provider: string
    readonly model: string
    readonly cached: boolean
    readonly warnings: readonly string[]
  }
}
