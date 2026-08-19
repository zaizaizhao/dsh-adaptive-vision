/** Browser/Host wire vocabulary and stable model-facing asset references. */

export { ASSET_ROUTE, VISION_ASSET_EVENT } from './constants.ts'
export {
  ASSET_ID_PATTERN,
  parseAssetReference,
  renderAssetReference,
  type AssetReference,
} from './asset-reference.ts'
export type {
  ImageAttachmentRef,
  VisionAssetEventData,
  VisionAssetInput,
  VisionAssetSource,
  VisionAssetTrace,
  VisionImageMediaType,
  VisionObservation,
  VisionRegion,
  VisionStructuredEvidence,
  VisionToolResult,
  VisionUploadedAsset,
  VisionUploadImage,
  VisionUploadRequest,
  VisionUploadResult,
} from './types.ts'
