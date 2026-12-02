import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { ConversationList } from './ConversationList';

it('moves an active chat to the top of Recent using its updated last message time', () => {
  const getTitles = (lastMessageAt: string) => {
    const html = renderToStaticMarkup(
      <ConversationList
        items={[
          { id: 'main', title: 'Main Chat', lastMessageAt: null, main: true },
          { id: 'pinned', title: 'Pinned chat', lastMessageAt: null, pinned: true },
          { id: 'yesterday', title: 'Yesterday', lastMessageAt: '2026-11-30T18:00:00Z' },
          { id: 'replied', title: 'Replied chat', lastMessageAt },
          { id: 'empty', title: 'Empty chat', lastMessageAt: null },
          { id: 'invalid', title: 'Unknown date', lastMessageAt: 'invalid' },
        ]}
        onSelect={vi.fn()}
        onAction={vi.fn()}
        onHideMainChat={vi.fn()}
        onContextMenu={vi.fn()}
        changing={false}
        isBusy={() => false}
      />,
    );
    return Array.from(html.matchAll(/class="conversation-title">([^<]+)/g), ([, title]) => title);
  };

  expect(getTitles('2026-11-28T18:00:00Z')).toEqual([
    'Main Chat',
    'Pinned chat',
    'Yesterday',
    'Replied chat',
    'Empty chat',
    'Unknown date',
  ]);
  expect(getTitles('2026-12-01T18:00:00Z')).toEqual([
    'Main Chat',
    'Pinned chat',
    'Replied chat',
    'Yesterday',
    'Empty chat',
    'Unknown date',
  ]);
});

it('shows a spinner and running description only for busy conversations', () => {
  const html = renderToStaticMarkup(
    <ConversationList
      items={[
        { id: 'main', title: 'Main Chat', lastMessageAt: null, main: true },
        { id: 'pinned', title: 'Pinned chat', lastMessageAt: '2026-12-01T18:00:00Z', pinned: true },
        { id: 'running', title: 'Running chat', lastMessageAt: '2026-12-01T18:00:00Z' },
        { id: 'idle', title: 'Idle chat', lastMessageAt: '2026-11-30T18:00:00Z' },
      ]}
      onSelect={vi.fn()}
      onAction={vi.fn()}
      onHideMainChat={vi.fn()}
      onContextMenu={vi.fn()}
      changing={false}
      isBusy={(id) => id === 'running' || id === 'pinned'}
    />,
  );

  const buttons = Array.from(
    html.matchAll(/<button[^>]*class="selection-row-button"[^>]*>.*?<\/button>/g),
    ([match]) => match,
  );
  const byTitle = (title: string) => {
    const button = buttons.find((markup) => markup.includes(`aria-label="${title}"`));
    expect(button).toBeDefined();
    return button ?? '';
  };

  expect(byTitle('Running chat')).toContain('class="conversation-spinner"');
  expect(byTitle('Running chat')).toMatch(/aria-description="Running · /);
  expect(byTitle('Pinned chat')).toContain('class="conversation-spinner"');
  expect(byTitle('Pinned chat')).toMatch(/aria-description="Pinned · Running · /);
  expect(byTitle('Main Chat')).not.toContain('class="conversation-spinner"');
  expect(byTitle('Idle chat')).not.toContain('class="conversation-spinner"');
  expect(byTitle('Idle chat')).not.toContain('Running');
});
