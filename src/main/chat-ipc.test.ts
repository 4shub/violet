import { beforeEach, describe, expect, it, vi } from 'vitest';
import { tmpdir } from 'node:os';
import { channels, type TurnResult } from '../shared/chat';
import { registerChatIpc } from './chat-ipc';
import type { LocalRuntime } from './local-runtime';

const { handlers } = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, ...args: unknown[]) => unknown>(),
}));

vi.mock('electron', () => ({
  app: { getPath: () => '/tmp/violet-test' },
  BrowserWindow: {},
  dialog: {},
  ipcMain: { handle: (channel: string, handler: never) => handlers.set(channel, handler) },
  safeStorage: {},
}));

const conversationId = 'conversation-test';
const input = { text: 'Hello', attachments: [], cwd: tmpdir() };

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}

function invoke(channel: string, ...args: unknown[]) {
  const handler = handlers.get(channel);
  if (!handler) throw new Error(`No handler for ${channel}`);
  return handler({ sender: { isDestroyed: () => false, send: vi.fn() } }, ...args);
}

function fixture() {
  const ready = vi.fn(async () => {});
  const send = vi.fn(async () => {});
  const abort = vi.fn(async () => {});
  const close = vi.fn();
  const session = {
    ready,
    send,
    abort,
    close,
    async *stream() {
      await Promise.resolve();
      yield { type: 'result', success: true };
    },
  };
  const resumeSession = vi.fn(() => session);
  const client = {
    conversations: { listMessages: vi.fn(() => Promise.resolve({ messages: [] })) },
  };
  const runtime = {
    client: vi.fn(() => Promise.resolve(client)),
    turnClient: vi.fn(() => Promise.resolve({ resumeSession })),
  };
  registerChatIpc(runtime as unknown as LocalRuntime, () => true);
  return {
    runtime,
    client,
    session,
    resumeSession,
    send: () => invoke(channels.send, conversationId, input) as Promise<TurnResult>,
    stop: () => invoke(channels.stop, conversationId) as Promise<void>,
  };
}

describe('chat Stop before streaming', () => {
  beforeEach(() => handlers.clear());

  it('cancels while the local client is starting and lets the next turn through', async () => {
    const chat = fixture();
    const startup = deferred<typeof chat.client>();
    chat.runtime.client.mockReturnValueOnce(startup.promise);

    const first = chat.send();
    await chat.stop();
    await expect(first).resolves.toEqual({ messages: null });
    await expect(chat.send()).resolves.toMatchObject({
      messages: [{ role: 'user', text: 'Hello' }],
    });
    startup.resolve(chat.client);
    await startup.promise;
    expect(chat.resumeSession).toHaveBeenCalledTimes(1);
    expect(chat.session.send).toHaveBeenCalledTimes(1);
  });

  it('cancels during session initialization without submitting a message', async () => {
    const chat = fixture();
    const initializing = deferred<void>();
    const ready = deferred<void>();
    chat.session.ready.mockImplementationOnce(() => {
      initializing.resolve();
      return ready.promise;
    });

    const result = chat.send();
    await Promise.race([initializing.promise, result]);
    await chat.stop();
    await expect(result).resolves.toEqual({ messages: [] });
    expect(chat.session.close).toHaveBeenCalledOnce();
    ready.resolve();
    await ready.promise;
    expect(chat.session.send).not.toHaveBeenCalled();
    expect(chat.session.abort).not.toHaveBeenCalled();
  });

  it('aborts a submitted request before the stream yields its first event', async () => {
    const chat = fixture();
    const streaming = deferred<void>();
    const aborted = deferred<void>();
    chat.session.abort.mockImplementationOnce(() => {
      aborted.resolve();
      return Promise.resolve();
    });
    chat.session.stream = async function* () {
      streaming.resolve();
      await aborted.promise;
      yield { type: 'result', success: false };
    };

    const result = chat.send();
    await Promise.race([streaming.promise, result]);
    await chat.stop();
    await expect(result).resolves.toMatchObject({ error: undefined });
    expect(chat.session.abort).toHaveBeenCalledOnce();
    expect(chat.session.close).toHaveBeenCalledOnce();
  });
});
