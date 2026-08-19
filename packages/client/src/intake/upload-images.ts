/** Browser image admission through the Host-owned same-origin asset route. */

import type {
  ConversationImageIntakeRequest,
  ConversationTextPromptPart,
} from '@deepseek-ai/dsh-client-ui-conversation/client'
import {
  ASSET_ROUTE,
  renderAssetReference,
  type VisionImageMediaType,
  type VisionUploadImage,
  type VisionUploadResult,
} from 'dsh-adaptive-vision-host/protocol'
import { isImageMediaType, isRecord } from '../protocol/guards.ts'

/** Upload one intake batch atomically and return replayable text prompt parts. */
export async function uploadImages(
  request: ConversationImageIntakeRequest,
): Promise<readonly ConversationTextPromptPart[]> {
  request.signal.throwIfAborted()
  if (request.files.length === 0) return []
  const images: VisionUploadImage[] = []
  for (const file of request.files) {
    request.signal.throwIfAborted()
    images.push({
      data: bytesToBase64(new Uint8Array(await file.arrayBuffer())),
      mediaType: imageMediaType(file.type),
      ...(file.name === '' ? {} : { name: file.name }),
    })
  }
  const response = await fetch(ASSET_ROUTE, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sessionId: request.sessionId, images }),
    signal: request.signal,
  })
  const body = await parseJsonResponse(response)
  if (!response.ok) throw responseError(response, body)
  const result = parseUploadResult(body)
  if (result.assets.length !== request.files.length) {
    throw new Error(`adaptive vision returned ${result.assets.length} assets for ${request.files.length} files`)
  }
  return result.assets.map(asset => ({
    type: 'text',
    text: renderAssetReference(result.toolName, asset.assetId),
  }))
}

async function parseJsonResponse(response: Response): Promise<unknown> {
  try {
    return await response.json() as unknown
  } catch {
    throw new Error(`adaptive vision Host returned non-JSON HTTP ${response.status}`)
  }
}

function responseError(response: Response, body: unknown): Error {
  if (isRecord(body) && isRecord(body.error) && typeof body.error.message === 'string') {
    return new Error(`adaptive vision upload failed (${response.status}): ${body.error.message}`)
  }
  return new Error(`adaptive vision upload failed with HTTP ${response.status}`)
}

function parseUploadResult(value: unknown): VisionUploadResult {
  if (!isRecord(value) || typeof value.toolName !== 'string' || !Array.isArray(value.assets)) {
    throw new Error('adaptive vision upload returned an invalid receipt')
  }
  const assets = value.assets.map((asset) => {
    if (!isRecord(asset) || typeof asset.assetId !== 'string' || !isImageMediaType(asset.mediaType)
      || !Number.isSafeInteger(asset.bytes) || !Number.isSafeInteger(asset.width) || !Number.isSafeInteger(asset.height)) {
      throw new Error('adaptive vision upload returned an invalid asset')
    }
    return {
      assetId: asset.assetId,
      mediaType: asset.mediaType,
      bytes: asset.bytes as number,
      width: asset.width as number,
      height: asset.height as number,
      ...(typeof asset.name === 'string' ? { name: asset.name } : {}),
    }
  })
  return { toolName: value.toolName, assets }
}

function imageMediaType(value: string): VisionImageMediaType {
  if (isImageMediaType(value)) return value
  throw new Error(`adaptive vision does not accept browser image type ${JSON.stringify(value)}`)
}

function bytesToBase64(data: Uint8Array): string {
  let binary = ''
  const chunkSize = 0x8000
  for (let offset = 0; offset < data.length; offset += chunkSize) {
    binary += String.fromCharCode(...data.subarray(offset, offset + chunkSize))
  }
  return btoa(binary)
}
