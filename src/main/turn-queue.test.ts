import type { SDKQueueItem } from '@letta-ai/letta-agent-sdk';
import { describe, expect, it, vi } from 'vitest';
import type { ChatInput } from '../shared/chat';
import { TurnQueue, type QueueableSession } from './turn-queue';

function textInput(text: string): ChatInput {
  return { text, attachments: [] };
}

function sdkQueueItem(
  id: string,
  clientMessageId: string,
  content: unknown = 'Queued',
): SDKQueueItem {
  return {
    id,
    clientMessageId,
    kind: 'message',
    source: 'user',
    content,
    enqueuedAt: '2026-01-01T00:00:00Z',
  };
}

function mockSession() {
  const sent: Array<{ content: unknown; otid?: string }> = [];
  const removed: string[] = [];
  const send = vi.fn((content: unknown, options?: { otid?: string }) => {
    sent.push({ content, otid: options?.otid });
    return Promise.resolve();
  });
  const removeQueuedMessage = vi.fn((itemId: string) => {
    removed.push(itemId);
    return Promise.resolve({ itemId, removed: true });
  });
  const session: QueueableSession = { send, removeQueuedMessage };
  return { session, sent, removed, send, removeQueuedMessage };
}

describe('TurnQueue', () => {
  it('preserves image previews in queued fallback messages and user deltas', async () => {
    const queue = new TurnQueue(() => {});
    const { session } = mockSession();
    await queue.attachSession(session);
    await queue.enqueue(
      {
        text: 'Look at this',
        attachments: [{ name: 'photo.png', bytes: new Uint8Array([1, 2, 3]).buffer }],
      },
      'image-1',
    );
    const images = [{ name: 'photo.png', url: 'data:image/png;base64,AQID' }];
    expect(queue.prepareNextTurn().fallbackUserMessages).toEqual([
      { id: 'image-1', role: 'user', text: 'Look at this\n📎 photo.png', images },
    ]);
    expect(
      queue.handleUserMessageDelta({
        message_type: 'user_message',
        otid: 'image-1',
        content: 'Look at this',
      }).message,
    ).toEqual({ id: 'image-1', role: 'user', text: 'Look at this\n📎 photo.png', images });
  });

  it('buffers items queued before attachSession, supports instant unqueue, and flushes remaining FIFO', async () => {
    const onChange = vi.fn();
    const queue = new TurnQueue(onChange);

    const first = await queue.enqueue(textInput('First queued'), 'id-1');
    const second = await queue.enqueue(textInput('Second queued'), 'id-2');
    expect(first).toEqual({ id: 'id-1', text: 'First queued' });
    expect(second).toEqual({ id: 'id-2', text: 'Second queued' });
    expect(queue.snapshot()).toEqual([
      { id: 'id-1', text: 'First queued' },
      { id: 'id-2', text: 'Second queued' },
    ]);

    expect(await queue.unqueue('id-1')).toBe(true);
    expect(queue.snapshot()).toEqual([{ id: 'id-2', text: 'Second queued' }]);

    const { session, sent } = mockSession();
    await queue.attachSession(session);
    expect(sent).toEqual([{ content: 'Second queued', otid: 'id-2' }]);
  });

  it('sends immediately once attached and removes via session.removeQueuedMessage', async () => {
    const onChange = vi.fn();
    const queue = new TurnQueue(onChange);
    const { session, sent, removed } = mockSession();
    await queue.attachSession(session);

    await queue.enqueue(textInput('Follow up'), 'otid-1');
    expect(sent).toEqual([{ content: 'Follow up', otid: 'otid-1' }]);
    expect(queue.snapshot()).toEqual([{ id: 'otid-1', text: 'Follow up' }]);

    queue.handleQueueUpdate([sdkQueueItem('runtime-1', 'otid-1', 'Follow up')]);
    expect(queue.snapshot()).toEqual([{ id: 'otid-1', text: 'Follow up' }]);

    expect(await queue.unqueue('otid-1')).toBe(true);
    expect(removed).toEqual(['runtime-1']);
    expect(queue.snapshot()).toEqual([]);
    expect(queue.prepareNextTurn()).toEqual({ continue: false, fallbackUserMessages: [] });
  });

  it('cancels an item unqueued before queue_update delivers its runtime ID', async () => {
    const queue = new TurnQueue(() => {});
    const { session, removeQueuedMessage } = mockSession();
    await queue.attachSession(session);

    await queue.enqueue(textInput('Cancel early'), 'otid-early');
    expect(await queue.unqueue('otid-early')).toBe(true);
    expect(queue.snapshot()).toEqual([]);
    expect(removeQueuedMessage).not.toHaveBeenCalled();

    queue.handleQueueUpdate([sdkQueueItem('runtime-early', 'otid-early', 'Cancel early')]);
    await Promise.resolve();
    expect(removeQueuedMessage).toHaveBeenCalledWith('runtime-early');
    expect(queue.snapshot()).toEqual([]);
    expect(queue.prepareNextTurn()).toEqual({ continue: false, fallbackUserMessages: [] });
  });

  it('handles mid-turn steering when user_message delta arrives before queue_update', async () => {
    const queue = new TurnQueue(() => {});
    const { session } = mockSession();
    await queue.attachSession(session);

    await queue.enqueue(textInput('First steer'), 'otid-1');
    await queue.enqueue(textInput('Second steer'), 'otid-2');
    queue.handleQueueUpdate([
      sdkQueueItem('q-1', 'otid-1', 'First steer'),
      sdkQueueItem('q-2', 'otid-2', 'Second steer'),
    ]);

    // letta-code emits stream_delta (user_message) synchronously before microtask queue_update.
    const delta = queue.handleUserMessageDelta({
      message_type: 'user_message',
      otid: 'otid-1',
      content: 'First steer\n\nSecond steer',
    });
    expect(delta).toEqual({
      initial: false,
      message: {
        id: 'otid-1',
        role: 'user',
        text: 'First steer\n\nSecond steer',
      },
    });

    queue.handleQueueUpdate([]);
    expect(queue.snapshot()).toEqual([]);
    expect(queue.prepareNextTurn()).toEqual({ continue: false, fallbackUserMessages: [] });
  });

  it('continues streaming for post-turn drain when queue_update clears before result', async () => {
    const queue = new TurnQueue(() => {});
    const { session } = mockSession();
    await queue.attachSession(session);

    await queue.enqueue(textInput('Next turn'), 'otid-next');
    queue.handleQueueUpdate([sdkQueueItem('q-next', 'otid-next', 'Next turn')]);

    // Turn 1 ends and queue pump emits update_queue: [] before result; user_message is deferred to turn 2.
    queue.handleQueueUpdate([]);
    expect(queue.snapshot()).toEqual([]);

    const next = queue.prepareNextTurn();
    expect(next.continue).toBe(true);
    expect(next.fallbackUserMessages).toEqual([
      { id: 'otid-next', role: 'user', text: 'Next turn' },
    ]);

    const delivered = queue.handleUserMessageDelta({
      message_type: 'user_message',
      otid: 'otid-next',
      content: 'Next turn',
    });
    expect(delivered).toEqual({
      initial: false,
      message: { id: 'otid-next', role: 'user', text: 'Next turn' },
    });
    expect(queue.prepareNextTurn()).toEqual({ continue: false, fallbackUserMessages: [] });
  });

  it('ignores initial turn queue_update and user_message delta and waits to flush until turn starts', async () => {
    const queue = new TurnQueue(() => {});
    const { session, sent } = mockSession();
    queue.setInitialMessage('otid-initial', 'Initial turn');
    await queue.attachSession(session, { waitForTurnStart: true });

    await queue.enqueue(textInput('Queued right away'), 'otid-queued');
    expect(sent).toEqual([]);
    expect(queue.snapshot()).toEqual([{ id: 'otid-queued', text: 'Queued right away' }]);

    queue.handleQueueUpdate([sdkQueueItem('q-init', 'otid-initial', 'Initial turn')]);
    expect(queue.snapshot()).toEqual([{ id: 'otid-queued', text: 'Queued right away' }]);

    const initialDelta = queue.handleUserMessageDelta({
      message_type: 'user_message',
      otid: 'otid-initial',
      content: 'Initial turn',
    });
    expect(initialDelta).toEqual({ initial: true, message: null });

    await queue.markInitialTurnStarted();
    expect(sent).toEqual([{ content: 'Queued right away', otid: 'otid-queued' }]);
  });

  it.each([false, true])(
    'keeps one initial bubble with either echo order (stored first: %s)',
    (storedFirst) => {
      const queue = new TurnQueue(() => {});
      queue.setInitialMessage('initial', 'Hello');
      const synthetic = {
        message_type: 'user_message',
        id: 'user-msg-1',
        otid: 'initial',
        content: 'Hello',
      };
      const stored = {
        message_type: 'user_message',
        id: 'msg-1',
        otid: null,
        content: '<system-reminder>Context</system-reminder>\nHello',
      };
      const [first, second] = storedFirst ? [stored, synthetic] : [synthetic, stored];
      expect(queue.handleUserMessageDelta(first)).toEqual({ initial: true, message: null });
      expect(queue.handleUserMessageDelta(second).message).toBeNull();
      expect(queue.handleUserMessageDelta(stored).message).toBeNull();
    },
  );

  it('deduplicates a subagent echo and its persisted representation without swallowing repeats', () => {
    const queue = new TurnQueue(() => {});
    const note = { message_type: 'user_message', content: 'Subagent finished' };
    expect(
      queue.handleUserMessageDelta({ ...note, id: 'user-msg-1', otid: 'batch-1' }).message,
    ).toMatchObject({ id: 'batch-1', text: note.content });
    expect(queue.handleUserMessageDelta({ ...note, id: 'msg-1' }).message).toBeNull();
    expect(
      queue.handleUserMessageDelta({ ...note, id: 'msg-1', otid: 'server-1' }).message,
    ).toBeNull();
    expect(
      queue.handleUserMessageDelta({ ...note, id: 'msg-2', otid: 'server-1' }).message,
    ).toBeNull();
    expect(
      queue.handleUserMessageDelta({ ...note, id: 'msg-3', otid: 'server-2' }).message,
    ).toMatchObject({ id: 'server-2', text: note.content });
  });

  it('uses the queued fallback identity for a late echo without a client ID', async () => {
    const queue = new TurnQueue(() => {});
    await queue.attachSession(mockSession().session);
    await queue.enqueue(textInput('Next turn'), 'queued');
    queue.handleQueueUpdate([sdkQueueItem('runtime', 'queued', 'Next turn')]);
    queue.handleQueueUpdate([]);
    const { fallbackUserMessages } = queue.prepareNextTurn();

    const event = { message_type: 'user_message', id: 'msg-1', content: 'Next turn' };
    expect(queue.handleUserMessageDelta(event).message).toEqual(fallbackUserMessages[0]);
    expect(
      queue.handleUserMessageDelta({ ...event, id: 'user-msg-1', otid: 'queued' }).message,
    ).toBeNull();
  });

  it('continues for a third turn when a second queued item stays in queue_update during turn 2', async () => {
    const queue = new TurnQueue(() => {});
    const { session } = mockSession();
    await queue.attachSession(session);

    await queue.enqueue(textInput('Turn 2'), 'otid-2');
    await queue.enqueue(textInput('Turn 3'), 'otid-3');
    queue.handleQueueUpdate([
      sdkQueueItem('q-2', 'otid-2', 'Turn 2'),
      sdkQueueItem('q-3', 'otid-3', 'Turn 3'),
    ]);

    expect(queue.prepareNextTurn().continue).toBe(true);
    queue.handleUserMessageDelta({
      message_type: 'user_message',
      otid: 'otid-2',
      content: 'Turn 2',
    });
    queue.handleQueueUpdate([sdkQueueItem('q-3', 'otid-3', 'Turn 3')]);
    expect(queue.snapshot()).toEqual([{ id: 'otid-3', text: 'Turn 3' }]);

    expect(queue.prepareNextTurn().continue).toBe(true);
    queue.handleUserMessageDelta({
      message_type: 'user_message',
      otid: 'otid-3',
      content: 'Turn 3',
    });
    queue.handleQueueUpdate([]);
    expect(queue.prepareNextTurn().continue).toBe(false);
  });

  it('clears queued items on stop and removes them from the runtime', async () => {
    const queue = new TurnQueue(() => {});
    const { session, removed } = mockSession();
    await queue.attachSession(session);

    await queue.enqueue(textInput('Queued before stop'), 'otid-stop');
    queue.handleQueueUpdate([sdkQueueItem('q-stop', 'otid-stop', 'Queued before stop')]);

    await queue.clearOnStop();
    expect(removed).toEqual(['q-stop']);
    expect(queue.snapshot()).toEqual([]);
    expect(queue.prepareNextTurn()).toEqual({ continue: false, fallbackUserMessages: [] });
    expect(await queue.enqueue(textInput('After stop'))).toBeNull();
  });

  it('keeps tracking an item when removeQueuedMessage reports it was already dequeued', async () => {
    const queue = new TurnQueue(() => {});
    const { session, removeQueuedMessage } = mockSession();
    removeQueuedMessage.mockResolvedValueOnce({ itemId: 'q-race', removed: false });
    await queue.attachSession(session);

    await queue.enqueue(textInput('Too late to cancel'), 'otid-race');
    queue.handleQueueUpdate([sdkQueueItem('q-race', 'otid-race', 'Too late to cancel')]);

    expect(await queue.unqueue('otid-race')).toBe(false);
    expect(queue.snapshot()).toEqual([]);
    expect(queue.prepareNextTurn().continue).toBe(true);
  });

  it('projects and unqueues external runtime queue items', async () => {
    const queue = new TurnQueue(() => {});
    const { session, removed } = mockSession();
    await queue.attachSession(session);

    queue.handleQueueUpdate([sdkQueueItem('ext-1', 'ext-cm-1', 'From another client')]);
    expect(queue.snapshot()).toEqual([{ id: 'ext-1', text: 'From another client' }]);

    expect(await queue.unqueue('ext-1')).toBe(true);
    expect(removed).toEqual(['ext-1']);
    expect(queue.snapshot()).toEqual([]);
  });

  it('rejects invalid binary attachments before modifying the queue', async () => {
    const queue = new TurnQueue(() => {});
    await expect(
      queue.enqueue({
        text: '',
        attachments: [{ name: 'bad.pdf', bytes: new TextEncoder().encode('%PDF-1.7').buffer }],
      }),
    ).rejects.toThrow(/not a supported image or plain text file/);
    expect(queue.snapshot()).toEqual([]);
  });
});
