/** User-message renderer that restores authorized asset references as images. */

import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import {
  conversationContextKey,
  type ChatConversationViewNode,
  type ClientContext,
  type SessionId,
} from '@deepseek-ai/dsh-client-runtime/client'
import type { ChatNodeViewProps } from '@deepseek-ai/dsh-client-ui-conversation/client'
import { ImageGallery, type MessageImageLabels } from '@deepseek-ai/dsh-client-ui-attachment'
import {
  IconCheckOutline16,
  IconCopyOutline16,
  JsonBlock,
  MessageText,
  Tooltip,
  writeClipboard,
} from '@deepseek-ai/dsh-client-ui-primitives'
import {
  ASSET_ROUTE,
  parseAssetReference,
  type ImageAttachmentRef,
  type VisionAssetEventData,
} from 'dsh-adaptive-vision-host/protocol'
import { authorizationOf, ASSET_NODE_KIND } from '../projection/asset-authorization.ts'
import { isAttachment, isRecord } from '../protocol/guards.ts'

const MESSAGE_RENDER_PRIORITY = -10
const EMPTY_NODES: readonly (ChatConversationViewNode | undefined)[] = []

interface ParsedContent {
  readonly text: string
  readonly references: readonly { readonly assetId: string; readonly text: string }[]
  readonly nativeImages: readonly { readonly attachment: ImageAttachmentRef }[]
  readonly rest: readonly unknown[]
}

function parseContent(content: readonly unknown[]): ParsedContent {
  const text: string[] = []
  const references: Array<{ assetId: string; text: string }> = []
  const nativeImages: Array<{ attachment: ImageAttachmentRef }> = []
  const rest: unknown[] = []
  for (const block of content) {
    if (!isRecord(block) || typeof block.type !== 'string') {
      rest.push(block)
      continue
    }
    if (block.type === 'text' && typeof block.text === 'string') {
      const reference = parseAssetReference(block.text)
      if (reference === undefined) text.push(block.text)
      else references.push({ assetId: reference.assetId, text: block.text })
      continue
    }
    if (block.type === 'image' && isAttachment(block.attachment)) {
      nativeImages.push({ attachment: block.attachment })
      continue
    }
    rest.push(block)
  }
  return { text: text.join(''), references, nativeImages, rest }
}

function sameNodes(
  left: readonly (ChatConversationViewNode | undefined)[],
  right: readonly (ChatConversationViewNode | undefined)[],
): boolean {
  return left.length === right.length && left.every((node, index) => node === right[index])
}

const MessageRenderer = memo(function MessageRenderer(props: ChatNodeViewProps): ReactNode {
  const { node, sessionId, useSession, loadImage, t } = props
  const parsed = useMemo(() => parseContent(node.data.content), [node.data.content])
  const assetNodes = useSession(snapshot => parsed.references.length === 0
    ? EMPTY_NODES
    : parsed.references.map(reference => snapshot.chat.nodes.get(
      conversationContextKey(ASSET_NODE_KIND, reference.assetId),
    )), sameNodes)
  const projected = useMemo(() => {
    const authorizations = assetNodes.map(authorizationOf)
    const presented = new Map<string, VisionAssetEventData>()
    const images = [...parsed.nativeImages]
    const unresolved: string[] = []
    parsed.references.forEach((reference, index) => {
      const authorization = authorizations[index]
      if (authorization === undefined) unresolved.push(reference.text)
      else {
        images.push({ attachment: authorization.attachment })
        presented.set(authorization.attachment.attachmentId, authorization)
      }
    })
    return {
      text: parsed.text + unresolved.join(''),
      images,
      presented,
      rest: parsed.rest,
    }
  }, [assetNodes, parsed])
  const loadPresented = useCallback((attachment: ImageAttachmentRef): Promise<string> => {
    const authorization = projected.presented.get(attachment.attachmentId)
    if (authorization === undefined) return loadImage(attachment)
    return Promise.resolve(assetUrl(sessionId, authorization.assetId))
  }, [loadImage, projected.presented, sessionId])
  const truncated = (total: number): string => t('json.truncated', { total })
  return (
    <div style={styles.row} data-adaptive-vision-message>
      <div style={styles.stack}>
        <ImageGallery
          images={projected.images}
          load={loadPresented}
          align="end"
          labels={imageLabels(t)}
        />
        {(projected.text !== '' || projected.rest.length > 0) && <div style={styles.bubble}>
          <MessageText text={projected.text} />
          {projected.rest.map((block, index) => (
            <JsonBlock
              key={index}
              label={t('message.extraBlock')}
              payload={block}
              truncatedLabel={truncated}
            />
          ))}
        </div>}
      </div>
      <CopyAndClock text={projected.text} time={node.data.time} t={t} />
    </div>
  )
})

/** Register user and steering renderer shadows under the Client plugin fiber. */
export function registerMessageRenderers(ctx: ClientContext): void {
  ctx.slots.inject('conversation.chat.node', function* () {
    yield ctx.slots.register({
      name: 'conversation.chat.node', key: 'user', priority: MESSAGE_RENDER_PRIORITY, locale: 'conversation',
    }, MessageRenderer)
    yield ctx.slots.register({
      name: 'conversation.chat.node', key: 'steering', priority: MESSAGE_RENDER_PRIORITY, locale: 'conversation',
    }, MessageRenderer)
  })
}

function CopyAndClock({ text, time, t }: {
  readonly text: string
  readonly time: number
  readonly t: ChatNodeViewProps['t']
}): ReactNode {
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => { if (timer.current !== undefined) clearTimeout(timer.current) }, [])
  const copy = useCallback(() => {
    if (copied || text === '') return
    void writeClipboard(text).then((ok) => {
      if (!ok) return
      setCopied(true)
      timer.current = setTimeout(() => { setCopied(false) }, 1_000)
    })
  }, [copied, text])
  return (
    <div style={styles.actions}>
      <span style={styles.time}>{formatClock(time)}</span>
      {text !== '' && <Tooltip label={copied ? t('copied') : t('copy')} side="bottom">
        <button type="button" style={styles.action} onClick={copy} aria-label={copied ? t('copied') : t('copy')}>
          {copied ? <IconCheckOutline16 /> : <IconCopyOutline16 />}
        </button>
      </Tooltip>}
    </div>
  )
}

function imageLabels(t: ChatNodeViewProps['t']): MessageImageLabels {
  return {
    image: t('image.label'),
    open: t('image.openOriginal'),
    openNamed: label => t('image.openOriginalLabel', { label }),
    loading: t('image.loading'),
    loadFailed: t('image.loadFailed'),
    lightbox: { dialog: t('image.preview'), close: t('image.closePreview') },
  }
}

function assetUrl(sessionId: SessionId, assetId: string): string {
  const query = new URLSearchParams({ sessionId: String(sessionId), assetId })
  return `${ASSET_ROUTE}?${query.toString()}`
}

function formatClock(value: number): string {
  const date = new Date(value)
  const now = new Date()
  const clock = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  if (date.toDateString() === now.toDateString()) return clock
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')} ${clock}`
}

const styles: Record<string, CSSProperties> = {
  row: { display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 },
  stack: { display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 8, minWidth: 0, maxWidth: 'min(525px, 82%)' },
  bubble: {
    maxWidth: '100%', padding: '10px 16px', borderRadius: 22,
    background: 'var(--dsw-specific-bubble)', color: 'var(--dsw-alias-label-primary)',
    fontSize: 16, lineHeight: '24px',
  },
  actions: { display: 'flex', alignItems: 'center', gap: 10, height: 28 },
  time: { paddingRight: 12, color: 'var(--dsw-alias-label-tertiary)', fontSize: 14, lineHeight: '24px', whiteSpace: 'nowrap' },
  action: {
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 28, height: 28,
    padding: 6, border: 'none', borderRadius: 28, background: 'transparent',
    color: 'var(--dsw-alias-label-tertiary)', cursor: 'pointer',
  },
}
