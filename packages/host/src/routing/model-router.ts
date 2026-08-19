import type { ResolvedConfig } from '../configuration/index.ts'
import type {
  Agent,
  HostContext,
  ImageBlock,
  PromptAssembly,
  UserMessage,
} from '../harness/contracts.ts'
import { parseAssetReference } from '../protocol/asset-reference.ts'
import type { VisionAssetResolver } from '../assets/resolver.ts'

export type ParentVisionMode = 'native' | 'delegate' | 'unknown'

export interface SelectedRoute {
  readonly provider: string
  readonly model: string
}

interface StepRoute {
  readonly signal: AbortSignal
  readonly mode: ParentVisionMode
  readonly route?: SelectedRoute
}

export const ROUTING_PROMPT_SECTION = 'adaptive-vision:delegation'

/** Resolve the route captured by model selection during this exact assembly. */
export function selectedRoute(assembly: PromptAssembly, agent: Agent): SelectedRoute | undefined {
  const provider = nonEmpty(assembly.variables.provider) ?? nonEmpty(agent.options.provider)
  const model = nonEmpty(assembly.variables.model) ?? nonEmpty(agent.options.model)
  return provider === undefined || model === undefined ? undefined : { provider, model }
}

/** Interpret only explicit model metadata; absence is unknown, never text-only. */
export function classifyModalities(modalities: readonly string[] | undefined): ParentVisionMode {
  if (modalities === undefined) return 'unknown'
  return modalities.includes('text') && modalities.includes('image') ? 'native' : 'delegate'
}

/** Replace this plugin's authorized reference blocks with canonical image blocks. */
export function restoreNativeImages(
  messages: readonly UserMessage[],
  agent: Agent,
  toolName: string,
  assets: VisionAssetResolver,
): UserMessage[] {
  let anyChanged = false
  const restored = messages.map((message) => {
    let changed = false
    const content = message.content.map((block) => {
      if (block.type !== 'text' || typeof block.text !== 'string') return block
      const reference = parseAssetReference(block.text)
      if (reference === undefined || reference.toolName !== toolName) return block
      const authorization = assets.findAuthorization(agent.session, reference.assetId)
      if (authorization === undefined) return block
      changed = true
      const image: ImageBlock = { type: 'image', attachment: authorization.attachment }
      return image
    })
    if (!changed) return message
    anyChanged = true
    return { ...message, content }
  })
  return anyChanged ? restored : [...messages]
}

/** Per-step model-aware routing. No UI model label or process-global selection is consulted. */
export class VisionRouting {
  private readonly active = new WeakMap<Agent, StepRoute>()

  constructor(
    private readonly ctx: HostContext,
    private readonly config: ResolvedConfig,
    private readonly assets: VisionAssetResolver,
  ) {}

  install(): void {
    this.ctx.on('system-prompt/assemble', async (_assembly, context, next) => {
      const assembled = await next()
      const agent = context.agent
      const signal = context.signal
      if (agent === undefined || signal === undefined) return assembled
      const route = selectedRoute(assembled, agent)
      let mode: ParentVisionMode = 'unknown'
      if (this.config.nativePassthrough && route !== undefined) {
        try {
          const model = await this.ctx.llm.resolveModelInfo(route.provider, route.model, signal)
          mode = classifyModalities(model.inputModalities)
        } catch (error: unknown) {
          if (signal.aborted) throw error
          mode = 'unknown'
        }
      } else if (!this.config.nativePassthrough) {
        mode = 'delegate'
      }
      this.active.set(agent, { signal, mode, ...(route === undefined ? {} : { route }) })
      if (mode !== 'native') return assembled
      return {
        ...assembled,
        sections: assembled.sections.filter(section => section.name !== ROUTING_PROMPT_SECTION),
        tools: assembled.tools.filter(tool => tool.name !== this.config.toolName),
      }
    }, { prepend: true })

    this.ctx.on('agent/pre-step', async ({ agent, signal }, next) => {
      const decision = await next()
      const route = this.active.get(agent)
      if (decision.kind === 'reject' || route?.mode !== 'native' || route.signal !== signal) return decision
      return {
        kind: 'enter',
        messages: restoreNativeImages(decision.messages, agent, this.config.toolName, this.assets),
      }
    })

    this.ctx.on('tools/pre-execute', async (exec, next) => {
      if (exec.name !== this.config.toolName || exec.agent === undefined) return next()
      const route = this.active.get(exec.agent)
      if (route?.mode !== 'native' || route.signal !== exec.signal) return next()
      return {
        kind: 'deny',
        reason: 'The selected parent model accepts native images; adaptive visual delegation is disabled for this step.',
      }
    })
  }
}

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  return trimmed === undefined || trimmed === '' ? undefined : trimmed
}
