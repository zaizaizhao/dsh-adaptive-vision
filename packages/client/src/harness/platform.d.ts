declare module '@deepseek-ai/dsh-client-runtime/client' {
  import type { ReactNode } from 'react'

  export type SessionId = string

  export interface ConversationEvent {
    readonly type: string
    readonly seq: number
    readonly data: unknown
  }

  export interface ChatConversationViewNode {
    readonly key: string
    readonly kind: string
    readonly id: string
    readonly target: 'chat'
    readonly anchorSeq: number
    readonly location: unknown
    readonly visibility: 'hidden' | 'visible'
    readonly data: unknown
  }

  export interface ConversationNodeDefinition<T> {
    readonly kind: string
    readonly target: 'chat'
    match(event: ConversationEvent): { readonly id: string; readonly role: 'start'; readonly event?: ConversationEvent } | null
    start(context: unknown, match: { readonly event: ConversationEvent }): T
    update(context: { readonly state: T }): T
    buildViewNode(context: {
      readonly key: string
      readonly id: string
      readonly state?: T
      readonly start?: { readonly event: ConversationEvent; readonly location: unknown }
    }): ChatConversationViewNode | null
  }

  export interface SessionSnapshot {
    readonly chat: { readonly nodes: ReadonlyMap<string, ChatConversationViewNode> }
  }

  export interface ClientContext {
    readonly conversationEvents: { register<T>(definition: ConversationNodeDefinition<T>): () => void }
    readonly conversation: {
      registerImageIntake(adapter: import('@deepseek-ai/dsh-client-ui-conversation/client').ConversationImageIntake): () => Promise<void>
    }
    readonly slots: {
      inject(name: string, provider: () => Generator<() => void, void, unknown>): void
      register(
        options: { readonly name: string; readonly key: string; readonly priority: number; readonly locale: string },
        renderer: (props: import('@deepseek-ai/dsh-client-ui-conversation/client').ChatNodeViewProps) => ReactNode,
      ): () => void
    }
  }

  export function conversationContextKey(kind: string, id: string): string
}

declare module '@deepseek-ai/dsh-client-ui-conversation/client' {
  import type { ReactNode } from 'react'
  import type { ImageAttachmentRef } from 'dsh-adaptive-vision-host/protocol'
  import type { SessionId, SessionSnapshot } from '@deepseek-ai/dsh-client-runtime/client'

  export interface ConversationTextPromptPart {
    readonly type: 'text'
    readonly text: string
  }

  export interface ConversationImageIntakeRequest {
    readonly files: readonly File[]
    readonly sessionId: SessionId
    readonly signal: AbortSignal
  }

  export interface ConversationImageIntake {
    prepare(request: ConversationImageIntakeRequest): Promise<readonly ConversationTextPromptPart[]>
  }

  export interface ChatNodeViewProps {
    readonly node: {
      readonly data: {
        readonly content: readonly unknown[]
        readonly time: number
      }
    }
    readonly loadImage: (attachment: ImageAttachmentRef) => Promise<string>
    readonly sessionId: SessionId
    readonly useSession: <T>(
      selector: (snapshot: SessionSnapshot) => T,
      equal?: (left: T, right: T) => boolean,
    ) => T
    readonly t: (key: string, params?: Record<string, unknown>) => string
  }

  export interface ChatNodeDataMap {}
  export type ChatNode<K extends keyof ChatNodeDataMap> = { readonly data: ChatNodeDataMap[K] }
  export type ChatViewSlotProps = ChatNodeViewProps
  export type ChatNodeRenderer = (props: ChatNodeViewProps) => ReactNode
}

declare module '@deepseek-ai/dsh-client-ui-attachment' {
  import type { ReactNode } from 'react'
  import type { ImageAttachmentRef } from 'dsh-adaptive-vision-host/protocol'

  export interface MessageImageLabels {
    readonly image: string
    readonly open: string
    readonly openNamed: (label: string) => string
    readonly loading: string
    readonly loadFailed: string
    readonly lightbox: { readonly dialog: string; readonly close: string }
  }

  export function ImageGallery(props: {
    readonly images: readonly { readonly attachment: ImageAttachmentRef }[]
    readonly load: (attachment: ImageAttachmentRef) => Promise<string>
    readonly align: 'start' | 'end'
    readonly labels: MessageImageLabels
  }): ReactNode
}

declare module '@deepseek-ai/dsh-client-ui-primitives' {
  import type { ReactNode } from 'react'

  export function MessageText(props: { readonly text: string }): ReactNode
  export function JsonBlock(props: {
    readonly label: string
    readonly payload: unknown
    readonly truncatedLabel: (total: number) => string
  }): ReactNode
  export function Tooltip(props: { readonly label: string; readonly side: string; readonly children: ReactNode }): ReactNode
  export function IconCheckOutline16(): ReactNode
  export function IconCopyOutline16(): ReactNode
  export function writeClipboard(text: string): Promise<boolean>
}

interface Window {
  __ModuleLoader__: {
    load(spec: { readonly id: string; readonly factory: (require: (id: string) => unknown) => unknown }): void
  }
}
