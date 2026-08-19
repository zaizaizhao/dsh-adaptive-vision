import { isIP } from 'node:net'
import s from '@deepseek-ai/schemastery'

const MAX_TIMER_DELAY_MS = 2_147_483_647

/** Non-secret deployment options. LLM credentials remain owned by Harness. */
export interface Config {
  /** Existing Harness LLM provider used only by the visual child. */
  readonly visionProvider?: string
  /** Existing Harness model id used only by the visual child. */
  readonly visionModel?: string
  /** Harness subagent provider used for the isolated visual child. */
  readonly subagentProvider?: string
  /** Model-facing tool name exposed to text-only parents. */
  readonly toolName?: string
  /** Maximum visual-child response tokens. */
  readonly maxTokens?: number
  /** Absolute child delegation-depth cap. */
  readonly maxDepth?: number
  /** Maximum simultaneous visual-child executions. */
  readonly maxConcurrency?: number
  /** Maximum process-local completed-result cache entries. */
  readonly cacheMaxEntries?: number
  /** Maximum UTF-8 bytes in one visual question. */
  readonly maxQuestionBytes?: number
  /** Complete visual-child execution deadline. */
  readonly executionTimeoutMs?: number
  /** Whether image-capable parent models receive native image blocks. */
  readonly nativePassthrough?: boolean
  /** Exact HTTPS origins from which Tool URL inputs may be downloaded. */
  readonly allowedUrlOrigins?: string[]
  /** Per-download deadline. */
  readonly urlTimeoutMs?: number
  /** Maximum followed redirects; every destination is revalidated. */
  readonly maxRedirects?: number
  /** Maximum URL string length. */
  readonly maxUrlLength?: number
  /** Maximum JSON request body accepted by the browser upload route. */
  readonly maxUploadBodyBytes?: number
}

/** Loader-visible configuration schema. It deliberately has no credential fields. */
export const Config: s<Config> = s.object({
  visionProvider: s.string(),
  visionModel: s.string(),
  subagentProvider: s.string().default('spawn'),
  toolName: s.string().default('analyze_visual_asset'),
  maxTokens: s.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER).default(4096),
  maxDepth: s.natural().max(Number.MAX_SAFE_INTEGER).default(1),
  maxConcurrency: s.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER).default(1),
  cacheMaxEntries: s.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER).default(256),
  maxQuestionBytes: s.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER).default(16 * 1024),
  executionTimeoutMs: s.number().step(1).min(1).max(MAX_TIMER_DELAY_MS).default(120_000),
  nativePassthrough: s.boolean().default(true),
  allowedUrlOrigins: s.array(s.string()).default([]),
  urlTimeoutMs: s.number().step(1).min(1).max(MAX_TIMER_DELAY_MS).default(20_000),
  maxRedirects: s.natural().max(20).default(3),
  maxUrlLength: s.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER).default(4096),
  maxUploadBodyBytes: s.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER).default(40 * 1024 * 1024),
})

/** Fully materialized policy used by runtime code. */
export interface ResolvedConfig {
  readonly visionProvider: string
  readonly visionModel: string
  readonly subagentProvider: string
  readonly toolName: string
  readonly maxTokens: number
  readonly maxDepth: number
  readonly maxConcurrency: number
  readonly cacheMaxEntries: number
  readonly maxQuestionBytes: number
  readonly executionTimeoutMs: number
  readonly nativePassthrough: boolean
  readonly allowedUrlOrigins: readonly string[]
  readonly urlTimeoutMs: number
  readonly maxRedirects: number
  readonly maxUrlLength: number
  readonly maxUploadBodyBytes: number
}

const DEFAULTS = Object.freeze({
  subagentProvider: 'spawn',
  toolName: 'analyze_visual_asset',
  maxTokens: 4096,
  maxDepth: 1,
  maxConcurrency: 1,
  cacheMaxEntries: 256,
  maxQuestionBytes: 16 * 1024,
  executionTimeoutMs: 120_000,
  nativePassthrough: true,
  allowedUrlOrigins: Object.freeze([] as string[]),
  urlTimeoutMs: 20_000,
  maxRedirects: 3,
  maxUrlLength: 4096,
  maxUploadBodyBytes: 40 * 1024 * 1024,
})

const CONFIG_KEYS = new Set<keyof Config>([
  'visionProvider',
  'visionModel',
  'subagentProvider',
  'toolName',
  'maxTokens',
  'maxDepth',
  'maxConcurrency',
  'cacheMaxEntries',
  'maxQuestionBytes',
  'executionTimeoutMs',
  'nativePassthrough',
  'allowedUrlOrigins',
  'urlTimeoutMs',
  'maxRedirects',
  'maxUrlLength',
  'maxUploadBodyBytes',
])

/** Validate direct apply calls and normalize exact HTTPS origins. */
export function resolveConfig(config: Config): ResolvedConfig {
  const unknown = Object.keys(config).filter(key => !CONFIG_KEYS.has(key as keyof Config))
  if (unknown.length > 0) {
    throw new TypeError(`adaptive-vision: unknown configuration field(s): ${unknown.join(', ')}`)
  }
  const strings = {
    visionProvider: config.visionProvider,
    visionModel: config.visionModel,
    subagentProvider: config.subagentProvider ?? DEFAULTS.subagentProvider,
    toolName: config.toolName ?? DEFAULTS.toolName,
  }
  for (const [name, value] of Object.entries(strings)) {
    if (typeof value !== 'string' || value.trim().length === 0) {
      throw new TypeError(
        name === 'visionProvider' || name === 'visionModel'
          ? `adaptive-vision: ${name} is required; reference an existing Harness model route`
          : `adaptive-vision: ${name} must be a non-empty string`,
      )
    }
  }
  const positive = {
    maxTokens: config.maxTokens ?? DEFAULTS.maxTokens,
    maxConcurrency: config.maxConcurrency ?? DEFAULTS.maxConcurrency,
    cacheMaxEntries: config.cacheMaxEntries ?? DEFAULTS.cacheMaxEntries,
    maxQuestionBytes: config.maxQuestionBytes ?? DEFAULTS.maxQuestionBytes,
    executionTimeoutMs: config.executionTimeoutMs ?? DEFAULTS.executionTimeoutMs,
    urlTimeoutMs: config.urlTimeoutMs ?? DEFAULTS.urlTimeoutMs,
    maxUrlLength: config.maxUrlLength ?? DEFAULTS.maxUrlLength,
    maxUploadBodyBytes: config.maxUploadBodyBytes ?? DEFAULTS.maxUploadBodyBytes,
  }
  for (const [name, value] of Object.entries(positive)) {
    if (!Number.isSafeInteger(value) || value < 1) {
      throw new TypeError(`adaptive-vision: ${name} must be a positive safe integer`)
    }
  }
  const maxDepth = config.maxDepth ?? DEFAULTS.maxDepth
  const maxRedirects = config.maxRedirects ?? DEFAULTS.maxRedirects
  if (!Number.isSafeInteger(maxDepth) || maxDepth < 0) {
    throw new TypeError('adaptive-vision: maxDepth must be a non-negative safe integer')
  }
  if (!Number.isSafeInteger(maxRedirects) || maxRedirects < 0 || maxRedirects > 20) {
    throw new TypeError('adaptive-vision: maxRedirects must be a safe integer between 0 and 20')
  }
  if (positive.executionTimeoutMs > MAX_TIMER_DELAY_MS || positive.urlTimeoutMs > MAX_TIMER_DELAY_MS) {
    throw new TypeError(`adaptive-vision: timeout values must not exceed ${MAX_TIMER_DELAY_MS}`)
  }
  const origins = (config.allowedUrlOrigins ?? DEFAULTS.allowedUrlOrigins).map(normalizeOrigin)
  if (new Set(origins).size !== origins.length) {
    throw new TypeError('adaptive-vision: allowedUrlOrigins must not contain duplicates')
  }
  return Object.freeze({
    visionProvider: strings.visionProvider!.trim(),
    visionModel: strings.visionModel!.trim(),
    subagentProvider: strings.subagentProvider.trim(),
    toolName: strings.toolName.trim(),
    maxTokens: positive.maxTokens,
    maxDepth,
    maxConcurrency: positive.maxConcurrency,
    cacheMaxEntries: positive.cacheMaxEntries,
    maxQuestionBytes: positive.maxQuestionBytes,
    executionTimeoutMs: positive.executionTimeoutMs,
    nativePassthrough: config.nativePassthrough ?? DEFAULTS.nativePassthrough,
    allowedUrlOrigins: Object.freeze(origins),
    urlTimeoutMs: positive.urlTimeoutMs,
    maxRedirects,
    maxUrlLength: positive.maxUrlLength,
    maxUploadBodyBytes: positive.maxUploadBodyBytes,
  })
}

function normalizeOrigin(value: string): string {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new TypeError(`adaptive-vision: allowedUrlOrigins contains invalid URL ${JSON.stringify(value)}`)
  }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== ''
    || url.pathname !== '/' || url.search !== '' || url.hash !== '') {
    throw new TypeError(`adaptive-vision: expected an exact HTTPS origin, got ${JSON.stringify(value)}`)
  }
  const hostname = url.hostname.startsWith('[') && url.hostname.endsWith(']')
    ? url.hostname.slice(1, -1)
    : url.hostname
  if (isIP(hostname) !== 0) {
    throw new TypeError(`adaptive-vision: URL origins must use DNS hostnames, got ${JSON.stringify(value)}`)
  }
  return url.origin
}
