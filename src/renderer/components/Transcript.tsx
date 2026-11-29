import { useLayoutEffect, useRef } from 'react';
import type { Agent, Message } from '../../shared/chat';
import { Avatar } from './Avatar';
import { PaneMessage } from './PaneMessage';

export function Transcript({
  agent,
  messages,
  busy,
  loading,
}: {
  agent: Agent;
  messages: readonly Message[];
  busy: boolean;
  loading: boolean;
}) {
  const container = useRef<HTMLDivElement>(null);
  const follow = useRef(true);

  useLayoutEffect(() => {
    const view = container.current;
    if (view && follow.current) view.scrollTop = view.scrollHeight;
  }, [messages, busy]);

  return (
    <div
      className="transcript"
      ref={container}
      aria-label="Conversation messages"
      onScroll={(event) => {
        const { scrollTop, scrollHeight, clientHeight } = event.currentTarget;
        follow.current = scrollHeight - clientHeight - scrollTop < 90;
      }}
    >
      {!messages.length ? (
        <div className="chat-empty">
          <Avatar agent={agent} />
          <PaneMessage title={loading ? 'Loading messages…' : `Chat with ${agent.name}`}>
            {!loading && 'Send a message to start the conversation.'}
          </PaneMessage>
        </div>
      ) : (
        <div className="transcript-content">
          {messages.map(({ id, role, text }) => (
            <article key={id} className={`message message-${role}`}>
              {role === 'assistant' && <Avatar agent={agent} small />}
              <div>
                <div className="message-author">{role === 'user' ? 'You' : agent.name}</div>
                <div className="message-text">{text}</div>
              </div>
            </article>
          ))}
          {busy && (
            <div className="typing" role="status">
              Responding…
            </div>
          )}
        </div>
      )}
    </div>
  );
}
