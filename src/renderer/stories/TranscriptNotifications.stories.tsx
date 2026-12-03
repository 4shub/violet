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

function Preview({ notifications }: { notifications: Message[] }) {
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
          { id: 'reply', role: 'assistant', text: 'All three platforms passed.' },
        ]}
        busy={false}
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

export const Grouped: Story = { args: { notifications: monitorUpdates } };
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
