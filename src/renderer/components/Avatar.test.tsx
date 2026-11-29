import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import type { Agent } from '../../shared/chat';
import { Avatar } from './Avatar';

function pixels(agent: Agent) {
  return renderToStaticMarkup(<Avatar agent={agent} />).match(/fill="var\(--avatar-pixel-\d\)"/g);
}

it('keeps the pixel pattern when an agent is renamed', () => {
  const atlas = pixels({ id: 'agent-local-atlas', name: 'Atlas' });
  expect(atlas?.length).toBeGreaterThan(0);
  expect(pixels({ id: 'agent-local-atlas', name: 'Renamed Atlas' })).toEqual(atlas);
  expect(pixels({ id: 'agent-local-lyra', name: 'Atlas' })).not.toEqual(atlas);
});
