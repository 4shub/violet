import {
  observeElementRect,
  useVirtualizer,
  type VirtualizerOptions,
} from '@tanstack/react-virtual';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { Agent, Message, QuestionAnswer } from '../../shared/chat';
import { Avatar } from './Avatar';
import { MessageMarkdown } from './MessageMarkdown';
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
  children,
}: {
  className: string;
  expanded: boolean;
  onToggle: (open: boolean) => void;
  label: ReactNode;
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
  else if (active) status = argumentsComplete ? 'Running…' : 'Receiving arguments…';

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

function ChatMessage({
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
      {(!cards.length || text.trim()) && (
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

function elapsedTime(
  startedAt: number | undefined,
  finishedAt: number | undefined,
  minimumSeconds: number,
) {
  if (startedAt === undefined || finishedAt === undefined || finishedAt < startedAt) return;
  const seconds = Math.max(minimumSeconds, Math.floor((finishedAt - startedAt) / 1000));
  if (seconds < 60) return `${seconds} ${seconds === 1 ? 'second' : 'seconds'}`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
}

function isActivity(message: Message) {
  return message.role === 'reasoning' || message.role === 'tool';
}

type MessageGroup = [Message, ...Message[]];

function groupMessages(messages: readonly Message[]) {
  const groups: MessageGroup[] = [];
  for (const message of messages) {
    const last = groups.at(-1);
    if (last && isActivity(message) && last[0]?.role === message.role) last.push(message);
    else groups.push([message]);
  }
  return groups;
}

function ActivityGroup({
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
  const { id, role } = message;
  const active =
    busy &&
    !next &&
    group.some(
      (entry) => entry.finishedAt === undefined && (entry.role !== 'tool' || !entry.result),
    );
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    if (!active) return;
    const clock = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(clock);
  }, [active]);

  const end = group.reduce<number | undefined>((latest, entry) => {
    const time = entry.finishedAt ?? next?.startedAt;
    return time === undefined ? latest : Math.max(latest ?? time, time);
  }, undefined);
  const elapsed = elapsedTime(
    message.startedAt,
    active ? Math.max(now, message.startedAt ?? now) : end,
    active ? 0 : 1,
  );
  let label: string;
  if (role === 'reasoning') {
    label = active ? 'Thinking…' : elapsed ? `Thought for ${elapsed}` : 'Thought';
  } else if (active) {
    label = elapsed ? `Working for ${elapsed}` : 'Working…';
  } else {
    label = elapsed ? `Worked for ${elapsed}` : 'Worked';
  }

  return (
    <ActivityDisclosure
      className="message-activity"
      expanded={expanded.has(id)}
      onToggle={(open) => onToggle(id, open)}
      label={label}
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
                      <p className="message-activity transcript-thinking" role="status">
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
