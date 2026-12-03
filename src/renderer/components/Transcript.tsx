import {
  observeElementRect,
  useVirtualizer,
  type VirtualizerOptions,
} from '@tanstack/react-virtual';
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Agent, Message, QuestionAnswer } from '../../shared/chat';
import { Avatar } from './Avatar';
import { MessageMarkdown } from './MessageMarkdown';
import { MessageImages } from './MessageImages';
import { PaneMessage } from './PaneMessage';
import { QuestionCard } from './QuestionCard';

export function TranscriptLoading({ label }: { label: string }) {
  return (
    <div className="chat-empty" role="status">
      <span className="avatar skeleton" aria-hidden="true" />
      <p className="pane-message-title transcript-loading-label" key={label}>
        {label}
      </p>
    </div>
  );
}

function ActivityDisclosure({
  className,
  expanded,
  onToggle,
  label,
  marker,
  children,
}: {
  className: string;
  expanded: boolean;
  onToggle: (open: boolean) => void;
  label: ReactNode;
  marker?: ReactNode;
  children: ReactNode;
}) {
  return (
    <details className={className} open={expanded}>
      <summary
        onClick={(event) => {
          event.preventDefault();
          onToggle(!expanded);
        }}
      >
        {marker}
        {label}
      </summary>
      <div className="message-activity-body">{children}</div>
    </details>
  );
}

function ToolCall({
  message,
  active,
  expanded,
  onToggle,
}: {
  message: Extract<Message, { role: 'tool' }>;
  active: boolean;
  expanded: boolean;
  onToggle: (key: string, open: boolean) => void;
}) {
  const { name, argumentsText, argumentsComplete, result } = message;
  let status = 'No result';
  if (result) status = result.isError ? 'Failed' : 'Completed';
  else if (active && message.finishedAt === undefined) {
    status = argumentsComplete ? 'Running…' : 'Receiving arguments…';
  }

  return (
    <ActivityDisclosure
      className="tool-call"
      expanded={expanded}
      onToggle={(open) => onToggle(`tool:${message.id}`, open)}
      label={
        <>
          {name}
          <span className="tool-call-status" data-error={result?.isError || undefined}>
            {status}
          </span>
        </>
      }
    >
      {argumentsText && (
        <>
          <p>Arguments</p>
          <pre>{argumentsText}</pre>
        </>
      )}
      {result && (
        <>
          <p>{result.isError ? 'Error' : 'Result'}</p>
          {result.content && <pre>{result.content}</pre>}
        </>
      )}
    </ActivityDisclosure>
  );
}

const skillContent =
  /^<skill_content\s+name="([^"]+)"\s*>([\s\S]*?)<\/skill_content>(?:[ \t]*\r?\n)*/;

export function ChatMessage({
  message,
  agent,
  expanded,
  onToggle,
}: {
  message: Extract<Message, { text: string }>;
  agent: Agent;
  expanded: ReadonlySet<string>;
  onToggle: (id: string, open: boolean) => void;
}) {
  const { role } = message;
  let { text } = message;
  const cards: ReactNode[] = [];
  for (let match = skillContent.exec(text); match; match = skillContent.exec(text)) {
    const [block, name = '', content = ''] = match;
    const key = `skill:${message.id}:${cards.length}`;
    const skillName = name
      .replaceAll('&quot;', '"')
      .replaceAll('&lt;', '<')
      .replaceAll('&gt;', '>')
      .replaceAll('&amp;', '&');
    cards.push(
      <ActivityDisclosure
        key={key}
        className="skill-card"
        expanded={expanded.has(key)}
        onToggle={(open) => onToggle(key, open)}
        label={`Used Skill: ${skillName}`}
      >
        <pre>{content.replace(/^\r?\n|\r?\n$/g, '')}</pre>
      </ActivityDisclosure>,
    );
    text = text.slice(block.length);
  }

  return (
    <>
      {cards}
      {role === 'user' && message.images && <MessageImages images={message.images} />}
      {Boolean(text.trim()) && (
        <article className={`message message-${role}`}>
          {role === 'assistant' && <Avatar agent={agent} small />}
          <div>
            <div className="message-author">{role === 'user' ? 'You' : agent.name}</div>
            <MessageMarkdown text={text} />
          </div>
        </article>
      )}
    </>
  );
}

function elapsedTime(startedAt: number | undefined, finishedAt: number | undefined) {
  if (startedAt === undefined || finishedAt === undefined || finishedAt < startedAt) return;
  const seconds = Math.max(1, Math.floor((finishedAt - startedAt) / 1000));
  if (seconds < 60) return `${seconds} ${seconds === 1 ? 'second' : 'seconds'}`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
}

function isActivity(message: Message) {
  return message.role === 'reasoning' || message.role === 'tool';
}

function toolActivityLabel({
  name,
  argumentsText,
  argumentsComplete,
}: Extract<Message, { role: 'tool' }>) {
  let input: Record<string, unknown> | undefined;
  if (argumentsComplete && argumentsText) {
    try {
      const parsed: unknown = JSON.parse(argumentsText);
      if (parsed && typeof parsed === 'object') input = parsed as Record<string, unknown>;
    } catch {
      // The tool name can still identify the action.
    }
  }
  const detail = (key: string) => {
    const value = input?.[key];
    return typeof value === 'string' && value.trim() ? value : '';
  };
  const file = detail('file_path').replace(/\s+/g, ' ').trim().split(/[/\\]/).pop();
  let label: string;
  switch (name.toLowerCase().replaceAll('_', '')) {
    case 'read':
      label = file ? `Reading ${file}` : 'Reading a file';
      break;
    case 'edit':
    case 'multiedit':
      label = file ? `Editing ${file}` : 'Editing a file';
      break;
    case 'write':
      label = file ? `Writing ${file}` : 'Writing a file';
      break;
    case 'applypatch':
      label = 'Applying a patch';
      break;
    case 'bash':
    case 'execcommand':
    case 'shellcommand': {
      const command = detail('command') || detail('cmd');
      if (command) {
        return (
          <>
            Running <code className="activity-command">{command.replace(/\r\n?|\n/g, ' ')}</code>…
          </>
        );
      }
      label = 'Running a command';
      break;
    }
    case 'grep':
      label = 'Searching file contents';
      break;
    case 'glob':
      label = 'Finding files';
      break;
    case 'ls':
      label = 'Listing files';
      break;
    case 'websearch':
      label = 'Searching the web';
      break;
    case 'askuserquestion':
      label = 'Preparing a question';
      break;
    default: {
      const toolName = name
        .replace(/([a-z\d])([A-Z])/g, '$1 $2')
        .replace(/[_-]+/g, ' ')
        .trim();
      label = !toolName || toolName === 'Tool call' ? 'Running a tool' : `Running ${toolName}`;
    }
  }
  return label.length > 80 ? `${label.slice(0, 79).trimEnd()}…` : label;
}

export type MessageGroup = [Message, ...Message[]];

export function groupMessages(messages: readonly Message[]) {
  const groups: MessageGroup[] = [];
  for (const message of messages) {
    const last = groups.at(-1);
    if (
      last &&
      ((isActivity(message) && isActivity(last[0])) ||
        (message.role === 'notification' && last[0].role === 'notification'))
    )
      last.push(message);
    else groups.push([message]);
  }
  return groups;
}

export function NotificationGroup({
  group,
  expanded,
  onToggle,
}: {
  group: MessageGroup;
  expanded: ReadonlySet<string>;
  onToggle: (key: string, open: boolean) => void;
}) {
  const notifications = group.filter((message) => message.role === 'notification');
  const first = notifications[0];
  if (!first) return null;
  const source = notifications.every((message) => message.source === first.source)
    ? first.source
    : undefined;
  const label =
    notifications.length === 1 ? 'Notification' : `${notifications.length} notifications`;
  return (
    <ActivityDisclosure
      className="transcript-notifications"
      expanded={expanded.has(first.id)}
      onToggle={(open) => onToggle(first.id, open)}
      label={
        <>
          <svg
            width="14"
            height="14"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.25"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M6.5 13.2a1.6 1.6 0 0 0 3 0M4.5 6a3.5 3.5 0 0 1 7 0c0 2 .5 3.5 1.5 4.5H3C4 9.5 4.5 8 4.5 6Z" />
          </svg>
          <span>
            {label}
            {source ? ` from ${source}` : ''}
          </span>
        </>
      }
    >
      <ol>
        {notifications.map((notification) => (
          <li key={notification.id}>
            {!source && notification.source && <small>{notification.source}</small>}
            {notification.detail && notification.detail !== notification.summary ? (
              <details>
                <summary>{notification.summary}</summary>
                <pre>{notification.detail}</pre>
              </details>
            ) : (
              notification.summary
            )}
          </li>
        ))}
      </ol>
    </ActivityDisclosure>
  );
}

export function ActivityGroup({
  group,
  next,
  busy,
  expanded,
  onToggle,
}: {
  group: MessageGroup;
  next?: Message;
  busy: boolean;
  expanded: ReadonlySet<string>;
  onToggle: (id: string, open: boolean) => void;
}) {
  const [message] = group;
  const { id } = message;
  const active = busy && !next;
  const latestTool = active
    ? group.findLast(
        (entry): entry is Extract<Message, { role: 'tool' }> =>
          entry.role === 'tool' && !entry.result && entry.finishedAt === undefined,
      )
    : undefined;
  const hasTools = group.some((entry) => entry.role === 'tool');

  const start = group.reduce<number | undefined>(
    (earliest, entry) =>
      entry.startedAt === undefined
        ? earliest
        : Math.min(earliest ?? entry.startedAt, entry.startedAt),
    undefined,
  );
  const end = group.reduce<number | undefined>((latest, entry, index) => {
    const following = index + 1 < group.length ? group[index + 1] : next;
    const time = entry.finishedAt ?? following?.startedAt;
    return time === undefined ? latest : Math.max(latest ?? time, time);
  }, undefined);
  const elapsed = elapsedTime(start, end);
  let label: ReactNode;
  if (active) {
    label = latestTool ? toolActivityLabel(latestTool) : 'Thinking…';
  } else if (hasTools) {
    label = elapsed ? `Worked for ${elapsed}` : 'Worked';
  } else {
    label = elapsed ? `Thought for ${elapsed}` : 'Thought';
  }

  return (
    <ActivityDisclosure
      className="message-activity"
      expanded={expanded.has(id)}
      onToggle={(open) => onToggle(id, open)}
      marker={
        <span
          className={latestTool ? 'activity-ring activity-ring-working' : 'activity-ring'}
          aria-hidden="true"
        />
      }
      label={active ? <span className="activity-shimmer">{label}</span> : label}
    >
      {group.map((entry) =>
        entry.role === 'tool' ? (
          <ToolCall
            key={entry.id}
            message={entry}
            active={active}
            expanded={expanded.has(`tool:${entry.id}`)}
            onToggle={onToggle}
          />
        ) : entry.role === 'reasoning' ? (
          <MessageMarkdown key={entry.id} text={entry.text} />
        ) : null,
      )}
    </ActivityDisclosure>
  );
}

const observeTranscriptRect: VirtualizerOptions<
  HTMLDivElement,
  HTMLDivElement
>['observeElementRect'] = (instance, update) => {
  let previousHeight: number | undefined;
  return observeElementRect(instance, (rect) => {
    const follow =
      previousHeight !== undefined &&
      previousHeight !== rect.height &&
      instance.getTotalSize() - previousHeight - (instance.scrollOffset ?? 0) <=
        instance.options.scrollEndThreshold;
    previousHeight = rect.height;
    update(rect);
    if (follow) instance.scrollToEnd();
  });
};

function MessageWindow({
  agent,
  messages,
  busy,
  onAnswerQuestion,
}: {
  agent: Agent;
  messages: readonly Message[];
  busy: boolean;
  onAnswerQuestion: (answer: QuestionAnswer) => boolean;
}) {
  const container = useRef<HTMLDivElement>(null);
  const groups = useMemo(() => groupMessages(messages), [messages]);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const onToggle = useCallback((id: string, open: boolean) => {
    setExpanded((current) => {
      if (current.has(id) === open) return current;
      const next = new Set(current);
      if (open) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);
  const getItemKey = useCallback((index: number) => groups[index]?.[0].id ?? index, [groups]);

  // The mutable virtualizer is read here on each render.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: groups.length,
    getScrollElement: () => container.current,
    observeElementRect: observeTranscriptRect,
    getItemKey,
    estimateSize: () => 110,
    overscan: 6,
    anchorTo: 'end',
    followOnAppend: true,
    scrollEndThreshold: 80,
    paddingStart: 28,
    paddingEnd: 28,
  });

  useLayoutEffect(() => {
    virtualizer.scrollToEnd();
  }, [virtualizer]);

  return (
    <div
      role="region"
      aria-label="Conversation messages"
      className="transcript"
      ref={container}
      tabIndex={0}
    >
      <div className="transcript-content">
        <div className="transcript-rows" style={{ height: virtualizer.getTotalSize() }}>
          {virtualizer.getVirtualItems().map(({ index, key, start }) => {
            const group = groups[index];
            if (!group) return null;
            const [message] = group;
            const { role } = message;
            const last = index === groups.length - 1;
            return (
              <div
                key={key}
                ref={virtualizer.measureElement}
                data-index={index}
                data-last={last || undefined}
                className="transcript-row"
                style={{ top: start }}
              >
                {role === 'reasoning' || role === 'tool' ? (
                  <ActivityGroup
                    group={group}
                    next={groups[index + 1]?.[0]}
                    busy={busy}
                    expanded={expanded}
                    onToggle={onToggle}
                  />
                ) : role === 'notification' ? (
                  <NotificationGroup group={group} expanded={expanded} onToggle={onToggle} />
                ) : role === 'question' ? (
                  <article className="message message-question">
                    <Avatar agent={agent} small />
                    <QuestionCard message={message} busy={busy} onAnswer={onAnswerQuestion} />
                  </article>
                ) : (
                  <>
                    <ChatMessage
                      message={message}
                      agent={agent}
                      expanded={expanded}
                      onToggle={onToggle}
                    />
                    {busy && last && role === 'user' && (
                      <p
                        className="message-activity transcript-thinking activity-shimmer"
                        role="status"
                      >
                        Thinking…
                      </p>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function Transcript({
  agent,
  messages,
  busy,
  loading,
  onAnswerQuestion,
}: {
  agent: Agent;
  messages: readonly Message[];
  busy: boolean;
  loading: boolean;
  onAnswerQuestion: (answer: QuestionAnswer) => boolean;
}) {
  if (!loading && messages.length) {
    return (
      <MessageWindow
        agent={agent}
        messages={messages}
        busy={busy}
        onAnswerQuestion={onAnswerQuestion}
      />
    );
  }

  return (
    <div className="transcript" aria-label="Conversation messages">
      {loading ? (
        <TranscriptLoading label="Loading messages…" />
      ) : (
        <div className="chat-empty">
          <Avatar agent={agent} />
          <PaneMessage title={`Chat with ${agent.name}`}>
            Send a message to start the conversation.
          </PaneMessage>
        </div>
      )}
    </div>
  );
}
