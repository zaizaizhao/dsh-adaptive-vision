/** Runtime guards for values read from Session events and Host HTTP responses. */

import type {
  ImageAttachmentRef,
  VisionAssetEventData,
  VisionImageMediaType,
} from 'dsh-adaptive-vision-host/protocol'

/** Test whether an unknown value is a supported image media type. */
export function isImageMediaType(value: unknown): value is VisionImageMediaType {
  return value === 'image/png' || value === 'image/jpeg' || value === 'image/webp' || value === 'image/gif'
}

/** Test whether an unknown value is a durable Harness image reference. */
export function isAttachment(value: unknown): value is ImageAttachmentRef {
  return isRecord(value)
    && typeof value.attachmentId === 'string'
    && isImageMediaType(value.mediaType)
    && Number.isSafeInteger(value.bytes)
    && Number.isSafeInteger(value.width)
    && Number.isSafeInteger(value.height)
}

/** Test whether an unknown Session payload authorizes one visual asset. */
export function isAssetEventData(value: unknown): value is VisionAssetEventData {
  return isRecord(value)
    && typeof value.assetId === 'string'
    && isAttachment(value.attachment)
    && isRecord(value.source)
}

/** Narrow an unknown JSON value to an object. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
