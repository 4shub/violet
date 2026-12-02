import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { ModelPicker } from './ModelPicker';

it('renders the current model in a hint tooltip instead of a native title', () => {
  const html = renderToStaticMarkup(
    <ModelPicker
      currentModel="anthropic/claude-sonnet-4-5"
      model=""
      disabled={false}
      onChange={vi.fn()}
    />,
  );

  expect(html).not.toContain('title=');
  expect(html).toContain(
    '<span popover="hint" role="tooltip" class="model-tooltip">anthropic/claude-sonnet-4-5</span>',
  );
});

it('prefers the chosen model over the conversation default and falls back when unset', () => {
  const overridden = renderToStaticMarkup(
    <ModelPicker
      currentModel="anthropic/claude-sonnet-4-5"
      model="openai/gpt-5"
      disabled={false}
      onChange={vi.fn()}
    />,
  );
  expect(overridden).toContain(
    '<span popover="hint" role="tooltip" class="model-tooltip">openai/gpt-5</span>',
  );

  const fallback = renderToStaticMarkup(
    <ModelPicker model="" disabled={false} onChange={vi.fn()} />,
  );
  expect(fallback).toContain(
    '<span popover="hint" role="tooltip" class="model-tooltip">Choose model</span>',
  );
});
