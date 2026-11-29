export interface StoredSendOperation {
  conversation_id: string;
  status: string;
  result: Record<string, unknown> | null;
}

export function socialMessagePath(
  platform: 'facebook' | 'instagram',
  kind: 'message' | 'comment',
  accountId: string,
  pageId: string | undefined,
  conversationExternalId: string,
) {
  if (kind === 'comment')
    return `${conversationExternalId}/${platform === 'instagram' ? 'replies' : 'comments'}`;
  const messageAccountId = platform === 'instagram' ? pageId : accountId;
  if (!messageAccountId && platform === 'instagram')
    throw new Error('Reconnect this Instagram account before replying');
  return `${messageAccountId}/messages`;
}

export function replayStoredOperation(
  operationId: string,
  conversationId: string,
  operation: StoredSendOperation | null,
) {
  if (!operation) return null;
  if (operation.conversation_id !== conversationId)
    throw new Error('Operation ID belongs to another conversation');
  return { operationId, status: operation.status, result: operation.result };
}
