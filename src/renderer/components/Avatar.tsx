import PixelAvatar from 'boring-avatars';
import type { Agent } from '../../shared/chat';

const palette = [
  'var(--avatar-pixel-1)',
  'var(--avatar-pixel-2)',
  'var(--avatar-pixel-3)',
  'var(--avatar-pixel-4)',
  'var(--avatar-pixel-5)',
];

export function Avatar({
  agent,
  small = false,
  working = false,
}: {
  agent: Agent;
  small?: boolean;
  working?: boolean;
}) {
  return (
    <span className={`avatar ${small ? 'avatar-small' : ''}`} aria-hidden="true">
      <span className="avatar-art">
        {agent.avatar ? (
          <img src={agent.avatar} alt="" />
        ) : (
          <PixelAvatar name={agent.id} colors={palette} variant="pixel" square />
        )}
      </span>
      {working && (
        <span className="agent-activity">
          <span />
          <span />
          <span />
          <span />
        </span>
      )}
    </span>
  );
}
