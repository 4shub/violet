export function chatDraftKey(scope: string, conversationId: string) {
  return `violet:chat-draft:${JSON.stringify([scope, conversationId])}`;
}

export function readChatDraft(key: string) {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeChatDraft(key: string, text: string) {
  try {
    if (text) window.sessionStorage.setItem(key, text);
    else window.sessionStorage.removeItem(key);
  } catch {
    // Storage can be unavailable; keep the composer usable without persistence.
  }
}

export function moveChatDraft(scope: string, pendingId: string, conversationId: string) {
  if (pendingId === conversationId) return;
  const pendingKey = chatDraftKey(scope, pendingId);
  const nextKey = chatDraftKey(scope, conversationId);
  try {
    const text = window.sessionStorage.getItem(pendingKey);
    if (text === null) return;
    window.sessionStorage.setItem(nextKey, text);
    window.sessionStorage.removeItem(pendingKey);
  } catch {
    // Draft persistence is best effort and must not block opening a chat.
  }
}
