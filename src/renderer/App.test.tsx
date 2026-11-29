import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { App } from './App';

describe('App', () => {
  it('renders the conversation heading and labels the new chat icon', () => {
    const markup = renderToStaticMarkup(<App />);

    expect(markup).toContain('aria-label="Agents"');
    expect(markup).toContain('aria-label="Conversation selector"');
    expect(markup).toContain('aria-label="Chat"');
    expect(markup).toContain('<h2>Chats</h2>');
    expect(markup).toContain('aria-label="Window toolbar"');
    expect(markup).toContain('aria-label="New Chat"');
  });
});
