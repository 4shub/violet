import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import type { Project } from '../../shared/projects';
import { ConversationList } from './ConversationList';

const baseProps = {
  onSelect: vi.fn(),
  onAction: vi.fn(),
  onHideMainChat: vi.fn(),
  onContextMenu: vi.fn(),
  changing: false,
  isBusy: () => false,
};

function titlesIn(html: string) {
  return Array.from(html.matchAll(/class="conversation-title">([^<]+)/g), ([, title]) => title);
}

function listMarkup(html: string, ariaLabel: string) {
  const escaped = ariaLabel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return html.match(new RegExp(`<ul[^>]*aria-label="${escaped}"[^>]*>[\\s\\S]*?</ul>`))?.[0] ?? '';
}

it('moves an active chat to the top of Recent using its updated last message time', () => {
  const getTitles = (lastMessageAt: string) => {
    const html = renderToStaticMarkup(
      <ConversationList
        {...baseProps}
        items={[
          { id: 'main', title: 'Main Chat', lastMessageAt: null, main: true },
          { id: 'pinned', title: 'Pinned chat', lastMessageAt: null, pinned: true },
          { id: 'yesterday', title: 'Yesterday', lastMessageAt: '2026-11-30T18:00:00Z' },
          { id: 'replied', title: 'Replied chat', lastMessageAt },
          { id: 'empty', title: 'Empty chat', lastMessageAt: null },
          { id: 'invalid', title: 'Unknown date', lastMessageAt: 'invalid' },
        ]}
      />,
    );
    return titlesIn(html);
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
      {...baseProps}
      items={[
        { id: 'main', title: 'Main Chat', lastMessageAt: null, main: true },
        { id: 'pinned', title: 'Pinned chat', lastMessageAt: '2026-12-01T18:00:00Z', pinned: true },
        { id: 'running', title: 'Running chat', lastMessageAt: '2026-12-01T18:00:00Z' },
        { id: 'idle', title: 'Idle chat', lastMessageAt: '2026-11-30T18:00:00Z' },
      ]}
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

it('shows project chats in both their project and Recent, but deduplicates pinned chats while preserving project membership', () => {
  const projects: Project[] = [
    {
      id: 'proj-1',
      name: 'Violet',
      directory: '/Users/demo/Developer/violet',
      device: 'current',
      conversationIds: ['proj-chat', 'pinned-proj-chat'],
      createdAt: '2026-12-01T00:00:00Z',
    },
  ];

  const pinnedHtml = renderToStaticMarkup(
    <ConversationList
      {...baseProps}
      projects={projects}
      items={[
        {
          id: 'proj-chat',
          title: 'Sidebar work',
          lastMessageAt: '2026-12-01T18:00:00Z',
        },
        {
          id: 'pinned-proj-chat',
          title: 'Release checklist',
          lastMessageAt: '2026-12-01T19:00:00Z',
          pinned: true,
        },
        {
          id: 'other-chat',
          title: 'General chat',
          lastMessageAt: '2026-12-01T17:00:00Z',
        },
      ]}
    />,
  );

  expect(titlesIn(listMarkup(pinnedHtml, 'Pinned'))).toEqual(['Release checklist']);
  expect(titlesIn(listMarkup(pinnedHtml, 'Violet conversations'))).toEqual(['Sidebar work']);
  expect(titlesIn(listMarkup(pinnedHtml, 'Recent'))).toEqual(['Sidebar work', 'General chat']);

  const unpinnedHtml = renderToStaticMarkup(
    <ConversationList
      {...baseProps}
      projects={projects}
      items={[
        {
          id: 'proj-chat',
          title: 'Sidebar work',
          lastMessageAt: '2026-12-01T18:00:00Z',
        },
        {
          id: 'pinned-proj-chat',
          title: 'Release checklist',
          lastMessageAt: '2026-12-01T19:00:00Z',
          pinned: false,
        },
        {
          id: 'other-chat',
          title: 'General chat',
          lastMessageAt: '2026-12-01T17:00:00Z',
        },
      ]}
    />,
  );

  expect(listMarkup(unpinnedHtml, 'Pinned')).toBe('');
  expect(titlesIn(listMarkup(unpinnedHtml, 'Violet conversations'))).toEqual([
    'Release checklist',
    'Sidebar work',
  ]);
  expect(titlesIn(listMarkup(unpinnedHtml, 'Recent'))).toEqual([
    'Release checklist',
    'Sidebar work',
    'General chat',
  ]);
});

it('collapses project conversations and hides the Projects section in single view', () => {
  const projects: Project[] = [
    {
      id: 'proj-1',
      name: 'Violet',
      directory: '/Users/demo/Developer/violet',
      device: 'current',
      conversationIds: ['proj-chat'],
      createdAt: '2026-12-01T00:00:00Z',
    },
  ];
  const items = [{ id: 'proj-chat', title: 'Sidebar work', lastMessageAt: '2026-12-01T18:00:00Z' }];

  const collapsedHtml = renderToStaticMarkup(
    <ConversationList
      {...baseProps}
      projects={projects}
      collapsedProjects={new Set(['proj-1'])}
      items={items}
    />,
  );
  expect(titlesIn(listMarkup(collapsedHtml, 'Violet conversations'))).toEqual([]);
  expect(titlesIn(listMarkup(collapsedHtml, 'Recent'))).toEqual(['Sidebar work']);

  const singleViewHtml = renderToStaticMarkup(
    <ConversationList {...baseProps} sidebarDisplay="single" projects={projects} items={items} />,
  );
  expect(singleViewHtml).not.toContain('aria-label="Projects"');
  expect(singleViewHtml).toContain('aria-label="Sidebar display options"');
  expect(titlesIn(listMarkup(singleViewHtml, 'Recent'))).toEqual(['Sidebar work']);
});
