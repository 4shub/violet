import { useEffect, useRef, useState } from 'react';
import {
  firstMessageTitle,
  inputImages,
  messagePreview,
  queuedMessagePreview,
  type ChatApi,
  type ChatInput,
  type Conversation,
  type Message,
  type QueuedMessage,
} from '../shared/chat';
import { describeError } from './use-resource';

export interface Turn {
  agentId: string;
  busy: boolean;
  messages: Message[];
  queue: QueuedMessage[];
  pendingConversation?: Conversation;
  error?: string;
}

interface DeferredSend {
  id: string;
  agentId: string;
  conversation: Conversation;
  input: ChatInput;
}

export function useTurns(api: ChatApi) {
  const [turns, setTurns] = useState<Record<string, Turn>>({});
  const [updatedChats, setUpdatedChats] = useState<Record<string, Conversation>>({});
  const running = useRef(new Map<string, { stopped: boolean }>());
  const latestMessages = useRef(new Map<string, Message[]>());
  const deferredSends = useRef(new Map<string, DeferredSend[]>());

  useEffect(
    () =>
      api.onTurnUpdate(({ conversationId, messages, queue }) => {
        if (!running.current.has(conversationId)) return;
        if (messages) latestMessages.current.set(conversationId, messages);
        setTurns((current) => {
          const turn = current[conversationId];
          if (!turn?.busy) return current;
          return {
            ...current,
            [conversationId]: {
              ...turn,
              messages: messages ?? turn.messages,
              queue: queue ?? turn.queue,
            },
          };
        });
      }),
    [api],
  );

  function flushDeferred(
    id: string,
    fallbackMessages: Message[],
    updatedConversation?: Conversation,
  ) {
    const pending = deferredSends.current.get(id);
    const next = pending?.shift();
    if (!next) {
      deferredSends.current.delete(id);
      return false;
    }
    if (!pending?.length) deferredSends.current.delete(id);
    const conversation = updatedConversation ?? next.conversation;
    send(next.agentId, conversation, next.input, fallbackMessages);
    return true;
  }

  function send(
    agentId: string,
    conversation: Conversation,
    input: ChatInput,
    messages: Message[],
  ) {
    const { id } = conversation;
    if (running.current.has(id)) return false;
    const run = { stopped: false };
    running.current.set(id, run);
    const base: Message[] = input.questionAnswer
      ? messages
      : [
          ...messages,
          {
            id: crypto.randomUUID(),
            role: 'user',
            text: messagePreview(input),
            images: inputImages(input),
          },
        ];
    latestMessages.current.set(id, base);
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
      [id]: { agentId, busy: true, messages: base, queue: [], pendingConversation },
    }));

    void api.send(id, input).then(
      (result) => {
        running.current.delete(id);
        const { messages: saved, error, conversation: nextConversation } = result;
        const settledMessages = saved ?? messages;
        latestMessages.current.set(id, settledMessages);
        if (nextConversation) {
          setUpdatedChats((current) => ({
            ...current,
            [id]: nextConversation.main
              ? { ...nextConversation, model: nextConversation.model ?? current[id]?.model }
              : nextConversation,
          }));
        }
        if (!run.stopped && !error && flushDeferred(id, settledMessages, nextConversation)) return;
        deferredSends.current.delete(id);
        setTurns((current) => ({
          ...current,
          [id]: { agentId, busy: false, messages: settledMessages, queue: [], error },
        }));
      },
      (error: unknown) => {
        running.current.delete(id);
        deferredSends.current.delete(id);
        setTurns((current) => ({
          ...current,
          [id]: { agentId, busy: false, messages: base, queue: [], error: describeError(error) },
        }));
      },
    );
    return true;
  }

  function queue(
    agentId: string,
    conversation: Conversation,
    input: ChatInput,
    messages: Message[],
  ) {
    const { id } = conversation;
    const run = running.current.get(id);
    if (!run) return send(agentId, conversation, input, messages);
    if (run.stopped) return false;

    const itemId = crypto.randomUUID();
    const preview = queuedMessagePreview(input) || 'Queued message';
    setTurns((current) => {
      const turn = current[id];
      if (!turn?.busy) return current;
      return {
        ...current,
        [id]: {
          ...turn,
          queue: [...turn.queue, { id: itemId, text: preview }],
          error: undefined,
        },
      };
    });

    void api.queue(id, input, itemId).then(
      (queued) => {
        if (run.stopped) return;
        if (queued) {
          setTurns((current) => {
            const turn = current[id];
            if (!turn?.busy) return current;
            if (!turn.queue.some((item) => item.id === itemId || item.id === queued.id)) {
              return current;
            }
            return {
              ...current,
              [id]: {
                ...turn,
                queue: turn.queue.map((item) =>
                  item.id === itemId || item.id === queued.id ? queued : item,
                ),
              },
            };
          });
          return;
        }
        setTurns((current) => {
          const turn = current[id];
          if (!turn) return current;
          return {
            ...current,
            [id]: { ...turn, queue: turn.queue.filter((item) => item.id !== itemId) },
          };
        });
        if (!running.current.has(id)) {
          send(agentId, conversation, input, latestMessages.current.get(id) ?? messages);
          return;
        }
        const pending = deferredSends.current.get(id) ?? [];
        pending.push({ id: itemId, agentId, conversation, input });
        deferredSends.current.set(id, pending);
      },
      (error: unknown) => {
        if (run.stopped) return;
        setTurns((current) => {
          const turn = current[id];
          if (!turn) return current;
          return {
            ...current,
            [id]: {
              ...turn,
              queue: turn.queue.filter((item) => item.id !== itemId),
              error: describeError(error),
            },
          };
        });
      },
    );
    return true;
  }

  function unqueue(id: string, itemId: string) {
    const pending = deferredSends.current.get(id);
    if (pending) {
      const remaining = pending.filter((item) => item.id !== itemId);
      if (remaining.length) deferredSends.current.set(id, remaining);
      else deferredSends.current.delete(id);
    }
    setTurns((current) => {
      const turn = current[id];
      if (!turn) return current;
      return {
        ...current,
        [id]: { ...turn, queue: turn.queue.filter((item) => item.id !== itemId) },
      };
    });
    void api.unqueue(id, itemId).catch((error: unknown) => {
      setTurns((current) => {
        const turn = current[id];
        return turn ? { ...current, [id]: { ...turn, error: describeError(error) } } : current;
      });
    });
  }

  function stop(id: string) {
    const run = running.current.get(id);
    if (!run || run.stopped) return;
    run.stopped = true;
    deferredSends.current.delete(id);
    setTurns((current) => {
      const turn = current[id];
      return turn ? { ...current, [id]: { ...turn, queue: [] } } : current;
    });
    void api.stop(id).catch((error: unknown) => {
      if (running.current.get(id) !== run) return;
      run.stopped = false;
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

  return { turns, updatedChats, send, queue, unqueue, stop, clearFinished };
}
