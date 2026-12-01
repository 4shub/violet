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
