import type { IncomingMessage, ServerResponse } from 'node:http'
import type {
  ImageAttachmentRef,
  VisionImageMediaType,
} from '../protocol/types.ts'

export type TextBlock = { readonly type: 'text'; readonly text: string }
export type ImageBlock = { readonly type: 'image'; readonly attachment: ImageAttachmentRef }
export type ContentBlock = TextBlock | ImageBlock | {
  readonly type: string
  readonly [key: string]: unknown
}

export interface UserMessage {
  readonly content: ContentBlock[]
  readonly source: unknown
  readonly [key: string]: unknown
}

export interface SessionEvent {
  readonly type: string
  readonly data: unknown
  readonly [key: string]: unknown
}

export interface Session {
  readonly id: string
  readonly header: { readonly cwd?: string }
  readonly events: readonly SessionEvent[]
  append(type: string, data: unknown): unknown
}

export interface Agent {
  readonly id: string
  readonly options: { readonly provider?: string; readonly model?: string }
  readonly session: Session
  readonly ctx: {
    get(name: 'fs'): FileSystem | undefined
  }
}

export interface SaveImageAttachment {
  readonly data: Uint8Array
  readonly mediaType: VisionImageMediaType
  readonly name?: string
}

export interface AttachmentStore {
  readonly imageLimits: {
    readonly maxImagesPerMessage: number
    readonly maxImageBytes: number
    readonly maxMessageImageBytes: number
  }
  validateImage(input: SaveImageAttachment): Promise<void>
  saveImage(input: SaveImageAttachment): Promise<ImageAttachmentRef>
  readImage(ref: ImageAttachmentRef, signal?: AbortSignal): Promise<{
    readonly data: Uint8Array
    readonly ref?: ImageAttachmentRef
  }>
}

export interface FileSystem {
  lstat(path: string, options?: { readonly cwd?: string }, signal?: AbortSignal): Promise<{ readonly type: string } | undefined>
  resolve(path: string, options?: { readonly cwd?: string; readonly signal?: AbortSignal }): Promise<unknown>
  contains(parent: unknown, child: unknown): boolean
  processPath(target: unknown): string
  stat(target: unknown, signal?: AbortSignal): Promise<{ readonly type: string } | undefined>
  readBytes(target: unknown, signal: AbortSignal | undefined, maxBytes: number): Promise<Uint8Array>
}

export interface PromptAssembly {
  readonly sections: readonly { readonly name: string; readonly text: string }[]
  readonly contexts: readonly { readonly name: string; readonly text: string }[]
  readonly tools: readonly { readonly name: string; readonly [key: string]: unknown }[]
  readonly variables: Readonly<Record<string, string | undefined>>
}

export interface AssembleContext {
  readonly agent?: Agent
  readonly signal?: AbortSignal
}

export type PreStepDecision =
  | { readonly kind: 'reject' }
  | { readonly kind: 'enter'; readonly messages: UserMessage[] }

export interface PreStepPayload {
  readonly agent: Agent
  readonly messages: UserMessage[]
  readonly turn: number
  readonly step: number
  readonly signal: AbortSignal
}

export interface ToolExecution {
  readonly name: string
  readonly agent?: Agent
  readonly signal: AbortSignal
  readonly [key: string]: unknown
}

export type PreToolDecision =
  | { readonly kind: 'allow' }
  | { readonly kind: 'deny'; readonly reason: string }
  | { readonly kind: 'ask'; readonly reason?: string }

export interface ToolRunContext {
  readonly agent?: Agent
  readonly signal: AbortSignal
}

export interface ToolDefinition {
  readonly name: string
  readonly description: string
  readonly parameters: Readonly<Record<string, unknown>>
  readonly output: {
    readonly schema: Readonly<Record<string, unknown>>
    render(args: unknown, value: unknown): ContentBlock[]
  }
  readonly timeoutMs?: number
  isConcurrencySafe(args: unknown): boolean
  presentCall(args: Record<string, unknown>): Readonly<Record<string, unknown>>
  execute(args: unknown, exec: ToolRunContext): Promise<unknown>
}

export interface SubagentResult {
  readonly output: ContentBlock[]
  readonly structured?: unknown
  readonly stopReason: string
}

export interface SubagentRun {
  readonly id: string
  readonly result: Promise<SubagentResult>
  readonly localAgent?: Agent
  dispose(): Promise<void>
}

export interface WebServer {
  register(route: {
    readonly kind: 'exact' | 'prefix'
    readonly path: string
    handler(req: IncomingMessage, res: ServerResponse): void | Promise<void>
  }): () => void
}

export interface HostContext {
  readonly attachments: AttachmentStore
  readonly agents: { get(id: string): Agent | undefined }
  readonly sessions: { flush(session: Session): Promise<boolean> }
  readonly llm: {
    resolveModelInfo(provider: string, model: string, signal?: AbortSignal): Promise<{
      readonly inputModalities?: readonly string[]
    }>
  }
  readonly subagents: {
    start(provider: string, request: {
      readonly label: string
      readonly prompt: ContentBlock[]
      readonly parent: Agent
      readonly signal: AbortSignal
      readonly agentOptions: {
        readonly provider: string
        readonly model: string
        readonly maxTokens: number
      }
      readonly outputSchema: Readonly<Record<string, unknown>>
      readonly maxDepth: number
      readonly toolFilter: { readonly allow: readonly string[] }
      readonly persona: string
    }): Promise<SubagentRun>
  }
  readonly tools: { register(definition: ToolDefinition): () => void }
  readonly systemPrompt: {
    section(section: { readonly name: string; readonly order: number; readonly text: string }): () => void
  }
  readonly webServer?: WebServer
  on(
    name: 'system-prompt/assemble',
    listener: (
      assembly: PromptAssembly,
      context: AssembleContext,
      next: () => Promise<PromptAssembly>,
    ) => Promise<PromptAssembly>,
    options?: { readonly prepend?: boolean },
  ): () => boolean
  on(
    name: 'agent/pre-step',
    listener: (payload: PreStepPayload, next: () => Promise<PreStepDecision>) => Promise<PreStepDecision>,
    options?: { readonly prepend?: boolean },
  ): () => boolean
  on(
    name: 'tools/pre-execute',
    listener: (exec: ToolExecution, next: () => Promise<PreToolDecision>) => Promise<PreToolDecision>,
    options?: { readonly prepend?: boolean },
  ): () => boolean
  inject(
    names: readonly ['webServer'],
    callback: (ctx: HostContext & { readonly webServer: WebServer }) => void,
  ): unknown
  effect(
    callback: () => void | (() => void | Promise<void>) | Promise<void | (() => void | Promise<void>)>,
    label?: string,
  ): unknown
}
