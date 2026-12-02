import { useEffect, useState, type ReactNode } from 'react';
import type { Conversation, ConversationAction } from '../../shared/chat';
import type { ContextMenuTarget } from './ContextMenu';
import { SelectionList } from './SelectionList';

const relativeTime = new Intl.RelativeTimeFormat();

function PinIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m10 2 4 4-2 1-2 3v2L4 6h2l3-2 1-2ZM7 9l-4 4" />
    </svg>
  );
}

function SpinnerIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle
        className="conversation-spinner-track"
        cx="8"
        cy="8"
        r="6"
        stroke="currentColor"
        strokeWidth="1.75"
      />
      <path
        d="M8 2a6 6 0 0 1 5.196 9"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

function lastMessageLabel(timestamp: number, now: number) {
  if (!Number.isFinite(timestamp)) return undefined;
  const elapsedMinutes = Math.floor((now - timestamp) / 60_000);
  if (elapsedMinutes < 1) return 'Just now';
  if (elapsedMinutes < 60) return relativeTime.format(-elapsedMinutes, 'minute');
  if (elapsedMinutes < 1440) return relativeTime.format(-Math.floor(elapsedMinutes / 60), 'hour');
  return relativeTime.format(-Math.floor(elapsedMinutes / 1440), 'day');
}

export function ConversationList({
  items,
  selectedId,
  onSelect,
  onAction,
  onHideMainChat,
  onContextMenu,
  changing,
  isBusy,
  children,
}: {
  items: Conversation[];
  selectedId?: string;
  onSelect: (id: string) => void;
  onAction: (id: string, action: ConversationAction) => void;
  onHideMainChat: (agentId: string) => void;
  onContextMenu: (id: string, target: ContextMenuTarget) => void;
  changing: boolean;
  isBusy: (id: string) => boolean;
  children?: ReactNode;
}) {
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const rows = items.map((item) => {
    const timestamp = Date.parse(item.lastMessageAt ?? '');
    const lastMessageTime = Number.isFinite(timestamp) ? timestamp : -Infinity;
    return { ...item, lastMessageTime, lastMessageLabel: lastMessageLabel(lastMessageTime, now) };
  });
  const main = rows.filter((row) => row.main);
  const pinned = rows.filter((row) => row.pinned);
  const recent = rows
    .filter((row) => !row.main && !row.pinned)
    .sort((a, b) => b.lastMessageTime - a.lastMessageTime || 0);
  return (
    <SelectionList
      label="Conversations"
      className="conversation-list"
      sections={[
        ...(main.length ? [{ items: main }] : []),
        ...(pinned.length ? [{ label: 'Pinned', items: pinned }] : []),
        { label: 'Recent', items: recent },
      ]}
      selectedId={selectedId}
      onSelect={onSelect}
      onItemContextMenu={(item, target) => onContextMenu(item.id, target)}
      getName={(item) => item.title}
      getDescription={(item) =>
        [item.pinned && 'Pinned', isBusy(item.id) && 'Running', item.lastMessageLabel ?? 'Never']
          .filter(Boolean)
          .join(' · ')
      }
      renderItem={(item) => (
        <>
          <span className="conversation-title">{item.title}</span>
          {item.lastMessageAt && item.lastMessageLabel ? (
            <time className="conversation-date" dateTime={item.lastMessageAt}>
              {item.lastMessageLabel}
            </time>
          ) : (
            <span className="conversation-date">Never</span>
          )}
          {isBusy(item.id) && (
            <span className="conversation-spinner" aria-hidden="true">
              <SpinnerIcon />
            </span>
          )}
        </>
      )}
      renderActions={({ id, title, pinned, main }) =>
        main ? (
          <div className="conversation-row-actions">
            <button
              type="button"
              aria-label="Hide Main Chat"
              title="Hide Main Chat"
              onClick={() => onHideMainChat(id)}
            >
              <svg
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.3"
                aria-hidden="true"
              >
                <path d="M1.5 8s2.3-4 6.5-4 6.5 4 6.5 4-2.3 4-6.5 4-6.5-4-6.5-4Z" />
                <circle cx="8" cy="8" r="1.7" />
              </svg>
            </button>
          </div>
        ) : (
          <div className="conversation-row-actions">
            <button
              type="button"
              disabled={changing}
              aria-label={`${pinned ? 'Unpin' : 'Pin'} ${title}`}
              title={pinned ? 'Unpin conversation' : 'Pin conversation'}
              onClick={() => onAction(id, pinned ? 'unpin' : 'pin')}
            >
              <PinIcon />
            </button>
            <button
              type="button"
              disabled={changing || isBusy(id)}
              aria-label={`Archive ${title}`}
              title={isBusy(id) ? 'Wait for the response to finish' : 'Archive conversation'}
              onClick={() => onAction(id, 'archive')}
            >
              <svg
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.3"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M3 6v7h10V6M2 3h12v3H2zm4 5h4" />
              </svg>
            </button>
          </div>
        )
      }
    >
      {children}
    </SelectionList>
  );
}
