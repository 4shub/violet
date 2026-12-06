import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { Message } from '../../shared/chat';
import { ActivityGroup, ChatMessage, groupMessages, type MessageGroup } from './Transcript';

describe('groupMessages', () => {
  it('groups notifications with adjacent activity without crossing chat rows', () => {
    const notification = (id: string): Message => ({ id, role: 'notification', summary: 'Update' });
    expect(
      groupMessages([
        notification('n1'),
        notification('n2'),
        { id: 'u1', role: 'user', text: 'Hello' },
        notification('n3'),
        { id: 'r1', role: 'reasoning', text: 'Thinking' },
        notification('n4'),
      ]).map((group) => group.map(({ id }) => id)),
    ).toEqual([['n1', 'n2'], ['u1'], ['n3', 'r1', 'n4']]);
  });

  it('merges interleaved thinking and tool calls into one activity group', () => {
    const messages: Message[] = [
      { id: 'u1', role: 'user', text: 'Check the repo' },
      { id: 'r1', role: 'reasoning', text: 'Read README first.' },
      { id: 't1', role: 'tool', name: 'Read', argumentsComplete: true },
      { id: 'r2', role: 'reasoning', text: 'Now run the tests.' },
      { id: 't2', role: 'tool', name: 'Bash', argumentsComplete: true },
      { id: 'a1', role: 'assistant', text: 'All tests passed.' },
      { id: 'r3', role: 'reasoning', text: 'Follow-up thought.' },
    ];

    const groups = groupMessages(messages);
    expect(groups.map((group) => group.map(({ id }) => id))).toEqual([
      ['u1'],
      ['r1', 't1', 'r2', 't2'],
      ['a1'],
      ['r3'],
    ]);
  });
});

describe('ActivityGroup', () => {
  it('renders interleaved notifications, thinking, and tool calls inside one Worked collapsible', () => {
    const group: MessageGroup = [
      {
        id: 'r1',
        role: 'reasoning',
        text: 'First check the file.',
        startedAt: 1_000,
        finishedAt: 3_000,
      },
      {
        id: 't1',
        role: 'tool',
        name: 'Read',
        argumentsText: '{"file_path":"/workspace/README.md"}',
        argumentsComplete: true,
        startedAt: 3_000,
        finishedAt: 9_000,
        result: { content: 'ok', isError: false },
      },
      {
        id: 'n1',
        role: 'notification',
        summary: 'Job started',
        source: 'Monitor',
        detail: 'Running desktop checks.',
      },
      {
        id: 'r2',
        role: 'reasoning',
        text: 'Now search the notes.',
        startedAt: 9_000,
        finishedAt: 13_000,
      },
      { id: 'n2', role: 'notification', summary: 'Job done', startedAt: 3_600_000 },
    ];

    const html = renderToStaticMarkup(
      <ActivityGroup
        group={group}
        next={{ id: 'a1', role: 'assistant', text: 'Done.', startedAt: 3_601_000 }}
        busy={false}
        expanded={new Set(['r1', 'notification:n1'])}
        onToggle={vi.fn()}
      />,
    );

    expect(html).toContain('open=""');
    expect(html).toContain(
      '<summary><span class="activity-ring" aria-hidden="true"></span>Worked for 12 seconds</summary>',
    );
    expect(html.indexOf('First check the file.')).toBeLessThan(html.indexOf('Read'));
    expect(html.indexOf('Read')).toBeLessThan(html.indexOf('Monitor: Job started'));
    expect(html).toContain(
      '<details class="activity-notification" open=""><summary>Monitor: Job started</summary>',
    );
    expect(html).toContain('<pre>Running desktop checks.</pre>');
    expect(html.indexOf('Monitor: Job started')).toBeLessThan(
      html.indexOf('Now search the notes.'),
    );
  });

  it('uses the activity disclosure for a notification-only group without implying work', () => {
    const html = renderToStaticMarkup(
      <ActivityGroup
        group={[
          { id: 'n1', role: 'notification', summary: 'Job started' },
          { id: 'n2', role: 'notification', summary: 'Job done', detail: 'Job done' },
        ]}
        busy={false}
        expanded={new Set()}
        onToggle={vi.fn()}
      />,
    );

    expect(html).toContain('<details class="message-activity">');
    expect(html).toContain('2 notifications</summary>');
    expect(html).toContain('<div class="activity-notification">Job done</div>');
    expect(html).not.toContain('<pre>');
  });

  it('uses Thought when a completed group has reasoning and notifications but no tools', () => {
    const group: MessageGroup = [
      { id: 'r1', role: 'reasoning', text: 'Just thinking.', startedAt: 1_000, finishedAt: 4_000 },
      { id: 'n1', role: 'notification', summary: 'Job done' },
    ];

    const html = renderToStaticMarkup(
      <ActivityGroup
        group={group}
        next={{ id: 'a1', role: 'assistant', text: 'Done.', startedAt: 4_000 }}
        busy={false}
        expanded={new Set()}
        onToggle={vi.fn()}
      />,
    );

    expect(html).not.toContain('open=""');
    expect(html).toContain(
      '<summary><span class="activity-ring" aria-hidden="true"></span>Thought for 3 seconds</summary>',
    );
  });

  it('does not leak a much later message timestamp onto an earlier saved reasoning entry', () => {
    const group: MessageGroup = [
      { id: 'r1', role: 'reasoning', text: 'Look up the doc.', startedAt: 1_000 },
      {
        id: 't1',
        role: 'tool',
        name: 'get_document',
        argumentsComplete: true,
        startedAt: 2_000,
        finishedAt: 6_000,
        result: { content: 'not found', isError: true },
      },
    ];

    const html = renderToStaticMarkup(
      <ActivityGroup
        group={group}
        next={{ id: 'u2', role: 'user', text: 'Next day message', startedAt: 3_600_000 }}
        busy={false}
        expanded={new Set()}
        onToggle={vi.fn()}
      />,
    );

    expect(html).toContain('Worked for 5 seconds</summary>');
  });

  it('shows live tool labels and Thinking while active', () => {
    const reasoning: Message = {
      id: 'r1',
      role: 'reasoning',
      text: 'Check README.',
      startedAt: 1_000,
      finishedAt: 2_000,
    };
    const runningTool: Extract<Message, { role: 'tool' }> = {
      id: 't1',
      role: 'tool',
      name: 'Read',
      argumentsText: '{"file_path":"/workspace/README.md"}',
      argumentsComplete: true,
      startedAt: 2_000,
    };
    const finishedTool: Extract<Message, { role: 'tool' }> = {
      ...runningTool,
      finishedAt: 4_000,
      result: { content: 'ok', isError: false },
    };

    const duringTool = renderToStaticMarkup(
      <ActivityGroup
        group={[reasoning, runningTool, { id: 'n1', role: 'notification', summary: 'Job done' }]}
        busy
        expanded={new Set()}
        onToggle={vi.fn()}
      />,
    );
    expect(duringTool).toContain('activity-shimmer');
    expect(duringTool).toContain('activity-ring-working');
    expect(duringTool).toContain('Reading README.md');

    const afterToolWhileWaiting = renderToStaticMarkup(
      <ActivityGroup
        group={[reasoning, finishedTool]}
        busy
        expanded={new Set()}
        onToggle={vi.fn()}
      />,
    );
    expect(afterToolWhileWaiting).toContain('activity-shimmer');
    expect(afterToolWhileWaiting).not.toContain('activity-ring-working');
    expect(afterToolWhileWaiting).toContain('Thinking…');
  });
});

describe('ChatMessage', () => {
  const agent = { id: 'agent-1', name: 'Violet Developer' };

  it('never renders an empty You bubble for image-only or blank user messages', () => {
    const imageOnly = renderToStaticMarkup(
      <ChatMessage
        message={{
          id: 'u1',
          role: 'user',
          text: '',
          images: [{ name: 'shot.png', url: 'data:image/png;base64,AQID' }],
        }}
        agent={agent}
        expanded={new Set()}
        onToggle={vi.fn()}
      />,
    );
    expect(imageOnly).toContain('aria-label="Attached images"');
    expect(imageOnly).not.toContain('message-user');
    expect(imageOnly).not.toContain('>You<');

    const blank = renderToStaticMarkup(
      <ChatMessage
        message={{ id: 'u2', role: 'user', text: '   ' }}
        agent={agent}
        expanded={new Set()}
        onToggle={vi.fn()}
      />,
    );
    expect(blank).toBe('');
  });
});
