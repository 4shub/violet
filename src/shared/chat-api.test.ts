import { expect, test } from 'vitest';
import { channels } from './chat';
import { createChatApi } from './chat-api';

test('forwards schedule changes using the positional IPC payload', async () => {
  const calls: unknown[][] = [];
  const api = createChatApi(
    <Result>(...args: unknown[]) => {
      calls.push(args);
      return Promise.resolve(undefined as Result);
    },
    () => () => {},
  );

  const scheduledFor = '2027-01-01T12:00:00.000Z';
  await api.changeSchedule('agent-1', 'schedule-1', { action: 'pause' });
  await api.changeSchedule('agent-1', 'schedule-1', { action: 'resume', scheduledFor });

  expect(calls).toEqual([
    [channels.changeSchedule, 'agent-1', 'schedule-1', 'pause', undefined],
    [channels.changeSchedule, 'agent-1', 'schedule-1', 'resume', scheduledFor],
  ]);
});
