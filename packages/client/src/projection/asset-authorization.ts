/** Hidden Session projection indexing durable visual-asset authorizations. */

import type {
  ChatConversationViewNode,
  ConversationNodeDefinition,
} from '@deepseek-ai/dsh-client-runtime/client'
import {
  VISION_ASSET_EVENT,
  type VisionAssetEventData,
} from 'dsh-adaptive-vision-host/protocol'
import { isAssetEventData, isRecord } from '../protocol/guards.ts'

export const ASSET_NODE_KIND = 'adaptive-vision-asset'

interface AssetChatData {
  readonly authorization: VisionAssetEventData
}

declare module '@deepseek-ai/dsh-client-ui-conversation/client' {
  interface ChatNodeDataMap {
    'adaptive-vision-asset': AssetChatData
  }
}

/** Project each authorization event into a hidden direct-key lookup node. */
export const assetDefinition: ConversationNodeDefinition<AssetChatData> = {
  kind: ASSET_NODE_KIND,
  target: 'chat',
  match: event => event.type === VISION_ASSET_EVENT && isAssetEventData(event.data)
    ? { id: event.data.assetId, role: 'start', event }
    : null,
  start: (_context, match) => {
    if (match.event.type !== VISION_ASSET_EVENT || !isAssetEventData(match.event.data)) {
      throw new Error('adaptive visual asset projection requires its authorization event')
    }
    return { authorization: match.event.data }
  },
  update: context => context.state,
  buildViewNode: context => {
    if (context.state === undefined || context.start === undefined) return null
    return {
      key: context.key,
      kind: ASSET_NODE_KIND,
      id: context.id,
      target: 'chat',
      anchorSeq: context.start.event.seq,
      location: context.start.location,
      visibility: 'hidden',
      data: context.state,
    }
  },
}

/** Read a validated authorization from a projected chat node. */
export function authorizationOf(node: ChatConversationViewNode | undefined): VisionAssetEventData | undefined {
  if (node?.kind !== ASSET_NODE_KIND || !isRecord(node.data)) return undefined
  return isAssetEventData(node.data.authorization) ? node.data.authorization : undefined
}
