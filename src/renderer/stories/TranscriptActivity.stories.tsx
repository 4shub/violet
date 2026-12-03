import type { Meta, StoryObj } from '@storybook/react-vite';
import type { Message } from '../../shared/chat';
import { Transcript } from '../components/Transcript';
import { palettes, type Appearance } from './theme-dials';

const prompt: Message = { id: 'prompt', role: 'user', text: 'Can you check the README?' };
const reasoning: Message = {
  id: 'reasoning',
  role: 'reasoning',
  text: 'I’ll read the README and check the setup instructions.',
  startedAt: 1_000,
  finishedAt: 2_000,
};
const tool: Extract<Message, { role: 'tool' }> = {
  id: 'read',
  role: 'tool',
  name: 'Read',
  argumentsText: '{"file_path":"/workspace/README.md"}',
  argumentsComplete: true,
  startedAt: 2_000,
};

const messagesByState = {
  Waiting: [prompt],
  Thinking: [prompt, reasoning],
  Working: [prompt, reasoning, tool],
  Completed: [
    prompt,
    reasoning,
    { ...tool, finishedAt: 4_000, result: { content: 'Setup: run npm ci.', isError: false } },
    { id: 'reply', role: 'assistant', text: 'The README says to start with `npm ci`.' },
  ],
} satisfies Record<string, Message[]>;

function Preview({
  state,
  appearance,
  shimmerDuration,
}: {
  state: keyof typeof messagesByState;
  appearance: 'system' | Appearance;
  shimmerDuration: number;
}) {
  const tokens = {
    ...(appearance === 'system' ? {} : palettes[appearance]),
    '--thinking-shimmer-duration': `${shimmerDuration}s`,
  };

  return (
    <div
      style={{
        ...tokens,
        display: 'flex',
        height: 'min(540px, 100dvh)',
        paddingBlock: 24,
        background: 'var(--color-canvas)',
        color: 'var(--color-text)',
        colorScheme: 'var(--color-scheme)',
      }}
    >
      <Transcript
        key={state}
        agent={{ id: 'agent-preview', name: 'Violet Developer' }}
        messages={messagesByState[state]}
        busy={state !== 'Completed'}
        loading={false}
        onAnswerQuestion={() => false}
      />
    </div>
  );
}

const meta = {
  title: 'Transcript/Activity Shimmer',
  component: Preview,
  argTypes: {
    state: { control: 'select', options: Object.keys(messagesByState) },
    appearance: { control: 'select', options: ['system', 'light', 'dark'] },
    shimmerDuration: { control: { type: 'range', min: 0.5, max: 4, step: 0.1 } },
  },
  args: { state: 'Thinking', appearance: 'system', shimmerDuration: 1.5 },
} satisfies Meta<typeof Preview>;
export default meta;

type Story = StoryObj<typeof meta>;
export const Thinking: Story = {};
export const Working: Story = { args: { state: 'Working' } };
