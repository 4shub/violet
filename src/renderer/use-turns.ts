import { useEffect, useRef, useState } from 'react';
import {
  firstMessageTitle,
  messagePreview,
  type ChatApi,
  type ChatInput,
  type Conversation,
  type Message,
} from '../shared/chat';
import { describeError } from './use-resource';

export interface Turn {
  agentId: string;
  busy: boolean;
  messages: Message[];
  pendingConversation?: Conversation;
  error?: string;
}

export function useTurns(api: ChatApi) {
  const [turns, setTurns] = useState<Record<string, Turn>>({});
  const [updatedChats, setUpdatedChats] = useState<Record<string, Conversation>>({});
  const running = useRef(new Set<string>());

  useEffect(
    () =>
      api.onTurnUpdate(({ conversationId, messages }) => {
        if (!running.current.has(conversationId)) return;
        setTurns((current) => {
          const turn = current[conversationId];
          return turn?.busy ? { ...current, [conversationId]: { ...turn, messages } } : current;
        });
      }),
    [api],
  );

  function send(
    agentId: string,
    conversation: Conversation,
    input: ChatInput,
    messages: Message[],
  ) {
    const { id } = conversation;
    if (running.current.has(id)) return false;
    running.current.add(id);
    const base: Message[] = input.questionAnswer
      ? messages
      : [...messages, { id: crypto.randomUUID(), role: 'user', text: messagePreview(input) }];
    const pendingConversation =
      conversation.draft && !input.questionAnswer
        ? {
            ...conversation,
            draft: false,
            title: firstMessageTitle(input),
            lastMessageAt: new Date().toISOString(),
          }
        : undefined;
    setTurns((current) => ({
      ...current,
      [id]: { agentId, busy: true, messages: base, pendingConversation },
    }));

    void api.send(id, input).then(
      (result) => {
        running.current.delete(id);
        const { messages, error, conversation } = result;
        setTurns((current) => ({ ...current, [id]: { agentId, busy: false, messages, error } }));
        if (conversation) {
          setUpdatedChats((current) => ({
            ...current,
            [id]: conversation.main
              ? { ...conversation, model: conversation.model ?? current[id]?.model }
              : conversation,
          }));
        }
      },
      (error: unknown) => {
        running.current.delete(id);
        setTurns((current) => ({
          ...current,
          [id]: { agentId, busy: false, messages: base, error: describeError(error) },
        }));
      },
    );
    return true;
  }

  function stop(id: string) {
    void api.stop(id).catch((error: unknown) => {
      setTurns((current) => {
        const turn = current[id];
        return turn ? { ...current, [id]: { ...turn, error: describeError(error) } } : current;
      });
    });
  }

  function clearFinished(id: string) {
    if (running.current.has(id)) return;
    setTurns((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
  }

  return { turns, updatedChats, send, stop, clearFinished };
}
