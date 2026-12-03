import type { LettaCodeSession, SDKQueueItem, SendMessage } from '@letta-ai/letta-agent-sdk';
import { randomUUID } from 'node:crypto';
import {
  messagePreview,
  inputImages,
  contentImages,
  type MessageImage,
  queuedMessagePreview,
  type ChatInput,
  type Message,
  type QueuedMessage,
} from '../shared/chat';
import { toLettaMessage } from './chat-input';

export interface QueueableSession {
  send: LettaCodeSession['send'];
  removeQueuedMessage?: LettaCodeSession['removeQueuedMessage'];
}

interface TrackedQueueItem {
  id: string;
  seq: number;
  content: SendMessage;
  text: string;
  transcriptText: string;
  images?: MessageImage[];
  runtimeItemId?: string;
  state: 'pending_send' | 'sent' | 'queued' | 'consuming' | 'removing';
  cancelRequested?: boolean;
  expectedInCurrentTurn?: boolean;
}

interface UserEcho {
  text: string;
  synthetic: boolean;
  correlationId?: string;
}

function nonemptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value ? value : undefined;
}

function extractContentText(content: unknown): string {
  if (typeof content === 'string') {
    return content.replace(/^(?:\s*<system-reminder>[\s\S]*?<\/system-reminder>)+\s*/, '').trim();
  }
  if (!Array.isArray(content)) return '';
  const parts: string[] = [];
  for (const part of content) {
    if (!part || typeof part !== 'object') continue;
    const record = part as Record<string, unknown>;
    if (record.type === 'text' && typeof record.text === 'string') {
      const cleaned = record.text
        .replace(/^(?:\s*<system-reminder>[\s\S]*?<\/system-reminder>)+\s*/, '')
        .trim();
      if (cleaned) parts.push(cleaned);
    } else if (record.type === 'image') {
      parts.push('📎 image');
    }
  }
  return parts.join('\n').trim();
}

export class TurnQueue {
  private readonly items = new Map<string, TrackedQueueItem>();
  private readonly externalItems = new Map<string, QueuedMessage>();
  private session?: QueueableSession;
  private initialOtid?: string;
  private initialText?: string;
  private readonly seenUserIds = new Set<string>();
  private readonly unmatchedEchoes: UserEcho[] = [];
  private initialTurnStarted = false;
  private flushing?: Promise<void>;
  private closed = false;
  private sequence = 0;
  private lastDeliveredMaxSeq = 0;

  constructor(private readonly onChange: () => void) {}

  snapshot(): QueuedMessage[] {
    const visible: QueuedMessage[] = [];
    for (const item of this.items.values()) {
      if (item.state === 'pending_send' || item.state === 'sent' || item.state === 'queued') {
        visible.push({ id: item.id, text: item.text });
      }
    }
    for (const external of this.externalItems.values()) {
      visible.push(external);
    }
    return visible;
  }

  close() {
    this.closed = true;
  }

  setInitialMessage(otid: string, content: SendMessage) {
    this.initialOtid = otid;
    this.initialText = extractContentText(content);
  }

  async attachSession(session: QueueableSession, options?: { waitForTurnStart?: boolean }) {
    this.session = session;
    if (!options?.waitForTurnStart) {
      this.initialTurnStarted = true;
    }
    if (this.initialTurnStarted) {
      await this.flushPending();
    }
  }

  async markInitialTurnStarted() {
    if (this.initialTurnStarted) return;
    this.initialTurnStarted = true;
    await this.flushPending();
  }

  private flushPending(): Promise<void> {
    if (!this.session || !this.initialTurnStarted) return Promise.resolve();
    if (this.flushing) return this.flushing;
    const session = this.session;
    const run = (async () => {
      for (;;) {
        const next = [...this.items.values()].find((item) => item.state === 'pending_send');
        if (!next) break;
        if (this.closed || next.cancelRequested) {
          this.items.delete(next.id);
          this.onChange();
          continue;
        }
        next.state = 'sent';
        try {
          await session.send(next.content, { otid: next.id });
        } catch (error) {
          this.items.delete(next.id);
          this.onChange();
          throw error;
        }
      }
    })().finally(() => {
      if (this.flushing === run) this.flushing = undefined;
    });
    this.flushing = run;
    return run;
  }

  async enqueue(input: ChatInput, preferredId?: string): Promise<QueuedMessage | null> {
    if (this.closed) return null;
    if (input.questionAnswer) {
      throw new Error('Wait for the response to finish before answering.');
    }
    const content = toLettaMessage(input);
    const id = preferredId && !this.items.has(preferredId) ? preferredId : randomUUID();
    const transcriptText = messagePreview(input);
    const text = queuedMessagePreview(input) || 'Queued message';
    const readyToSend = Boolean(this.session && this.initialTurnStarted && !this.flushing);
    const item: TrackedQueueItem = {
      id,
      seq: ++this.sequence,
      content,
      text,
      transcriptText,
      images: inputImages(input),
      state: readyToSend ? 'sent' : 'pending_send',
    };
    this.items.set(id, item);
    this.onChange();

    if (readyToSend && this.session) {
      try {
        await this.session.send(content, { otid: id });
      } catch (error) {
        this.items.delete(id);
        this.onChange();
        throw error;
      }
    } else if (this.session && this.initialTurnStarted) {
      await this.flushPending();
    }
    return { id, text };
  }

  async unqueue(itemId: string): Promise<boolean> {
    const item = this.findTracked(itemId);
    if (item) {
      if (item.state === 'pending_send') {
        this.items.delete(item.id);
        this.onChange();
        return true;
      }
      if (item.state === 'removing') return true;
      if (item.state === 'consuming') return false;
      if (item.state === 'sent') {
        item.cancelRequested = true;
        item.state = 'removing';
        this.onChange();
        return true;
      }
      const runtimeItemId = item.runtimeItemId;
      item.state = 'removing';
      this.onChange();
      if (!runtimeItemId || !this.session?.removeQueuedMessage) {
        this.items.delete(item.id);
        this.onChange();
        return true;
      }
      try {
        const result = await this.session.removeQueuedMessage(runtimeItemId);
        if (result.removed) {
          this.items.delete(item.id);
        } else if (this.items.has(item.id)) {
          item.state = 'consuming';
        }
        this.onChange();
        return result.removed;
      } catch (error) {
        if (!this.closed && this.items.has(item.id) && item.state === 'removing') {
          item.state = 'queued';
          this.onChange();
        }
        throw error;
      }
    }

    const external = this.externalItems.get(itemId);
    if (!external) return false;
    this.externalItems.delete(itemId);
    this.onChange();
    if (!this.session?.removeQueuedMessage) return true;
    try {
      const result = await this.session.removeQueuedMessage(itemId);
      return result.removed;
    } catch (error) {
      if (!this.closed) {
        this.externalItems.set(itemId, external);
        this.onChange();
      }
      throw error;
    }
  }

  handleQueueUpdate(queue: readonly SDKQueueItem[]) {
    const userItems = queue.filter(
      (item) =>
        item.kind === 'message' &&
        item.source === 'user' &&
        (!this.initialOtid || item.clientMessageId !== this.initialOtid),
    );
    const presentByClientId = new Map<string, SDKQueueItem>();
    const presentByRuntimeId = new Map<string, SDKQueueItem>();
    for (const sdkItem of userItems) {
      if (sdkItem.clientMessageId) presentByClientId.set(sdkItem.clientMessageId, sdkItem);
      presentByRuntimeId.set(sdkItem.id, sdkItem);
    }

    const removals: Array<{ item: TrackedQueueItem; runtimeItemId: string }> = [];
    const matchedRuntimeIds = new Set<string>();

    for (const item of [...this.items.values()]) {
      const sdkItem =
        presentByClientId.get(item.id) ??
        (item.runtimeItemId ? presentByRuntimeId.get(item.runtimeItemId) : undefined);
      if (sdkItem) {
        matchedRuntimeIds.add(sdkItem.id);
        item.runtimeItemId = sdkItem.id;
        item.expectedInCurrentTurn = false;
        if (item.cancelRequested) {
          item.cancelRequested = false;
          removals.push({ item, runtimeItemId: sdkItem.id });
        } else if (item.state === 'sent') {
          item.state = 'queued';
        }
      } else if (item.state === 'queued') {
        if (item.seq <= this.lastDeliveredMaxSeq) {
          this.items.delete(item.id);
        } else {
          item.state = 'consuming';
        }
      }
    }

    this.externalItems.clear();
    for (const sdkItem of userItems) {
      if (matchedRuntimeIds.has(sdkItem.id)) continue;
      const text = extractContentText(sdkItem.content).replace(/\s+/g, ' ').trim();
      if (!text) continue;
      this.externalItems.set(sdkItem.id, { id: sdkItem.id, text });
    }

    this.onChange();

    for (const { item, runtimeItemId } of removals) {
      if (!this.session?.removeQueuedMessage) {
        this.items.delete(item.id);
        this.onChange();
        continue;
      }
      void this.session.removeQueuedMessage(runtimeItemId).then(
        (result) => {
          if (result.removed) {
            this.items.delete(item.id);
          } else if (this.items.has(item.id)) {
            item.state = 'consuming';
          }
          this.onChange();
        },
        () => {
          // Best-effort cancellation of a message that had not yet received a runtime ID.
        },
      );
    }
  }

  handleUserMessageDelta(event: unknown): { initial: boolean; message: Message | null } {
    if (!event || typeof event !== 'object' || Array.isArray(event)) {
      return { initial: false, message: null };
    }
    const record = event as Record<string, unknown>;
    if (record.message_type !== 'user_message') return { initial: false, message: null };

    const otid = nonemptyString(record.otid);
    const clientId = nonemptyString(record.client_message_id);
    const messageId = nonemptyString(record.id);
    const correlationId = otid ?? clientId;
    const ids = [otid, clientId, messageId].filter((id) => id !== undefined);
    const replayed = ids.some((id) => this.seenUserIds.has(id));
    for (const id of ids) this.seenUserIds.add(id);
    if (replayed) return { initial: false, message: null };

    const rawText = extractContentText(record.content);
    if (rawText && messageId) {
      // Letta can emit a synthetic dequeue echo and a stored user message for
      // the same input. Pair the two representations once if an OTID is absent.
      const synthetic = messageId.startsWith('user-msg-');
      const counterpart = this.unmatchedEchoes.findIndex(
        (echo) =>
          echo.synthetic !== synthetic &&
          echo.text === rawText &&
          (!echo.correlationId || !correlationId),
      );
      if (counterpart !== -1) {
        this.unmatchedEchoes.splice(counterpart, 1);
        return { initial: false, message: null };
      }
      this.unmatchedEchoes.push({ text: rawText, synthetic, correlationId });
    }

    const initial =
      (this.initialOtid !== undefined && ids.includes(this.initialOtid)) ||
      (!correlationId && Boolean(rawText) && rawText === this.initialText);
    if (initial || rawText) this.initialText = undefined;
    if (initial) return { initial: true, message: null };

    let maxSeq = this.lastDeliveredMaxSeq;
    const consuming: TrackedQueueItem[] = [];
    for (const item of this.items.values()) {
      if (item.state === 'sent' || item.state === 'queued' || item.state === 'consuming') {
        if (item.seq > maxSeq) maxSeq = item.seq;
      }
      if (item.state === 'consuming') consuming.push(item);
    }
    this.lastDeliveredMaxSeq = maxSeq;

    const matched =
      ids.map((id) => this.findTracked(id)).find(Boolean) ??
      (!correlationId && rawText
        ? consuming.find((item) => extractContentText(item.content) === rawText)
        : undefined);
    if (matched) this.items.delete(matched.id);
    for (const item of consuming) this.items.delete(item.id);

    const coalescedCount = consuming.length + (matched && !consuming.includes(matched) ? 1 : 0);
    const fallbackText =
      coalescedCount === 1 && matched
        ? matched.transcriptText
        : [
            ...new Set(
              [matched, ...consuming].filter((item): item is TrackedQueueItem => Boolean(item)),
            ),
          ]
            .map((item) => item.transcriptText)
            .join('\n\n');
    const text =
      coalescedCount === 1 && matched && matched.transcriptText.includes('📎 ')
        ? matched.transcriptText
        : rawText || fallbackText;

    this.onChange();
    const images =
      contentImages(record.content) ??
      [...new Set([matched, ...consuming])].flatMap((item) => item?.images ?? []);
    if (!text && !images.length) return { initial: false, message: null };
    const id = matched?.id ?? correlationId ?? messageId ?? randomUUID();
    return {
      initial: false,
      message: { id, role: 'user', text, ...(images.length ? { images } : {}) },
    };
  }

  prepareNextTurn(): { continue: boolean; fallbackUserMessages: Message[] } {
    this.initialText = undefined;
    this.unmatchedEchoes.length = 0;
    for (const item of [...this.items.values()]) {
      if (item.expectedInCurrentTurn) this.items.delete(item.id);
    }
    if (this.closed) return { continue: false, fallbackUserMessages: [] };

    const remaining = [...this.items.values()].filter(
      (item) =>
        item.state === 'pending_send' ||
        item.state === 'sent' ||
        item.state === 'queued' ||
        item.state === 'consuming',
    );
    if (remaining.length === 0 && this.externalItems.size === 0) {
      return { continue: false, fallbackUserMessages: [] };
    }

    this.lastDeliveredMaxSeq = 0;
    const fallbackUserMessages: Message[] = [];
    for (const item of remaining) {
      item.expectedInCurrentTurn = true;
      if (item.state === 'sent' || item.state === 'consuming') {
        fallbackUserMessages.push({
          id: item.id,
          role: 'user',
          text: item.transcriptText,
          ...(item.images ? { images: item.images } : {}),
        });
      }
    }
    return { continue: true, fallbackUserMessages };
  }

  async clearOnStop() {
    this.closed = true;
    const runtimeIds = new Set<string>();
    for (const item of this.items.values()) {
      if (item.runtimeItemId) runtimeIds.add(item.runtimeItemId);
    }
    for (const id of this.externalItems.keys()) runtimeIds.add(id);
    this.items.clear();
    this.externalItems.clear();
    this.onChange();

    const remove = this.session?.removeQueuedMessage;
    if (!remove || runtimeIds.size === 0) return;
    await Promise.allSettled([...runtimeIds].map((id) => remove.call(this.session, id)));
  }

  private findTracked(itemId: string) {
    const direct = this.items.get(itemId);
    if (direct) return direct;
    for (const item of this.items.values()) {
      if (item.runtimeItemId === itemId) return item;
    }
    return undefined;
  }
}
