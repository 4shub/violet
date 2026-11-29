import { useEffect, useState } from 'react';
import type { Conversation } from '../../shared/chat';
import { SelectionList } from './SelectionList';

const relativeTime = new Intl.RelativeTimeFormat();

function lastMessageLabel(timestamp: string | null, now: number) {
  if (!timestamp) return undefined;
  const elapsedMinutes = Math.floor((now - Date.parse(timestamp)) / 60_000);
  if (!Number.isFinite(elapsedMinutes)) return undefined;
  if (elapsedMinutes < 1) return 'Just now';
  if (elapsedMinutes < 60) return relativeTime.format(-elapsedMinutes, 'minute');
  if (elapsedMinutes < 1440) return relativeTime.format(-Math.floor(elapsedMinutes / 60), 'hour');
  return relativeTime.format(-Math.floor(elapsedMinutes / 1440), 'day');
}

export function ConversationList({
  items,
  selectedId,
  onSelect,
}: {
  items: Conversation[];
  selectedId?: string;
  onSelect: (id: string) => void;
}) {
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const rows = items.map((item) => ({
    ...item,
    lastMessageLabel: lastMessageLabel(item.lastMessageAt, now),
  }));
  return (
    <SelectionList
      label="Conversations"
      className="conversation-list"
      items={rows}
      selectedId={selectedId}
      onSelect={onSelect}
      getName={(item) => item.title}
      getDescription={(item) => item.lastMessageLabel ?? 'Never'}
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
        </>
      )}
    />
  );
}
