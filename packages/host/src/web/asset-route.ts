import { Buffer } from 'node:buffer'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { ResolvedConfig } from '../configuration/index.ts'
import { VisionError } from '../errors/vision-error.ts'
import type { Agent, HostContext, WebServer } from '../harness/contracts.ts'
import type { VisionAssetResolver } from '../assets/resolver.ts'
import type { TrackOperation } from '../tool/register.ts'
import type {
  VisionImageMediaType,
  VisionUploadImage,
  VisionUploadRequest,
} from '../protocol/types.ts'
import { ASSET_ROUTE } from '../protocol/constants.ts'

/** Register the same-origin browser carrier without introducing a Typert dependency. */
export function registerAssetRoute(
  ctx: HostContext & { readonly webServer: WebServer },
  config: ResolvedConfig,
  assets: VisionAssetResolver,
  track: TrackOperation,
): () => void {
  return ctx.webServer.register({
    kind: 'exact',
    path: ASSET_ROUTE,
    handler: async (req, res) => {
      try {
        assertSameOrigin(req)
        if (req.method === 'POST') {
          const request = parseUploadRequest(await readJsonBody(req, config.maxUploadBodyBytes))
          const agent = requireAgent(ctx, request.sessionId)
          const result = await track(requestSignal(req), signal => assets.upload(agent, request).then((value) => {
            signal.throwIfAborted()
            return value
          }))
          writeJson(res, 200, result)
          return
        }
        if (req.method === 'GET') {
          const url = new URL(req.url ?? ASSET_ROUTE, 'http://localhost')
          const sessionId = url.searchParams.get('sessionId')
          const assetId = url.searchParams.get('assetId')
          if (sessionId === null || assetId === null) {
            throw new HttpError(400, 'sessionId and assetId are required')
          }
          const agent = requireAgent(ctx, sessionId)
          const signal = requestSignal(req)
          const stored = await track(signal, operationSignal => assets.read(agent, assetId, operationSignal))
          res.writeHead(200, {
            'content-type': stored.attachment.mediaType,
            'content-length': String(stored.data.byteLength),
            'cache-control': 'private, no-store',
            'x-content-type-options': 'nosniff',
          })
          res.end(Buffer.from(stored.data))
          return
        }
        res.writeHead(405, { allow: 'GET, POST' })
        res.end()
      } catch (error: unknown) {
        if (res.headersSent) {
          res.destroy(error instanceof Error ? error : undefined)
          return
        }
        const status = error instanceof HttpError ? error.status : statusForVisionError(error)
        const message = error instanceof Error ? error.message : String(error)
        const code = error instanceof VisionError ? error.code : 'HTTP_ERROR'
        writeJson(res, status, { error: { code, message } })
      }
    },
  })
}

class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
    this.name = 'HttpError'
  }
}

function requireAgent(ctx: HostContext, sessionId: string): Agent {
  const agent = ctx.agents.get(sessionId)
  if (agent === undefined) throw new HttpError(404, 'Session is not live')
  return agent
}

function assertSameOrigin(req: IncomingMessage): void {
  const fetchSite = req.headers['sec-fetch-site']
  if (fetchSite !== undefined && fetchSite !== 'same-origin' && fetchSite !== 'none') {
    throw new HttpError(403, 'cross-origin asset requests are forbidden')
  }
  const origin = req.headers.origin
  if (origin === undefined) return
  const host = req.headers.host
  if (host === undefined) throw new HttpError(403, 'request Host is missing')
  let parsed: URL
  try {
    parsed = new URL(origin)
  } catch {
    throw new HttpError(403, 'request Origin is invalid')
  }
  if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.host !== host) {
    throw new HttpError(403, 'request Origin does not match Host')
  }
}

async function readJsonBody(req: IncomingMessage, maximum: number): Promise<unknown> {
  const contentType = req.headers['content-type']?.split(';', 1)[0]?.trim().toLowerCase()
  if (contentType !== 'application/json') throw new HttpError(415, 'content-type must be application/json')
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.byteLength
    if (size > maximum) {
      req.destroy()
      throw new HttpError(413, `upload request exceeds the ${maximum}-byte limit`)
    }
    chunks.push(buffer)
  }
  if (size === 0) throw new HttpError(400, 'request body is empty')
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown
  } catch {
    throw new HttpError(400, 'request body is not valid JSON')
  }
}

function parseUploadRequest(value: unknown): VisionUploadRequest {
  if (!isRecord(value) || typeof value.sessionId !== 'string' || !Array.isArray(value.images)) {
    throw new HttpError(400, 'upload requires sessionId and images')
  }
  const images = value.images.map(parseUploadImage)
  return { sessionId: value.sessionId, images }
}

function parseUploadImage(value: unknown): VisionUploadImage {
  if (!isRecord(value) || typeof value.data !== 'string' || !isImageMediaType(value.mediaType)) {
    throw new HttpError(400, 'each image requires base64 data and a supported mediaType')
  }
  if (value.name !== undefined && typeof value.name !== 'string') {
    throw new HttpError(400, 'image name must be a string')
  }
  return {
    data: value.data,
    mediaType: value.mediaType,
    ...(value.name === undefined ? {} : { name: value.name }),
  }
}

function requestSignal(req: IncomingMessage): AbortSignal {
  const controller = new AbortController()
  const abort = (): void => { controller.abort('browser request disconnected') }
  req.once('aborted', abort)
  req.once('close', () => {
    if (!req.complete) abort()
  })
  return controller.signal
}

function statusForVisionError(error: unknown): number {
  if (!(error instanceof VisionError)) return 500
  switch (error.code) {
    case 'VISION_INVALID_ASSET': return 400
    case 'VISION_ASSET_FORBIDDEN':
    case 'VISION_URL_FORBIDDEN': return 403
    case 'VISION_TOO_MANY_ASSETS': return 413
    case 'VISION_CANCELLED': return 499
    case 'VISION_URL_TIMEOUT':
    case 'VISION_TIMEOUT': return 504
    case 'VISION_URL_NETWORK': return 502
    default: return 500
  }
}

function writeJson(res: ServerResponse, status: number, value: unknown): void {
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': String(Buffer.byteLength(body)),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  })
  res.end(body)
}

function isImageMediaType(value: unknown): value is VisionImageMediaType {
  return value === 'image/png' || value === 'image/jpeg' || value === 'image/webp' || value === 'image/gif'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
