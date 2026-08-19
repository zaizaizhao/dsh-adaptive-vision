import type { ResolvedConfig } from '../configuration/index.ts'
import { VisionError } from '../errors/vision-error.ts'
import type { HostContext, ToolDefinition } from '../harness/contracts.ts'
import type { VisionAssetResolver } from '../assets/resolver.ts'
import type { VisionRunner } from '../execution/runner.ts'
import type { VisionAssetInput, VisionRegion, VisionToolResult } from '../protocol/types.ts'

export type TrackOperation = <T>(
  signal: AbortSignal,
  operation: (signal: AbortSignal) => Promise<T>,
) => Promise<T>

const TOOL_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    childSessionId: { type: 'string' },
    evidence: {
      type: 'object',
      additionalProperties: false,
      properties: {
        answer: { type: 'string' },
        ocr: { type: 'string' },
        observations: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: { region: { type: 'string' }, fact: { type: 'string' } },
            required: ['region', 'fact'],
          },
        },
        uncertainty: { type: 'array', items: { type: 'string' } },
        assets: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              assetId: { type: 'string' },
              mediaType: { type: 'string', enum: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] },
              bytes: { type: 'integer' },
              width: { type: 'integer' },
              height: { type: 'integer' },
            },
            required: ['assetId', 'mediaType', 'bytes', 'width', 'height'],
          },
        },
        provider: { type: 'string' },
        model: { type: 'string' },
        cached: { type: 'boolean' },
        warnings: { type: 'array', items: { type: 'string' } },
      },
      required: [
        'answer', 'ocr', 'observations', 'uncertainty', 'assets',
        'provider', 'model', 'cached', 'warnings',
      ],
    },
  },
  required: ['childSessionId', 'evidence'],
} as const

/** Register the generic visual-evidence Tool used only by non-native parent routes. */
export function registerVisionTool(
  ctx: HostContext,
  config: ResolvedConfig,
  assets: VisionAssetResolver,
  runner: VisionRunner,
  track: TrackOperation,
): () => void {
  const definition: ToolDefinition = {
    name: config.toolName,
    description:
      'Analyze one or more images through an isolated visual-evidence subagent. Use this when a message contains an adaptive-vision asset_id or when visual evidence is available only as a workspace path or explicitly allowed HTTPS URL. Never infer image content from filenames or surrounding prose. Return exact OCR, region-linked observations, and uncertainty.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        question: {
          type: 'string',
          description: 'Specific visual question, including any OCR or evidence requirements.',
        },
        assets: {
          type: 'array',
          minItems: 1,
          description: 'Images; each item contains exactly one of asset_id, file_path, or url.',
          items: {
            oneOf: [
              {
                type: 'object',
                additionalProperties: false,
                properties: { asset_id: { type: 'string' } },
                required: ['asset_id'],
              },
              {
                type: 'object',
                additionalProperties: false,
                properties: { file_path: { type: 'string' } },
                required: ['file_path'],
              },
              {
                type: 'object',
                additionalProperties: false,
                properties: { url: { type: 'string' } },
                required: ['url'],
              },
            ],
          },
        },
        region: {
          type: 'object',
          additionalProperties: false,
          description: 'Optional intrinsic-pixel rectangle, valid with exactly one image.',
          properties: {
            x: { type: 'integer' },
            y: { type: 'integer' },
            width: { type: 'integer' },
            height: { type: 'integer' },
          },
          required: ['x', 'y', 'width', 'height'],
        },
      },
      required: ['question', 'assets'],
    },
    output: {
      schema: TOOL_OUTPUT_SCHEMA,
      render: (_args, value) => [{ type: 'text', text: renderVisionResult(value as VisionToolResult) }],
    },
    timeoutMs: config.executionTimeoutMs,
    isConcurrencySafe: () => true,
    presentCall: (args) => {
      const assetInputs = Array.isArray(args.assets) ? args.assets : []
      const locations = assetInputs.flatMap((input) => {
        if (!isRecord(input) || typeof input.file_path !== 'string') return []
        return [{ path: input.file_path }]
      })
      return {
        card: 'generic',
        title: `Analyze ${assetInputs.length} image${assetInputs.length === 1 ? '' : 's'}`,
        kind: 'read',
        rawInput: args,
        ...(locations.length === 0 ? {} : { locations }),
      }
    },
    execute: async (rawArgs, exec) => {
      const parent = exec.agent
      if (parent === undefined) throw new VisionError('visual analysis requires a calling Agent', 'VISION_UNAVAILABLE')
      const args = parseToolArgs(rawArgs)
      const resolved = await track(exec.signal, signal => assets.resolve(parent, args.assets, signal))
      return track(exec.signal, signal => runner.analyze(parent, resolved, args.question, args.region, signal))
    },
  }
  return ctx.tools.register(definition)
}

interface ParsedToolArgs {
  readonly question: string
  readonly assets: VisionAssetInput[]
  readonly region?: VisionRegion
}

function parseToolArgs(value: unknown): ParsedToolArgs {
  if (!isRecord(value) || typeof value.question !== 'string' || !Array.isArray(value.assets)) {
    throw new VisionError('visual Tool requires string question and assets array', 'VISION_INVALID_ASSET')
  }
  const assets = value.assets.map(parseAssetInput)
  const region = value.region === undefined ? undefined : parseRegion(value.region)
  return { question: value.question, assets, ...(region === undefined ? {} : { region }) }
}

function parseAssetInput(value: unknown): VisionAssetInput {
  if (!isRecord(value)) throw new VisionError('each visual asset must be an object', 'VISION_INVALID_ASSET')
  const selectors = ['asset_id', 'file_path', 'url'].filter(key => typeof value[key] === 'string')
  if (selectors.length !== 1 || Object.keys(value).length !== 1) {
    throw new VisionError('each visual asset must contain exactly one selector', 'VISION_INVALID_ASSET')
  }
  const key = selectors[0]
  if (key === 'asset_id') return { asset_id: value.asset_id as string }
  if (key === 'file_path') return { file_path: value.file_path as string }
  return { url: value.url as string }
}

function parseRegion(value: unknown): VisionRegion {
  if (!isRecord(value)) throw new VisionError('region must be an object', 'VISION_INVALID_ASSET')
  const { x, y, width, height } = value
  if (![x, y, width, height].every(Number.isSafeInteger)) {
    throw new VisionError('region fields must be safe integers', 'VISION_INVALID_ASSET')
  }
  return { x: x as number, y: y as number, width: width as number, height: height as number }
}

function renderVisionResult(result: VisionToolResult): string {
  const observations = result.evidence.observations
    .map(item => `- ${item.region}: ${item.fact}`)
    .join('\n')
  const uncertainty = result.evidence.uncertainty.length === 0
    ? '- none reported'
    : result.evidence.uncertainty.map(item => `- ${item}`).join('\n')
  return [
    `Answer: ${result.evidence.answer}`,
    `OCR: ${result.evidence.ocr || '(none)'}`,
    `Observations:\n${observations || '- none'}`,
    `Uncertainty:\n${uncertainty}`,
    `Visual route: ${result.evidence.provider}/${result.evidence.model}`,
  ].join('\n\n')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
