import { useState } from 'react';
import type {
  Agent,
  ChatApi,
  ChatComputer,
  ChatInput,
  Conversation,
  Message,
} from '../../shared/chat';
import { chatDraftKey } from '../chat-drafts';
import { useResource } from '../use-resource';
import type { Turn } from '../use-turns';
import { Composer } from './Composer';
import { PaneMessage } from './PaneMessage';
import { Transcript, TranscriptLoading } from './Transcript';

export function ChatPaneSkeleton({ label }: { label: string }) {
  return (
    <main className="chat-pane" aria-label="Chat">
      <div className="transcript">
        <TranscriptLoading label={label} />
      </div>
      <div className="composer-area" aria-hidden="true">
        <div className="composer">
          <div className="composer-placeholder" />
          <div className="composer-toolbar">
            <span className="attachment-button skeleton" />
            <div className="composer-model">
              <span className="subscription-usage" />
              <span className="model-button skeleton" />
            </div>
            <span className="send-button skeleton" />
          </div>
        </div>
      </div>
    </main>
  );
}

export function ChatPane({
  agent,
  conversation,
  preferenceScope,
  preparing = false,
  preparationError,
  onRetryPreparation,
  acceptFileDrop,
  listMessages,
  listModels,
  pinnedModel,
  onPinModel,
  cloud,
  deviceDirectories,
  getSubscriptionUsage,
  turn,
  onSend,
  onQueue,
  onUnqueue,
  onStop,
}: {
  agent: Agent;
  conversation: Conversation;
  preferenceScope: string;
  preparing?: boolean;
  preparationError?: string;
  onRetryPreparation?: () => void;
  acceptFileDrop: boolean;
  listMessages: ChatApi['listMessages'];
  listModels?: ChatApi['listModels'];
  pinnedModel?: string;
  onPinModel?: (model?: string) => void;
  cloud: boolean;
  deviceDirectories?: ChatApi['deviceDirectories'];
  getSubscriptionUsage: ChatApi['getSubscriptionUsage'];
  turn?: Turn;
  onSend: (input: ChatInput, messages: Message[]) => boolean;
  onQueue: (input: ChatInput, messages: Message[]) => boolean;
  onUnqueue: (itemId: string) => void;
  onStop: () => void;
}) {
  const [computer, setComputer] = useState<ChatComputer['kind']>('device');
  // Drafts have already been verified empty by the API. Never request history for a preview ID.
  const needsHistory = !preparing && !conversation.draft && !turn;
  const history = useResource(listMessages, needsHistory ? conversation.id : undefined);
  const messages = turn?.messages ?? (history.result.status === 'ready' ? history.result.data : []);
  const queuedMessages = turn?.queue ?? [];

  return (
    <main className="chat-pane" aria-label="Chat">
      {history.result.status === 'error' && !turn ? (
        <div className="chat-empty">
          <PaneMessage title="Couldn’t load messages" onRetry={history.refresh}>
            {history.result.message}
          </PaneMessage>
        </div>
      ) : (
        <Transcript
          agent={agent}
          messages={messages}
          busy={turn?.busy ?? false}
          loading={needsHistory && history.result.status === 'loading'}
          onAnswerQuestion={(questionAnswer) =>
            onSend(
              {
                text: '',
                attachments: [],
                computer: cloud ? { kind: computer } : undefined,
                questionAnswer,
              },
              messages,
            )
          }
        />
      )}
      <div className="composer-area">
        {preparationError && (
          <div role="alert">
            <PaneMessage title="Couldn’t start a new chat" onRetry={onRetryPreparation}>
              {preparationError}
            </PaneMessage>
          </div>
        )}
        {turn?.error && (
          <p className="inline-error" role="alert">
            {turn.error}
          </p>
        )}
        {queuedMessages.length > 0 && (
          <ul className="queued-messages" aria-label="Queued messages">
            {queuedMessages.map((item) => (
              <li key={item.id} className="queued-message">
                <span className="queued-message-text" title={item.text}>
                  {item.text}
                </span>
                <button
                  className="queued-message-remove"
                  type="button"
                  aria-label={`Remove queued message: ${item.text}`}
                  title="Remove from queue"
                  onClick={() => onUnqueue(item.id)}
                >
                  <svg
                    aria-hidden="true"
                    width="12"
                    height="12"
                    viewBox="0 0 20 20"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                  >
                    <path d="m5 5 10 10M15 5 5 15" />
                  </svg>
                </button>
              </li>
            ))}
          </ul>
        )}
        <Composer
          agentName={agent.name}
          currentModel={conversation.model ?? agent.model}
          getSubscriptionUsage={getSubscriptionUsage}
          listModels={listModels}
          pinnedModel={pinnedModel}
          onPinModel={onPinModel}
          conversationId={conversation.id}
          draftKey={chatDraftKey(preferenceScope, conversation.id)}
          acceptFileDrop={acceptFileDrop}
          cloud={cloud}
          computer={computer}
          onSelectComputer={setComputer}
          deviceDirectories={deviceDirectories}
          busy={turn?.busy ?? false}
          disabled={needsHistory && history.result.status !== 'ready'}
          preparing={preparing}
          onSend={(input) => onSend(input, messages)}
          onQueue={(input) => onQueue(input, messages)}
          onStop={onStop}
        />
      </div>
    </main>
  );
}
