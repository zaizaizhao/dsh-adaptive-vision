/** Browser intake, durable projection, and replayable image presentation. */

import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
import type { ConversationImageIntake } from '@deepseek-ai/dsh-client-ui-conversation/client'
import { uploadImages } from '../intake/upload-images.ts'
import { registerMessageRenderers } from '../presentation/message-renderer.tsx'
import { assetDefinition } from '../projection/asset-authorization.ts'

export const inject = ['conversation', 'conversationEvents', 'slots']

/** Install every browser contribution under one Client plugin fiber. */
export function apply(ctx: ClientContext): () => Promise<void> {
  const disposeDefinition = ctx.conversationEvents.register(assetDefinition)
  const disposeIntake = ctx.conversation.registerImageIntake({
    prepare: request => uploadImages(request),
  } satisfies ConversationImageIntake)
  registerMessageRenderers(ctx)
  return async () => {
    await disposeIntake()
    disposeDefinition()
  }
}
