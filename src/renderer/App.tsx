import { useRef, useState } from 'react';
import type { Agent, ChatApi, Conversation, NewAgent } from '../shared/chat';
import { chat } from './chat-api';
import { AgentListSkeleton } from './components/AgentListSkeleton';
import { Avatar } from './components/Avatar';
import { ChatPane } from './components/ChatPane';
import { ConversationList } from './components/ConversationList';
import { ConversationListSkeleton } from './components/ConversationListSkeleton';
import { CreateAgentDialog } from './components/CreateAgentDialog';
import { PaneMessage } from './components/PaneMessage';
import { SchedulesView } from './components/SchedulesView';
import { SelectionList } from './components/SelectionList';
import { SettingsView } from './components/SettingsView';
import { WindowBar } from './components/WindowBar';
import { describeError, useResource } from './use-resource';
import { useTurns } from './use-turns';

interface Destination {
  agentId: string;
  conversationId?: string;
  view?: 'schedules';
  scheduleId?: string;
}

interface Navigation {
  current?: Destination;
  back: Destination[];
  forward: Destination[];
}

export function App({ api = chat }: { api?: ChatApi }) {
  const agents = useResource(api.listAgents, 'local');
  const [navigation, setNavigation] = useState<Navigation>({ back: [], forward: [] });
  const navigationRevision = useRef(0);
  const [sidebarsOpen, setSidebarsOpen] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [agentDialogOpen, setAgentDialogOpen] = useState(false);
  const [createdAgents, setCreatedAgents] = useState<Agent[]>([]);
  const [photoNotice, setPhotoNotice] = useState<{ agentId: string; message: string }>();
  const [selectedChats, setSelectedChats] = useState<Record<string, string>>({});
  const [created, setCreated] = useState<Record<string, Conversation[]>>({});
  const [creation, setCreation] = useState<{ agentId: string; error?: string }>();
  const { turns, updatedChats, send, stop, clearFinished } = useTurns(api);
  const workingAgents = new Set(
    Object.values(turns)
      .filter(({ busy }) => busy)
      .map(({ agentId }) => agentId),
  );

  const loadedAgents = agents.result.status === 'ready' ? agents.result.data : [];
  const agentList = [
    ...createdAgents.filter(({ id }) => !loadedAgents.some((item) => item.id === id)),
    ...loadedAgents,
  ];
  const agent = agentList.find(({ id }) => id === navigation.current?.agentId) ?? agentList[0];
  const view = navigation.current?.view;
  const schedulesOpen = view === 'schedules';
  const conversations = useResource(
    api.listConversations,
    agent?.id,
    schedulesOpen && !settingsOpen ? 15_000 : undefined,
  );
  const saved = conversations.result.status === 'ready' ? conversations.result.data : [];
  const added = agent ? (created[agent.id] ?? []) : [];
  const allConversations = [
    ...added.filter((item) => !saved.some(({ id }) => id === item.id)),
    ...saved,
  ].map(
    (item) =>
      updatedChats[item.id] ?? added.find(({ id, draft }) => draft && id === item.id) ?? item,
  );
  const items = allConversations.filter(({ draft }) => !draft);
  const showConversationSkeleton =
    items.length === 0 &&
    (agent ? conversations.result.status === 'loading' : agents.result.status === 'loading');
  const targetId = navigation.current?.conversationId ?? (agent && selectedChats[agent.id]);
  const conversation = allConversations.find(({ id }) => id === targetId) ?? items[0];
  const scheduleId = navigation.current?.scheduleId;
  const location = agent && {
    agentId: agent.id,
    conversationId: conversation?.id ?? targetId,
    view,
    scheduleId,
  };
  const creationError = creation?.agentId === agent?.id ? creation?.error : undefined;

  function visit(target: Destination) {
    if (
      target.agentId === location?.agentId &&
      target.conversationId === location.conversationId &&
      target.view === location.view &&
      target.scheduleId === location.scheduleId
    )
      return;
    navigationRevision.current += 1;
    setNavigation((current) => ({
      current: target,
      back: location ? [...current.back, location] : current.back,
      forward: [],
    }));
    remember(target);
  }

  function remember(target: Destination) {
    const { agentId, conversationId } = target;
    if (!conversationId || target.view === 'schedules') return;
    clearFinished(conversationId);
    setSelectedChats((current) => ({ ...current, [agentId]: conversationId }));
  }

  function navigate(direction: 'back' | 'forward') {
    const target = navigation[direction].at(-1);
    if (!target || !location) return;
    const other = direction === 'back' ? 'forward' : 'back';
    const remaining = navigation[direction].slice(0, -1);
    const extended = [...navigation[other], location];
    navigationRevision.current += 1;
    setNavigation({
      current: target,
      back: direction === 'back' ? remaining : extended,
      forward: direction === 'forward' ? remaining : extended,
    });
    remember(target);
  }

  async function newChat(agentId: string) {
    const revision = navigationRevision.current;
    setCreation({ agentId });
    try {
      const item = await api.createConversation(agentId);
      setCreated((current) => ({
        ...current,
        [agentId]: [item, ...(current[agentId] ?? []).filter(({ id }) => id !== item.id)],
      }));
      if (revision === navigationRevision.current) visit({ agentId, conversationId: item.id });
      setCreation(undefined);
    } catch (error) {
      setCreation({ agentId, error: describeError(error) });
    }
  }

  async function createAgent(input: NewAgent) {
    const { agent: createdAgent, photoError } = await api.createAgent(input);
    setCreatedAgents((current) => [createdAgent, ...current]);
    setPhotoNotice(photoError ? { agentId: createdAgent.id, message: photoError } : undefined);
    setSettingsOpen(false);
    setSidebarsOpen(true);
    visit({ agentId: createdAgent.id });
  }

  return (
    <div
      className="workspace"
      data-sidebars={sidebarsOpen || settingsOpen ? 'open' : 'closed'}
      data-view={settingsOpen ? 'settings' : schedulesOpen ? 'schedules' : 'chat'}
    >
      <WindowBar
        agent={settingsOpen ? undefined : agent}
        title={settingsOpen ? 'Settings' : schedulesOpen ? 'Schedules' : conversation?.title}
        canGoBack={settingsOpen || navigation.back.length > 0}
        canGoForward={!settingsOpen && navigation.forward.length > 0}
        sidebarsOpen={sidebarsOpen || settingsOpen}
        sidebarsLocked={settingsOpen}
        onBack={() => {
          if (settingsOpen) setSettingsOpen(false);
          else navigate('back');
        }}
        onForward={() => navigate('forward')}
        onToggleSidebars={() => setSidebarsOpen((open) => !open)}
      />
      <div id="agent-sidebar" className="agent-rail">
        {agents.result.status === 'loading' && agentList.length === 0 ? (
          <AgentListSkeleton />
        ) : (
          <SelectionList
            label="Agents"
            className="agent-list"
            items={agentList}
            selectedId={settingsOpen ? undefined : agent?.id}
            onSelect={(agentId) => {
              setSettingsOpen(false);
              if (agentId !== agent?.id)
                visit({ agentId, conversationId: selectedChats[agentId], view });
            }}
            getName={(item) => item.name}
            getDescription={(item) =>
              workingAgents.has(item.id) ? 'Working on a conversation' : undefined
            }
            renderItem={(item) => <Avatar agent={item} working={workingAgents.has(item.id)} />}
          >
            <button
              type="button"
              className="add-agent"
              aria-label="Create an agent"
              title="Create an agent"
              onClick={() => setAgentDialogOpen(true)}
            >
              <span aria-hidden="true">+</span>
            </button>
          </SelectionList>
        )}
        <button
          type="button"
          className="settings-button"
          aria-label="Settings"
          aria-pressed={settingsOpen}
          title="Settings"
          onClick={() => {
            navigationRevision.current += 1;
            setSettingsOpen((open) => !open);
          }}
        >
          <span aria-hidden="true">⚙︎</span>
        </button>
      </div>
      <div className="workspace-content">
        {settingsOpen ? (
          <SettingsView api={api} />
        ) : (
          <aside
            id="conversation-sidebar"
            className="conversation-pane"
            aria-label="Conversation selector"
          >
            <header className="sidebar-header">
              <h2>{agent?.name ?? 'Chats'}</h2>
              <button
                type="button"
                className="new-chat"
                aria-label="New Chat"
                aria-busy={Boolean(creation && !creation.error)}
                title="New Chat"
                disabled={!agent || Boolean(creation && !creation.error)}
                onClick={() => {
                  if (agent) void newChat(agent.id);
                }}
              >
                <span className="compose-symbol" aria-hidden="true" />
              </button>
            </header>
            <div className="sidebar-content">
              <div className="sidebar-schedules">
                <button
                  type="button"
                  className="sidebar-schedules-button"
                  aria-pressed={schedulesOpen}
                  disabled={!agent}
                  onClick={() => {
                    if (agent) {
                      visit({
                        ...location,
                        agentId: agent.id,
                        view: 'schedules',
                        scheduleId: undefined,
                      });
                    }
                  }}
                >
                  <span className="calendar-symbol" aria-hidden="true" />
                  Schedules
                </button>
              </div>
              <h3 className="sidebar-recent">Recent</h3>
              {photoNotice && photoNotice.agentId === agent?.id && (
                <p className="inline-error" role="alert">
                  {photoNotice.message}
                </p>
              )}
              {creationError && (
                <p className="inline-error" role="alert">
                  {creationError}
                </p>
              )}
              {agent && conversations.result.status === 'error' && (
                <PaneMessage title="Couldn’t load chats" onRetry={conversations.refresh}>
                  {conversations.result.message}
                </PaneMessage>
              )}
              {agent && conversations.result.status === 'ready' && items.length === 0 && (
                <p className="sidebar-empty">No conversations yet.</p>
              )}
              {showConversationSkeleton ? (
                <ConversationListSkeleton />
              ) : (
                agent && (
                  <ConversationList
                    items={items}
                    selectedId={schedulesOpen ? undefined : conversation?.id}
                    onSelect={(conversationId) => visit({ agentId: agent.id, conversationId })}
                  />
                )
              )}
            </div>
          </aside>
        )}
        {!settingsOpen && schedulesOpen && agent && (
          <SchedulesView
            key={agent.id}
            agent={agent}
            api={api}
            scheduleId={scheduleId}
            onSelectSchedule={(id) =>
              visit({ ...location, agentId: agent.id, view: 'schedules', scheduleId: id })
            }
          />
        )}
        {agent && conversation ? (
          <ChatPane
            key={conversation.id}
            agent={agent}
            conversation={conversation}
            listMessages={api.listMessages}
            listModels={api.listModels}
            getSubscriptionUsage={api.getSubscriptionUsage}
            turn={turns[conversation.id]}
            onSend={(input, messages) => send(agent.id, conversation.id, input, messages)}
            onStop={() => stop(conversation.id)}
          />
        ) : (
          <main className="chat-pane" aria-label="Chat">
            <div className="chat-empty">
              <div className="empty-mark" aria-hidden="true">
                <span />
              </div>
              {agent ? (
                <PaneMessage title={`Chat with ${agent.name}`}>
                  Choose a conversation or start a new chat.
                </PaneMessage>
              ) : agents.result.status === 'error' ? (
                <PaneMessage title="Couldn’t connect to local Letta" onRetry={agents.refresh}>
                  {agents.result.message}
                </PaneMessage>
              ) : agents.result.status === 'loading' ? (
                <div role="status">
                  <PaneMessage title="Starting local Letta…" />
                </div>
              ) : (
                <PaneMessage title="No local agents yet" onRetry={agents.refresh}>
                  Click + in the agent rail to create an agent.
                </PaneMessage>
              )}
            </div>
          </main>
        )}
      </div>
      {agentDialogOpen && (
        <CreateAgentDialog onCreate={createAgent} onClose={() => setAgentDialogOpen(false)} />
      )}
    </div>
  );
}
