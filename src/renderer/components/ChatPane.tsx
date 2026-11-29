import type { Agent, ChatApi, ChatInput, Conversation, Message } from '../../shared/chat';
import { useResource } from '../use-resource';
import type { Turn } from '../use-turns';
import { Composer } from './Composer';
import { PaneMessage } from './PaneMessage';
import { Transcript } from './Transcript';

export function ChatPane({
  agent,
  conversation,
  listMessages,
  listModels,
  getSubscriptionUsage,
  turn,
  onSend,
  onStop,
}: {
  agent: Agent;
  conversation: Conversation;
  listMessages: ChatApi['listMessages'];
  listModels: ChatApi['listModels'];
  getSubscriptionUsage: ChatApi['getSubscriptionUsage'];
  turn?: Turn;
  onSend: (input: ChatInput, messages: Message[]) => boolean;
  onStop: () => void;
}) {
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
          busy={turn?.busy ?? false}
          disabled={history.result.status !== 'ready' && !turn}
          onSend={(input) => onSend(input, messages)}
          onStop={onStop}
        />
      </div>
    </main>
  );
}
