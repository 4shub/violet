import type { Meta, StoryObj } from '@storybook/react-vite';
import type { Message } from '../../shared/chat';
import { Transcript } from '../components/Transcript';

const monitorUpdates: Message[] = [
  { id: 'queued', role: 'notification', source: 'Monitor', summary: 'macOS job queued' },
  { id: 'running', role: 'notification', source: 'Monitor', summary: 'macOS job started' },
  {
    id: 'done',
    role: 'notification',
    source: 'Monitor',
    summary: 'macOS job completed',
    detail: 'Exit code: 0\nPassed all desktop checks.',
  },
];

function Preview({
  notifications,
  activity = [],
  busy = false,
}: {
  notifications: Message[];
  activity?: Message[];
  busy?: boolean;
}) {
  return (
    <div style={{ display: 'flex', height: 'min(540px, 100dvh)', paddingBlock: 24 }}>
      <Transcript
        agent={{ id: 'agent-preview', name: 'Violet Developer' }}
        messages={[
          { id: 'request', role: 'user', text: 'Can you watch the macOS rerun?' },
          {
            id: 'watching',
            role: 'assistant',
            text: 'Windows passed. I’m watching the macOS rerun.',
          },
          ...notifications,
          ...activity,
          ...(busy
            ? []
            : [{ id: 'reply', role: 'assistant', text: 'All three platforms passed.' } as const]),
        ]}
        busy={busy}
        loading={false}
        onAnswerQuestion={() => false}
      />
    </div>
  );
}

const meta = { title: 'Transcript/Notifications', component: Preview } satisfies Meta<
  typeof Preview
>;
export default meta;
type Story = StoryObj<typeof meta>;

const reasoning = {
  id: 'reasoning',
  role: 'reasoning',
  text: 'Check the rerun results before replying.',
  startedAt: 1_000,
  finishedAt: 3_000,
} satisfies Message;

export const Grouped: Story = {
  args: {
    notifications: monitorUpdates,
    activity: [
      reasoning,
      {
        id: 'check',
        role: 'tool',
        name: 'Read',
        argumentsText: '{"file_path":"/workspace/desktop-checks.log"}',
        argumentsComplete: true,
        startedAt: 3_000,
        finishedAt: 6_000,
        result: { content: 'All checks passed.', isError: false },
      },
    ],
  },
};
export const Thinking: Story = {
  args: { notifications: monitorUpdates, activity: [reasoning], busy: true },
};
export const Single: Story = {
  args: {
    notifications: [{ id: 'single', role: 'notification', summary: 'Background task finished' }],
  },
};
export const MixedSources: Story = {
  args: {
    notifications: [
      ...monitorUpdates,
      { id: 'other', role: 'notification', summary: 'Background task finished' },
    ],
  },
};
