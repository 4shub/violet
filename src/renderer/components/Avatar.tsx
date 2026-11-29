import PixelAvatar from 'boring-avatars';
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import type { Agent, ChatApi } from '../../shared/chat';
import { useResource } from '../use-resource';

const palette = [
  'var(--avatar-pixel-1)',
  'var(--avatar-pixel-2)',
  'var(--avatar-pixel-3)',
  'var(--avatar-pixel-4)',
  'var(--avatar-pixel-5)',
];

export const AgentAvatarLoader = createContext<ChatApi['getAgentAvatar']>(undefined);
const noAvatar = () => Promise.resolve(undefined);

export function Avatar({
  agent,
  small = false,
  working = false,
}: {
  agent: Agent;
  small?: boolean;
  working?: boolean;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const load = useContext(AgentAvatarLoader);
  const [visible, setVisible] = useState(false);
  const [failedImage, setFailedImage] = useState<string>();
  const needsCloudImage = Boolean(load && !agent.avatar);
  const remote = useResource(load ?? noAvatar, needsCloudImage && visible ? agent.id : undefined);
  const image = agent.avatar ?? (remote.result.status === 'ready' ? remote.result.data : undefined);

  useEffect(() => {
    if (!needsCloudImage || visible || !ref.current) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) setVisible(true);
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [needsCloudImage, visible]);

  return (
    <span ref={ref} className={`avatar ${small ? 'avatar-small' : ''}`} aria-hidden="true">
      <span className="avatar-art">
        {image && image !== failedImage ? (
          <img src={image} alt="" onError={() => setFailedImage(image)} />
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
