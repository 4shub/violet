import { useState } from 'react';
import type {
  Agent,
  ChatApi,
  ChatComputer,
  ChatInput,
  Conversation,
  Message,
} from '../../shared/chat';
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
  acceptFileDrop,
  listMessages,
  listModels,
  cloud,
  deviceDirectories,
  getSubscriptionUsage,
  turn,
  onSend,
  onStop,
}: {
  agent: Agent;
  conversation: Conversation;
  acceptFileDrop: boolean;
  listMessages: ChatApi['listMessages'];
  listModels?: ChatApi['listModels'];
  cloud: boolean;
  deviceDirectories?: ChatApi['deviceDirectories'];
  getSubscriptionUsage: ChatApi['getSubscriptionUsage'];
  turn?: Turn;
  onSend: (input: ChatInput, messages: Message[]) => boolean;
  onStop: () => void;
}) {
  const [computer, setComputer] = useState<ChatComputer['kind']>('device');
  const history = useResource(listMessages, conversation.id);
  const messages = turn?.messages ?? (history.result.status === 'ready' ? history.result.data : []);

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
          loading={history.result.status === 'loading' && !turn}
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
        {turn?.error && (
          <p className="inline-error" role="alert">
            {turn.error}
          </p>
        )}
        <Composer
          agentName={agent.name}
          currentModel={conversation.model ?? agent.model}
          getSubscriptionUsage={getSubscriptionUsage}
          listModels={listModels}
          conversationId={conversation.id}
          acceptFileDrop={acceptFileDrop}
          cloud={cloud}
          computer={computer}
          onSelectComputer={setComputer}
          deviceDirectories={deviceDirectories}
          busy={turn?.busy ?? false}
          disabled={history.result.status !== 'ready' && !turn}
          onSend={(input) => onSend(input, messages)}
          onStop={onStop}
        />
      </div>
    </main>
  );
}
