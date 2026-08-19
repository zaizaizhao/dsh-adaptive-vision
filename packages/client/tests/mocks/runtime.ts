export function conversationContextKey(kind: string, id: string): string {
  return `${kind}:${id}`
}
