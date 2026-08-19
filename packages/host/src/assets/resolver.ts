import { Buffer } from 'node:buffer'
import { createHash } from 'node:crypto'
import { basename, relative } from 'node:path'
import type { ResolvedConfig } from '../configuration/index.ts'
import { VisionError } from '../errors/vision-error.ts'
import type {
  Agent,
  HostContext,
  SaveImageAttachment,
  Session,
} from '../harness/contracts.ts'
import type {
  ImageAttachmentRef,
  VisionAssetEventData,
  VisionAssetInput,
  VisionAssetSource,
  VisionAssetTrace,
  VisionImageMediaType,
  VisionUploadImage,
  VisionUploadRequest,
  VisionUploadResult,
} from '../protocol/types.ts'
import { VISION_ASSET_EVENT } from '../protocol/constants.ts'
import { downloadRemoteImage } from './remote-image.ts'

export interface ResolvedVisionAsset {
  readonly assetId: string
  readonly attachment: ImageAttachmentRef
}

interface PendingImage {
  readonly input: SaveImageAttachment
  readonly source: VisionAssetSource
}

interface PendingRecord {
  readonly ref: ImageAttachmentRef
  readonly source: VisionAssetSource
}

export function assetIdFor(ref: ImageAttachmentRef): string {
  return `vision:${ref.attachmentId}`
}

export function traceFor(asset: ResolvedVisionAsset): VisionAssetTrace {
  return Object.freeze({
    assetId: asset.assetId,
    mediaType: asset.attachment.mediaType,
    bytes: asset.attachment.bytes,
    width: asset.attachment.width,
    height: asset.attachment.height,
  })
}

/** Host-side image admission and per-Session authorization owner. */
export class VisionAssetResolver {
  constructor(private readonly ctx: HostContext, private readonly config: ResolvedConfig) {}

  async upload(agent: Agent, request: VisionUploadRequest): Promise<VisionUploadResult> {
    if (request.sessionId !== String(agent.session.id)) {
      throw new VisionError('upload Session does not match the live Agent', 'VISION_ASSET_FORBIDDEN')
    }
    const limits = this.ctx.attachments.imageLimits
    if (request.images.length === 0 || request.images.length > limits.maxImagesPerMessage) {
      throw new VisionError(`images must contain 1-${limits.maxImagesPerMessage} items`, 'VISION_TOO_MANY_ASSETS')
    }
    const pending = request.images.map(image => this.uploadInput(image))
    assertUniquePendingContent(pending, 'uploaded images')
    assertAggregateBytes(pending.map(item => item.input.data.byteLength), limits.maxMessageImageBytes)
    await Promise.all(pending.map(item => this.ctx.attachments.validateImage(item.input)))
    const records: PendingRecord[] = []
    for (const item of pending) {
      records.push({ ref: await this.ctx.attachments.saveImage(item.input), source: item.source })
    }
    assertUniqueAssetIds(records.map(item => assetIdFor(item.ref)), 'uploaded images')
    const assets = await this.recordMany(agent.session, records)
    return Object.freeze({
      toolName: this.config.toolName,
      assets: Object.freeze(assets.map(asset => Object.freeze({
        assetId: asset.assetId,
        mediaType: asset.attachment.mediaType,
        bytes: asset.attachment.bytes,
        width: asset.attachment.width,
        height: asset.attachment.height,
        ...(asset.attachment.name === undefined ? {} : { name: asset.attachment.name }),
      }))),
    })
  }

  async read(agent: Agent, assetId: string, signal: AbortSignal): Promise<{
    readonly data: Uint8Array
    readonly attachment: ImageAttachmentRef
  }> {
    const authorization = this.authorization(agent.session, assetId)
    const stored = await this.ctx.attachments.readImage(authorization.attachment, signal)
    signal.throwIfAborted()
    return { data: stored.data, attachment: authorization.attachment }
  }

  async resolve(
    agent: Agent,
    inputs: readonly VisionAssetInput[],
    signal: AbortSignal,
  ): Promise<ResolvedVisionAsset[]> {
    const limits = this.ctx.attachments.imageLimits
    if (inputs.length === 0 || inputs.length > limits.maxImagesPerMessage) {
      throw new VisionError(`assets must contain 1-${limits.maxImagesPerMessage} images`, 'VISION_TOO_MANY_ASSETS')
    }
    const resolved: Array<ResolvedVisionAsset | PendingImage> = []
    for (const input of inputs) {
      signal.throwIfAborted()
      if ('asset_id' in input) resolved.push(this.authorized(agent.session, input.asset_id))
      else if ('file_path' in input) resolved.push(await this.readPath(agent, input.file_path, signal))
      else resolved.push(await this.readUrl(input.url, signal))
    }
    assertAggregateBytes(
      resolved.map(item => 'attachment' in item ? item.attachment.bytes : item.input.data.byteLength),
      limits.maxMessageImageBytes,
    )
    const pending = resolved.filter((item): item is PendingImage => !('attachment' in item))
    assertUniquePendingContent(pending, 'assets')
    await Promise.all(pending.map(item => this.ctx.attachments.validateImage(item.input)))
    const provisional: Array<ResolvedVisionAsset | PendingRecord> = []
    for (const item of resolved) {
      if ('attachment' in item) provisional.push(item)
      else provisional.push({ ref: await this.ctx.attachments.saveImage(item.input), source: item.source })
    }
    const ids = provisional.map(item => 'attachment' in item ? item.assetId : assetIdFor(item.ref))
    assertUniqueAssetIds(ids, 'assets')
    const recorded = await this.recordMany(
      agent.session,
      provisional.filter((item): item is PendingRecord => !('attachment' in item)),
    )
    let recordedIndex = 0
    return provisional.map((item): ResolvedVisionAsset => {
      if ('attachment' in item) return item
      const asset = recorded[recordedIndex++]
      if (asset === undefined) throw new Error('adaptive vision omitted a pending asset checkpoint')
      return asset
    })
  }

  findAuthorization(session: Session, raw: string): VisionAssetEventData | undefined {
    for (let index = session.events.length - 1; index >= 0; index -= 1) {
      const event = session.events[index]
      if (event?.type !== VISION_ASSET_EVENT || !isVisionAssetEventData(event.data)) continue
      if (event.data.assetId === raw) return event.data
    }
    return undefined
  }

  private uploadInput(image: VisionUploadImage): PendingImage {
    const data = this.decodeUpload(image.data)
    const name = sanitizeName(image.name)
    return {
      input: { data, mediaType: image.mediaType, ...(name === undefined ? {} : { name }) },
      source: { kind: 'upload', ...(name === undefined ? {} : { name }) },
    }
  }

  private decodeUpload(data: string): Uint8Array {
    const limits = this.ctx.attachments.imageLimits
    const maxBytes = Math.min(limits.maxImageBytes, limits.maxMessageImageBytes)
    const maxBase64 = Math.ceil(maxBytes / 3) * 4
    if (data.length === 0 || data.length > maxBase64 || data.length % 4 !== 0
      || !/^[A-Za-z0-9+/]*={0,2}$/.test(data)) {
      throw new VisionError('uploaded image data is not canonical bounded base64', 'VISION_INVALID_ASSET')
    }
    const decoded = Buffer.from(data, 'base64')
    if (decoded.byteLength > maxBytes || decoded.toString('base64') !== data) {
      throw new VisionError('uploaded image data is not canonical bounded base64', 'VISION_INVALID_ASSET')
    }
    return new Uint8Array(decoded.buffer, decoded.byteOffset, decoded.byteLength)
  }

  private authorized(session: Session, raw: string): ResolvedVisionAsset {
    const event = this.authorization(session, raw)
    return { assetId: event.assetId, attachment: event.attachment }
  }

  private authorization(session: Session, raw: string): VisionAssetEventData {
    const found = this.findAuthorization(session, raw)
    if (found === undefined) {
      throw new VisionError(`visual asset ${JSON.stringify(raw)} is not authorized for this Session`, 'VISION_ASSET_FORBIDDEN')
    }
    return found
  }

  private async readPath(agent: Agent, path: string, signal: AbortSignal): Promise<PendingImage> {
    if (path.trim().length === 0) throw new VisionError('file_path must be non-empty', 'VISION_INVALID_ASSET')
    const cwd = agent.session.header.cwd
    if (cwd === undefined) throw new VisionError('file_path requires a Session workspace', 'VISION_ASSET_FORBIDDEN')
    const fs = agent.ctx.get('fs')
    if (fs === undefined) throw new VisionError('file_path requires the Agent filesystem service', 'VISION_UNAVAILABLE')
    const pathInfo = await fs.lstat(path, { cwd }, signal)
    if (pathInfo === undefined) throw new VisionError(`visual file ${JSON.stringify(path)} was not found`, 'VISION_INVALID_ASSET')
    if (pathInfo.type === 'symlink') throw new VisionError('visual file paths must not be symbolic links', 'VISION_ASSET_FORBIDDEN')
    const [root, target] = await Promise.all([
      fs.resolve(cwd, { signal }),
      fs.resolve(path, { cwd, signal }),
    ])
    if (!fs.contains(root, target)) {
      throw new VisionError('visual file path resolves outside the Session workspace', 'VISION_ASSET_FORBIDDEN')
    }
    const info = await fs.stat(target, signal)
    if (info?.type !== 'file') throw new VisionError('visual file path is not a regular file', 'VISION_INVALID_ASSET')
    const limits = this.ctx.attachments.imageLimits
    const maxBytes = Math.min(limits.maxImageBytes, limits.maxMessageImageBytes)
    const data = await fs.readBytes(target, signal, maxBytes)
    const mediaType = detectImageMediaType(data)
    const displayPath = relative(fs.processPath(root), fs.processPath(target)).split('\\').join('/')
    const name = sanitizeName(basename(path))
    return {
      input: { data, mediaType, ...(name === undefined ? {} : { name }) },
      source: { kind: 'path', path: displayPath },
    }
  }

  private async readUrl(raw: string, signal: AbortSignal): Promise<PendingImage> {
    const limits = this.ctx.attachments.imageLimits
    const maxBytes = Math.min(limits.maxImageBytes, limits.maxMessageImageBytes)
    const downloaded = await downloadRemoteImage(raw, this.config, maxBytes, signal)
    const name = sanitizeName(basename(downloaded.finalUrl.pathname))
    return {
      input: {
        data: downloaded.data,
        mediaType: detectImageMediaType(downloaded.data),
        ...(name === undefined ? {} : { name }),
      },
      source: {
        kind: 'url',
        origin: downloaded.finalUrl.origin,
        pathname: downloaded.finalUrl.pathname,
      },
    }
  }

  private async recordMany(session: Session, records: readonly PendingRecord[]): Promise<ResolvedVisionAsset[]> {
    let appended = false
    const output = records.map(({ ref, source }): ResolvedVisionAsset => {
      const assetId = assetIdFor(ref)
      const existing = this.findAuthorization(session, assetId)
      if (existing !== undefined) return { assetId, attachment: existing.attachment }
      session.append(VISION_ASSET_EVENT, { assetId, attachment: ref, source } satisfies VisionAssetEventData)
      appended = true
      return { assetId, attachment: ref }
    })
    if (appended && !(await this.ctx.sessions.flush(session))) {
      throw new VisionError('no Session durability listener accepted the visual asset checkpoint', 'VISION_DURABILITY_FAILED')
    }
    return output
  }
}

function assertAggregateBytes(sizes: readonly number[], maximum: number): void {
  const total = sizes.reduce((sum, value) => sum + value, 0)
  if (total > maximum) {
    throw new VisionError(`visual asset batch exceeds the ${maximum}-byte aggregate limit`, 'VISION_TOO_MANY_ASSETS')
  }
}

function assertUniquePendingContent(pending: readonly PendingImage[], label: string): void {
  const digests = pending.map(item => createHash('sha256').update(item.input.data).digest('hex'))
  if (new Set(digests).size !== digests.length) {
    throw new VisionError(`${label} must not contain duplicate image content`, 'VISION_INVALID_ASSET')
  }
}

function assertUniqueAssetIds(ids: readonly string[], label: string): void {
  if (new Set(ids).size !== ids.length) {
    throw new VisionError(`${label} must not contain duplicate image content`, 'VISION_INVALID_ASSET')
  }
}

export function detectImageMediaType(data: Uint8Array): VisionImageMediaType {
  if (data.length >= 8
    && data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47
    && data[4] === 0x0d && data[5] === 0x0a && data[6] === 0x1a && data[7] === 0x0a) return 'image/png'
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg'
  const ascii = (start: number, length: number): string => Buffer.from(data.subarray(start, start + length)).toString('ascii')
  if (data.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return 'image/webp'
  if (data.length >= 6 && (ascii(0, 6) === 'GIF87a' || ascii(0, 6) === 'GIF89a')) return 'image/gif'
  throw new VisionError('visual asset bytes are not PNG, JPEG, WebP, or GIF', 'VISION_INVALID_ASSET')
}

export function sanitizeName(value: string | undefined): string | undefined {
  if (value === undefined) return undefined
  const name = value.split(/[\\/]/).at(-1)?.trim()
  if (name === undefined || name.length === 0) return undefined
  return name.slice(0, 255)
}

function isVisionAssetEventData(value: unknown): value is VisionAssetEventData {
  if (!isRecord(value) || typeof value.assetId !== 'string' || !isRecord(value.attachment) || !isRecord(value.source)) {
    return false
  }
  const attachment = value.attachment
  const source = value.source
  return typeof attachment.attachmentId === 'string'
    && isImageMediaType(attachment.mediaType)
    && Number.isSafeInteger(attachment.bytes)
    && Number.isSafeInteger(attachment.width)
    && Number.isSafeInteger(attachment.height)
    && typeof source.kind === 'string'
}

function isImageMediaType(value: unknown): value is VisionImageMediaType {
  return value === 'image/png' || value === 'image/jpeg' || value === 'image/webp' || value === 'image/gif'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
