import { useId, useMemo, useRef, useState } from 'react';
import { mainChat } from '../shared/chat';
import type {
  Agent,
  ChatApi,
  CloudAccountChange,
  CloudAccountStatus,
  CloudApiKeyProfile,
  ConnectionType,
  Conversation,
  ConversationAction,
  Environment,
  NewAgent,
} from '../shared/chat';
import {
  isSidebarDisplay,
  type NewProject,
  type Project,
  type SidebarDisplay,
} from '../shared/projects';
import { chat, createCloudChat } from './chat-api';
import { moveChatDraft } from './chat-drafts';
import { AgentListSkeleton } from './components/AgentListSkeleton';
import { AgentAvatarLoader, Avatar } from './components/Avatar';
import { ChatPane, ChatPaneSkeleton } from './components/ChatPane';
import { ConversationList } from './components/ConversationList';
import { ConversationListSkeleton } from './components/ConversationListSkeleton';
import {
  ContextMenu,
  type ContextMenuAction,
  type ContextMenuTarget,
} from './components/ContextMenu';
import { CreateAgentDialog } from './components/CreateAgentDialog';
import { CreateProjectDialog } from './components/CreateProjectDialog';
import { CloudApiKeyDialog, GeneralSettings } from './components/GeneralSettings';
import { MemoryView } from './components/MemoryView';
import { OnboardingDialog } from './components/OnboardingDialog';
import { PaneMessage } from './components/PaneMessage';
import { RenameConversationDialog } from './components/RenameConversationDialog';
import { RenameProjectDialog } from './components/RenameProjectDialog';
import { SchedulesView } from './components/SchedulesView';
import { SelectionList } from './components/SelectionList';
import { SettingsView, type SettingsTab } from './components/SettingsView';
import { WindowBar } from './components/WindowBar';
import { describeError, useResource } from './use-resource';
import { useScrollbars } from './use-scrollbars';
import { useTurns } from './use-turns';

interface Destination {
  agentId: string;
  conversationId?: string;
  paneKey?: string;
  view?: 'schedules' | 'memory';
  scheduleId?: string;
}

interface Navigation {
  current?: Destination;
  back: Destination[];
  forward: Destination[];
}

export function App({ api = chat }: { api?: ChatApi }) {
  useScrollbars();
  const [settingsTab, setSettingsTab] = useState<SettingsTab>();
  const [environmentError, setEnvironmentError] = useState('');
  const [keyPrompt, setKeyPrompt] = useState(false);
  const [keyPromptDismissed, setKeyPromptDismissed] = useState(false);
  const cloudAccount = useResource(api.getCloudAccount, 'cloud-account');
  const [updatedCloudAccount, setUpdatedCloudAccount] = useState<CloudAccountStatus>();
  const cloudAccountResult = updatedCloudAccount
    ? { status: 'ready' as const, data: updatedCloudAccount }
    : cloudAccount.result;
  const account = cloudAccountResult.status === 'ready' ? cloudAccountResult.data : undefined;
  const connectionType = account?.connectionType ?? 'Local';
  const cloudId = account?.workspaceId;
  const cloudApi = useMemo(
    () => (cloudId && api === chat ? createCloudChat(cloudId) : api),
    [api, cloudId],
  );
  const environment =
    connectionType === 'Cloud' ||
    (connectionType === 'Both' && account?.preferredEnvironment === 'cloud' && cloudId)
      ? 'cloud'
      : 'local';
  const needsKey = environment === 'cloud' && !cloudId;
  const promptForKey = keyPrompt || (needsKey && !keyPromptDismissed);

  async function updateAccount(change: CloudAccountChange) {
    const updated = await api.updateCloudAccount(change);
    setUpdatedCloudAccount(updated);
    if ('connectionType' in change) {
      if (change.connectionType !== 'Local' && !updated.hasApiKey) setKeyPrompt(true);
    } else if (!updated.hasApiKey) {
      setKeyPromptDismissed(true);
    }
  }

  function selectEnvironment(next: Environment, workspaceId?: string) {
    setEnvironmentError('');
    if (next === 'cloud' && !workspaceId && !cloudId) setKeyPrompt(true);
    else {
      void updateAccount(
        workspaceId ? { selectWorkspaceId: workspaceId } : { preferredEnvironment: next },
      ).then(
        () => setSettingsTab(undefined),
        (error: unknown) => setEnvironmentError(describeError(error)),
      );
    }
  }

  const workspaceApi = environment === 'cloud' ? cloudApi : api;
  return (
    <AgentAvatarLoader value={workspaceApi.getAgentAvatar}>
      <Workspace
        key={environment === 'cloud' ? (cloudId ?? 'cloud-setup') : 'local'}
        preferenceScope={environment === 'cloud' ? `cloud:${cloudId ?? 'setup'}` : 'local'}
        api={workspaceApi}
        environment={environment}
        connectionType={connectionType}
        cloudProfiles={account?.multipleApiKeys ? account.apiKeys : undefined}
        cloudWorkspaceId={cloudId}
        onSelectEnvironment={selectEnvironment}
        settingsTab={settingsTab}
        setSettingsTab={setSettingsTab}
        generalSettings={
          <GeneralSettings
            result={cloudAccountResult}
            onRetry={cloudAccount.refresh}
            onUpdate={updateAccount}
          />
        }
        needsKey={needsKey}
        loadingAccount={
          cloudAccountResult.status === 'loading' || Boolean(account?.needsOnboarding)
        }
        onAddKey={() => setKeyPrompt(true)}
        keyDialog={
          promptForKey && (
            <CloudApiKeyDialog
              prompt
              account={account}
              onSave={async (change) => {
                await updateAccount(change);
                setKeyPrompt(false);
                setSettingsTab(undefined);
              }}
              onClose={() => {
                setKeyPrompt(false);
                setKeyPromptDismissed(true);
              }}
            />
          )
        }
      />
      {account?.needsOnboarding && <OnboardingDialog onComplete={updateAccount} />}
      {environmentError && (
        <p className="workspace-error" role="alert">
          {environmentError}
        </p>
      )}
    </AgentAvatarLoader>
  );
}

function Workspace({
  preferenceScope,
  api,
  environment,
  connectionType,
  cloudProfiles,
  cloudWorkspaceId,
  onSelectEnvironment,
  settingsTab,
  setSettingsTab,
  generalSettings,
  needsKey,
  loadingAccount,
  onAddKey,
  keyDialog,
}: {
  preferenceScope: string;
  api: ChatApi;
  environment: Environment;
  connectionType: ConnectionType;
  cloudProfiles?: CloudApiKeyProfile[];
  cloudWorkspaceId?: string;
  onSelectEnvironment: (environment: Environment, workspaceId?: string) => void;
  settingsTab: SettingsTab | undefined;
  setSettingsTab: React.Dispatch<React.SetStateAction<SettingsTab | undefined>>;
  generalSettings: React.ReactNode;
  needsKey: boolean;
  loadingAccount: boolean;
  onAddKey: () => void;
  keyDialog: React.ReactNode;
}) {
  const cloud = environment === 'cloud';
  const agents = useResource(api.listAgents, needsKey || loadingAccount ? undefined : environment);
  const [navigation, setNavigation] = useState<Navigation>({ back: [], forward: [] });
  const navigationRevision = useRef(0);
  const [sidebarsOpen, setSidebarsOpen] = useState(true);
  const settingsOpen = settingsTab !== undefined;
  const [agentDialogOpen, setAgentDialogOpen] = useState(false);
  const [otherAgentsOpen, setOtherAgentsOpen] = useState(false);
  const otherAgentsId = useId();
  const [createdAgents, setCreatedAgents] = useState<Agent[]>([]);
  const [agentMenu, setAgentMenu] = useState<{ agentId: string; target: ContextMenuTarget }>();
  const [favoriteChanges, setFavoriteChanges] = useState<Record<string, boolean>>({});
  const [pendingFavorites, setPendingFavorites] = useState<ReadonlySet<string>>(() => new Set());
  const [favoriteError, setFavoriteError] = useState('');
  const [photoNotice, setPhotoNotice] = useState<{ agentId: string; message: string }>();
  const [selectedChats, setSelectedChats] = useState<Record<string, string>>({});
  const pinnedModelsKey = `violet:pinned-models:${preferenceScope}`;
  const [pinnedModels, setPinnedModels] = useState<ReadonlyMap<string, string>>(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(pinnedModelsKey) ?? '{}');
      return new Map(
        Object.entries(saved && typeof saved === 'object' ? saved : {}).filter(
          ([, model]) => typeof model === 'string' && model,
        ),
      );
    } catch {
      return new Map();
    }
  });
  const mainChatPreferenceKey = `violet:hidden-main-chats:${preferenceScope}`;
  const [hiddenMainChats, setHiddenMainChats] = useState<ReadonlySet<string>>(() => {
    try {
      const value: unknown = JSON.parse(localStorage.getItem(mainChatPreferenceKey) ?? '[]');
      return new Set(Array.isArray(value) ? value.filter((id) => typeof id === 'string') : []);
    } catch {
      return new Set();
    }
  });
  const sidebarDisplayPreferenceKey = `violet:sidebar-display:${preferenceScope}`;
  const [sidebarDisplay, setSidebarDisplay] = useState<SidebarDisplay>(() => {
    try {
      const value = localStorage.getItem(sidebarDisplayPreferenceKey);
      return isSidebarDisplay(value) ? value : 'projects';
    } catch {
      return 'projects';
    }
  });
  const collapsedProjectsPreferenceKey = `violet:collapsed-projects:${preferenceScope}`;
  const [collapsedProjects, setCollapsedProjects] = useState<ReadonlySet<string>>(() => {
    try {
      const value: unknown = JSON.parse(
        localStorage.getItem(collapsedProjectsPreferenceKey) ?? '[]',
      );
      return new Set(Array.isArray(value) ? value.filter((id) => typeof id === 'string') : []);
    } catch {
      return new Set();
    }
  });
  const [projectsByAgent, setProjectsByAgent] = useState<Record<string, Project[]>>({});
  const [projectsMenu, setProjectsMenu] = useState<ContextMenuTarget>();
  const [projectDialogOpen, setProjectDialogOpen] = useState(false);
  const [projectMenu, setProjectMenu] = useState<{
    agentId: string;
    projectId: string;
    target: ContextMenuTarget;
  }>();
  const [renamingProject, setRenamingProject] = useState<{
    agentId: string;
    project: Project;
  }>();
  const [created, setCreated] = useState<Record<string, Conversation[]>>({});
  const [creatingChat, setCreatingChat] = useState(false);
  const [draftOpenings, setDraftOpenings] = useState<
    Record<string, { projectId?: string; model?: string; error?: string }>
  >({});
  const [conversationChanges, setConversationChanges] = useState<
    Record<string, ConversationAction>
  >({});
  const [changingConversation, setChangingConversation] = useState(false);
  const [conversationMenu, setConversationMenu] = useState<{
    id: string;
    target: ContextMenuTarget;
  }>();
  const [renamingConversation, setRenamingConversation] = useState<{
    agentId: string;
    conversation: Conversation;
  }>();
  const [conversationTitles, setConversationTitles] = useState<Record<string, string>>({});
  const [conversationError, setConversationError] = useState<{
    agentId: string;
    message: string;
  }>();
  const { turns, updatedChats, send, queue, unqueue, stop, clearFinished } = useTurns(api);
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
  const favorites = agentList.filter(isFavorite);
  const otherAgents = agentList.filter((item) => !isFavorite(item));
  const otherAgentsLabel = otherAgentsOpen ? 'Hide other agents' : 'Show other agents';
  const agent =
    agentList.find(({ id }) => id === navigation.current?.agentId) ?? favorites[0] ?? agentList[0];
  const menuAgent = agentMenu && agentList.find(({ id }) => id === agentMenu.agentId);
  const view = navigation.current?.view;
  const schedulesOpen = view === 'schedules';
  const memoryOpen = view === 'memory';
  const conversations = useResource(
    api.listConversations,
    agent?.id,
    schedulesOpen && !settingsOpen ? 15_000 : undefined,
  );
  const projectsResource = useResource(api.listProjects, agent?.id);
  const agentProjects = agent
    ? (projectsByAgent[agent.id] ??
      (projectsResource.result.status === 'ready' ? projectsResource.result.data : []))
    : [];
  const menuProject =
    projectMenu && agent?.id === projectMenu.agentId
      ? agentProjects.find(({ id }) => id === projectMenu.projectId)
      : undefined;
  const saved = conversations.result.status === 'ready' ? conversations.result.data : [];
  const added = agent ? (created[agent.id] ?? []) : [];
  const allConversations = [
    ...added.filter((item) => !saved.some(({ id }) => id === item.id)),
    ...saved,
  ]
    .filter(({ id, main }) => !main && conversationChanges[id] !== 'archive')
    .map((item) => {
      const details =
        turns[item.id]?.pendingConversation ??
        updatedChats[item.id] ??
        added.find(({ id, draft }) => draft && id === item.id) ??
        item;
      const action = conversationChanges[item.id];
      return {
        ...details,
        title: conversationTitles[item.id] ?? details.title,
        pinned: action ? action === 'pin' : item.pinned,
      };
    });
  const items = allConversations.filter(({ draft }) => !draft);
  const main =
    agent && !hiddenMainChats.has(agent.id)
      ? (updatedChats[agent.id] ?? saved.find((item) => item.main) ?? mainChat(agent.id))
      : undefined;
  const menuConversation =
    conversationMenu &&
    (main?.id === conversationMenu.id ? main : items.find(({ id }) => id === conversationMenu.id));
  const chatLoading =
    !needsKey &&
    (agent ? conversations.result.status === 'loading' : agents.result.status === 'loading');
  const showConversationSkeleton = chatLoading && items.length === 0;
  const targetId = navigation.current?.conversationId ?? (agent && selectedChats[agent.id]);
  const opening = targetId ? draftOpenings[targetId] : undefined;
  const conversation: Conversation | undefined =
    opening && targetId
      ? { id: targetId, title: 'New chat', draft: true, lastMessageAt: null, model: opening.model }
      : main && main.id === targetId
        ? main
        : (allConversations.find(({ id }) => id === targetId) ??
          items[0] ??
          (chatLoading ? undefined : main));
  const scheduleId = navigation.current?.scheduleId;
  const location = agent && {
    agentId: agent.id,
    conversationId: conversation?.id ?? targetId,
    paneKey:
      navigation.current?.conversationId === conversation?.id
        ? navigation.current?.paneKey
        : undefined,
    view,
    scheduleId,
  };
  const paneKey = location?.paneKey;

  function toggleMainChat(agentId: string) {
    const next = new Set(hiddenMainChats);
    if (!next.delete(agentId)) next.add(agentId);
    localStorage.setItem(mainChatPreferenceKey, JSON.stringify([...next]));
    setHiddenMainChats(next);
  }

  function updateSidebarDisplay(next: SidebarDisplay) {
    localStorage.setItem(sidebarDisplayPreferenceKey, next);
    setSidebarDisplay(next);
  }

  function toggleProject(projectId: string) {
    const next = new Set(collapsedProjects);
    if (!next.delete(projectId)) next.add(projectId);
    localStorage.setItem(collapsedProjectsPreferenceKey, JSON.stringify([...next]));
    setCollapsedProjects(next);
  }

  function expandProject(projectId: string) {
    if (!collapsedProjects.has(projectId)) return;
    const next = new Set(collapsedProjects);
    next.delete(projectId);
    localStorage.setItem(collapsedProjectsPreferenceKey, JSON.stringify([...next]));
    setCollapsedProjects(next);
  }

  async function createProject(agentId: string, input: NewProject) {
    const base =
      projectsByAgent[agentId] ??
      (agent?.id === agentId && projectsResource.result.status === 'ready'
        ? projectsResource.result.data
        : []);
    const project = await api.createProject(agentId, input);
    setProjectsByAgent((current) => {
      const existing = current[agentId] ?? base;
      return {
        ...current,
        [agentId]: [...existing.filter(({ id }) => id !== project.id), project],
      };
    });
  }

  async function renameProject(agentId: string, projectId: string, name: string) {
    const base =
      projectsByAgent[agentId] ??
      (agent?.id === agentId && projectsResource.result.status === 'ready'
        ? projectsResource.result.data
        : []);
    const updated = await api.renameProject(agentId, projectId, name);
    setProjectsByAgent((current) => ({
      ...current,
      [agentId]: (current[agentId] ?? base).map((project) =>
        project.id === projectId ? updated : project,
      ),
    }));
  }

  async function deleteProject(agentId: string, projectId: string) {
    setConversationError(undefined);
    const base =
      projectsByAgent[agentId] ??
      (agent?.id === agentId && projectsResource.result.status === 'ready'
        ? projectsResource.result.data
        : []);
    try {
      await api.deleteProject(agentId, projectId);
      setProjectsByAgent((current) => ({
        ...current,
        [agentId]: (current[agentId] ?? base).filter(({ id }) => id !== projectId),
      }));
    } catch (error) {
      setConversationError({ agentId, message: describeError(error) });
    }
  }

  async function assignConversationProject(
    agentId: string,
    conversationId: string,
    projectId: string | null,
  ) {
    setConversationError(undefined);
    try {
      const updated = await api.setConversationProject(agentId, conversationId, projectId);
      setProjectsByAgent((current) => ({ ...current, [agentId]: updated }));
      if (projectId) expandProject(projectId);
    } catch (error) {
      setConversationError({ agentId, message: describeError(error) });
    }
  }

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
    if (!conversationId || target.view || target.paneKey === conversationId) return;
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

  function pinModel(agentId: string, model?: string) {
    const next = new Map(pinnedModels);
    if (model) next.set(agentId, model);
    else next.delete(agentId);
    setPinnedModels(next);
    try {
      localStorage.setItem(pinnedModelsKey, JSON.stringify(Object.fromEntries(next)));
    } catch {
      // The preference still works for this session if storage is unavailable.
    }
  }

  function newChat(agentId: string, projectId?: string) {
    if (creatingChat) return;
    const baseProjects =
      projectsByAgent[agentId] ??
      (agent?.id === agentId && projectsResource.result.status === 'ready'
        ? projectsResource.result.data
        : []);
    const existingDraft =
      !opening &&
      !view &&
      conversation?.draft &&
      !turns[conversation.id]?.busy &&
      baseProjects.find(({ conversationIds }) => conversationIds.includes(conversation.id))?.id ===
        projectId;
    if (projectId) expandProject(projectId);
    if (existingDraft) return;
    const pendingId =
      opening && !view && opening.projectId === projectId && targetId
        ? targetId
        : crypto.randomUUID();
    visit({ agentId, conversationId: pendingId, paneKey: pendingId });
    void openChat(agentId, pendingId, projectId, baseProjects);
  }

  async function openChat(
    agentId: string,
    pendingId: string,
    projectId: string | undefined,
    baseProjects: Project[],
  ) {
    const revision = navigationRevision.current;
    const model = pinnedModels.get(agentId);
    setCreatingChat(true);
    setDraftOpenings((current) => ({ ...current, [pendingId]: { projectId, model } }));
    try {
      // The first user message may not have reached Letta yet, but its chat isn't a draft anymore.
      const sendingDraftIds = Object.values(turns).flatMap((turn) =>
        turn.agentId === agentId && turn.busy && turn.pendingConversation
          ? [turn.pendingConversation.id]
          : [],
      );
      const item = await api.createConversation(agentId, projectId, sendingDraftIds, model);
      moveChatDraft(preferenceScope, pendingId, item.id);
      setCreated((current) => ({
        ...current,
        [agentId]: [item, ...(current[agentId] ?? []).filter(({ id }) => id !== item.id)],
      }));
      if (projectId) {
        setProjectsByAgent((current) => ({
          ...current,
          [agentId]: (current[agentId] ?? baseProjects).map((project) => {
            const without = project.conversationIds.filter((id) => id !== item.id);
            if (project.id !== projectId) {
              return without.length === project.conversationIds.length
                ? project
                : { ...project, conversationIds: without };
            }
            return { ...project, conversationIds: [...without, item.id] };
          }),
        }));
      }
      // Resolve the optimistic route even if the user navigated away in the meantime.
      const resolve = (target: Destination): Destination =>
        target.conversationId === pendingId ? { ...target, conversationId: item.id } : target;
      setNavigation((current) => ({
        current: current.current && resolve(current.current),
        back: current.back.map(resolve),
        forward: current.forward.map(resolve),
      }));
      setDraftOpenings((current) => {
        const next = { ...current };
        delete next[pendingId];
        return next;
      });
      if (revision === navigationRevision.current) remember({ agentId, conversationId: item.id });
    } catch (error) {
      setDraftOpenings((current) => ({
        ...current,
        [pendingId]: { projectId, model, error: describeError(error) },
      }));
    } finally {
      setCreatingChat(false);
    }
  }

  async function changeConversation(agentId: string, id: string, action: ConversationAction) {
    if (changingConversation) return;
    setChangingConversation(true);
    setConversationError(undefined);
    try {
      await api.changeConversation(agentId, id, action);
      setConversationChanges((current) => ({ ...current, [id]: action }));
      if (action === 'archive') {
        setSelectedChats((current) => {
          if (current[agentId] !== id) return current;
          const next = { ...current };
          delete next[agentId];
          return next;
        });
        setNavigation((current) => ({
          current:
            current.current?.conversationId === id
              ? { ...current.current, conversationId: undefined }
              : current.current,
          back: current.back.filter(({ conversationId }) => conversationId !== id),
          forward: current.forward.filter(({ conversationId }) => conversationId !== id),
        }));
      }
    } catch (error) {
      setConversationError({ agentId, message: describeError(error) });
    } finally {
      setChangingConversation(false);
    }
  }

  function isFavorite(item: Agent) {
    return favoriteChanges[item.id] ?? item.favorite ?? false;
  }

  async function changeFavorite(item: Agent) {
    if (pendingFavorites.has(item.id)) return;
    const favorite = !isFavorite(item);
    setPendingFavorites((current) => new Set(current).add(item.id));
    setFavoriteError('');
    try {
      await api.setAgentFavorite(item.id, favorite);
      if (agent) {
        setNavigation((current) =>
          current.current ? current : { ...current, current: { agentId: agent.id } },
        );
      }
      setFavoriteChanges((current) => ({ ...current, [item.id]: favorite }));
    } catch (error) {
      setFavoriteError(describeError(error));
    } finally {
      setPendingFavorites((current) => {
        const next = new Set(current);
        next.delete(item.id);
        return next;
      });
    }
  }

  async function createAgent(input: NewAgent) {
    const { agent: createdAgent, photoError } = await api.createAgent(input);
    setCreatedAgents((current) => [createdAgent, ...current]);
    setPhotoNotice(photoError ? { agentId: createdAgent.id, message: photoError } : undefined);
    setSettingsTab(undefined);
    setSidebarsOpen(true);
    if (favorites.length) setOtherAgentsOpen(true);
    visit({ agentId: createdAgent.id });
  }

  return (
    <div
      className="workspace"
      data-sidebars={sidebarsOpen || settingsOpen ? 'open' : 'closed'}
      data-view={settingsOpen ? 'settings' : (view ?? 'chat')}
    >
      <WindowBar
        agent={settingsOpen ? undefined : agent}
        loading={!settingsOpen && !agent && chatLoading}
        title={
          settingsOpen
            ? 'Settings'
            : schedulesOpen
              ? 'Schedules'
              : memoryOpen
                ? 'Memory'
                : conversation?.title
        }
        canGoBack={settingsOpen || navigation.back.length > 0}
        canGoForward={!settingsOpen && navigation.forward.length > 0}
        sidebarsOpen={sidebarsOpen || settingsOpen}
        sidebarsLocked={settingsOpen}
        connectionType={connectionType}
        environment={environment}
        cloudProfiles={cloudProfiles}
        cloudWorkspaceId={cloudWorkspaceId}
        onSelectEnvironment={onSelectEnvironment}
        onConfigureLetta={() => {
          navigationRevision.current += 1;
          setSettingsTab('general');
        }}
        onBack={() => {
          if (settingsOpen) setSettingsTab(undefined);
          else navigate('back');
        }}
        onForward={() => navigate('forward')}
        onToggleSidebars={() => setSidebarsOpen((open) => !open)}
      />
      <div id="agent-sidebar" className="agent-rail">
        {!needsKey && agents.result.status === 'loading' && agentList.length === 0 ? (
          <AgentListSkeleton />
        ) : (
          <SelectionList
            label="Agents"
            className="agent-list"
            showNameTooltip
            sections={
              favorites.length && otherAgents.length
                ? [
                    { label: 'Favorite agents', items: favorites, heading: null },
                    {
                      label: 'Other agents',
                      items: otherAgents,
                      listId: otherAgentsId,
                      collapsed: !otherAgentsOpen,
                      heading: (
                        <button
                          type="button"
                          className="agent-list-toggle"
                          aria-label={otherAgentsLabel}
                          title={otherAgentsLabel}
                          aria-controls={otherAgentsId}
                          aria-expanded={otherAgentsOpen}
                          onClick={() => setOtherAgentsOpen((open) => !open)}
                        >
                          <span className="agent-list-chevron" aria-hidden="true" />
                        </button>
                      ),
                    },
                  ]
                : [{ items: agentList }]
            }
            selectedId={settingsOpen ? undefined : agent?.id}
            onSelect={(agentId) => {
              setSettingsTab(undefined);
              if (agentId !== agent?.id)
                visit({ agentId, conversationId: selectedChats[agentId], view });
            }}
            getName={(item) => item.name}
            getDescription={(item) =>
              workingAgents.has(item.id) ? 'Working on a conversation' : undefined
            }
            renderItem={(item) => <Avatar agent={item} working={workingAgents.has(item.id)} />}
            onItemContextMenu={(item, target) => setAgentMenu({ agentId: item.id, target })}
          >
            <button
              type="button"
              className="add-agent"
              aria-label="Create an agent"
              title="Create an agent"
              disabled={needsKey || (cloud && agents.result.status !== 'ready')}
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
            setSettingsTab((tab) => (tab ? undefined : 'catalog'));
          }}
        >
          <span aria-hidden="true">⚙︎</span>
        </button>
      </div>
      <div className="workspace-content">
        {settingsTab ? (
          <SettingsView
            api={api}
            settingsTab={settingsTab}
            onSettingsTabChange={setSettingsTab}
            generalSettings={generalSettings}
            cloud={cloud}
          />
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
                title="New Chat"
                aria-busy={creatingChat}
                disabled={!agent || creatingChat}
                onClick={() => {
                  if (agent) newChat(agent.id);
                }}
              >
                <span className="compose-symbol" aria-hidden="true" />
              </button>
            </header>
            <div className="sidebar-content">
              <div className="sidebar-schedules">
                <button
                  type="button"
                  className="sidebar-view-button"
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
                  Schedules
                  <span className="calendar-symbol" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="sidebar-view-button"
                  aria-pressed={memoryOpen}
                  disabled={!agent}
                  onClick={() => {
                    if (agent)
                      visit({
                        agentId: agent.id,
                        conversationId: conversation?.id,
                        view: 'memory',
                      });
                  }}
                >
                  Memory
                  <span className="memory-symbol" aria-hidden="true">
                    <span />
                    <span />
                    <span />
                    <span />
                  </span>
                </button>
              </div>
              {photoNotice && photoNotice.agentId === agent?.id && (
                <p className="inline-error" role="alert">
                  {photoNotice.message}
                </p>
              )}
              {conversationError && conversationError.agentId === agent?.id && (
                <p className="inline-error" role="alert">
                  {conversationError.message}
                </p>
              )}
              {showConversationSkeleton ? (
                <ConversationListSkeleton sidebarDisplay={sidebarDisplay} />
              ) : (
                <ConversationList
                  items={main ? [main, ...items] : items}
                  selectedId={view ? undefined : conversation?.id}
                  onSelect={(conversationId) => {
                    if (agent) visit({ agentId: agent.id, conversationId });
                  }}
                  onAction={(id, action) => {
                    if (agent) void changeConversation(agent.id, id, action);
                  }}
                  onHideMainChat={toggleMainChat}
                  onContextMenu={(id, target) => setConversationMenu({ id, target })}
                  changing={changingConversation}
                  isBusy={(id) => Boolean(turns[id]?.busy)}
                  sidebarDisplay={sidebarDisplay}
                  projects={agentProjects}
                  collapsedProjects={collapsedProjects}
                  projectsMenuOpen={Boolean(projectsMenu)}
                  activeProjectMenuId={
                    projectMenu && projectMenu.agentId === agent?.id
                      ? projectMenu.projectId
                      : undefined
                  }
                  canCreateProject={Boolean(agent)}
                  creatingProjectChat={creatingChat}
                  onOpenProjectsMenu={(target) => setProjectsMenu(target)}
                  onCreateProject={() => setProjectDialogOpen(true)}
                  onToggleProject={toggleProject}
                  onOpenProjectMenu={(projectId, target) => {
                    if (agent) setProjectMenu({ agentId: agent.id, projectId, target });
                  }}
                  onNewProjectChat={(projectId) => {
                    if (agent) newChat(agent.id, projectId);
                  }}
                >
                  {agent && conversations.result.status === 'error' && (
                    <PaneMessage title="Couldn’t load chats" onRetry={conversations.refresh}>
                      {conversations.result.message}
                    </PaneMessage>
                  )}
                  {agent && conversations.result.status === 'ready' && items.length === 0 && (
                    <p className="sidebar-empty">No conversations yet.</p>
                  )}
                </ConversationList>
              )}
            </div>
          </aside>
        )}
        {!settingsOpen && schedulesOpen && agent && (
          <SchedulesView
            key={agent.id}
            agent={agent}
            api={api}
            cloud={cloud}
            scheduleId={scheduleId}
            onSelectSchedule={(id) =>
              visit({ ...location, agentId: agent.id, view: 'schedules', scheduleId: id })
            }
          />
        )}
        {!settingsOpen && memoryOpen && agent && (
          <MemoryView key={agent.id} agentId={agent.id} api={api} />
        )}
        {agent && conversation ? (
          <ChatPane
            key={`chat:${paneKey ?? conversation.id}`}
            agent={agent}
            conversation={conversation}
            preferenceScope={preferenceScope}
            preparing={Boolean(opening)}
            preparationError={opening?.error}
            onRetryPreparation={
              opening?.error && !creatingChat
                ? () => newChat(agent.id, opening.projectId)
                : undefined
            }
            acceptFileDrop={!settingsOpen && !view}
            listMessages={api.listMessages}
            listModels={settingsOpen ? undefined : api.listModels}
            pinnedModel={pinnedModels.get(agent.id)}
            onPinModel={(model) => pinModel(agent.id, model)}
            cloud={cloud}
            deviceDirectories={api.deviceDirectories}
            getSubscriptionUsage={api.getSubscriptionUsage}
            turn={turns[conversation.id]}
            onSend={(input, messages) => send(agent.id, conversation, input, messages)}
            onQueue={(input, messages) => queue(agent.id, conversation, input, messages)}
            onUnqueue={(itemId) => unqueue(conversation.id, itemId)}
            onStop={() => stop(conversation.id)}
          />
        ) : chatLoading ? (
          <ChatPaneSkeleton
            label={
              agent
                ? 'Loading conversations…'
                : cloud
                  ? 'Connecting to Letta Cloud…'
                  : 'Starting local Letta…'
            }
          />
        ) : (
          <main className="chat-pane" aria-label="Chat">
            <div className="chat-empty">
              <div className="empty-mark" aria-hidden="true">
                <span />
              </div>
              {needsKey ? (
                <PaneMessage title="Connect to Letta Cloud">
                  <button type="button" className="settings-action" onClick={onAddKey}>
                    Add Letta API Key
                  </button>
                </PaneMessage>
              ) : agent ? (
                <PaneMessage title={`Chat with ${agent.name}`}>
                  Choose a conversation or start a new chat.
                </PaneMessage>
              ) : agents.result.status === 'error' ? (
                <PaneMessage
                  title={
                    cloud ? 'Couldn’t connect to Letta Cloud' : 'Couldn’t connect to local Letta'
                  }
                  onRetry={agents.refresh}
                >
                  {agents.result.message}
                  {cloud && (
                    <button
                      type="button"
                      className="settings-action"
                      onClick={() => setSettingsTab('general')}
                    >
                      Configure Letta Settings
                    </button>
                  )}
                </PaneMessage>
              ) : (
                <PaneMessage
                  title={cloud ? 'No cloud agents yet' : 'No local agents yet'}
                  onRetry={agents.refresh}
                >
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
      {projectDialogOpen && agent && (
        <CreateProjectDialog
          onChooseDirectory={api.chooseProjectDirectory}
          onCreate={(input) => createProject(agent.id, input)}
          onClose={() => setProjectDialogOpen(false)}
        />
      )}
      {keyDialog}
      {projectsMenu && (
        <ContextMenu
          label="Projects options"
          target={projectsMenu}
          actions={[
            {
              label: 'Sidebar display',
              submenu: [
                {
                  label: 'Projects',
                  checked: sidebarDisplay === 'projects',
                  onSelect: () => updateSidebarDisplay('projects'),
                },
                {
                  label: 'Single view',
                  checked: sidebarDisplay === 'single',
                  onSelect: () => updateSidebarDisplay('single'),
                },
              ],
            },
          ]}
          onClose={() => setProjectsMenu((open) => (open === projectsMenu ? undefined : open))}
        />
      )}
      {agent && projectMenu && menuProject && (
        <ContextMenu
          label={`Actions for ${menuProject.name}`}
          target={projectMenu.target}
          actions={[
            {
              label: 'Rename project',
              onSelect: () => setRenamingProject({ agentId: agent.id, project: menuProject }),
            },
            {
              label: 'Delete project',
              onSelect: () => void deleteProject(agent.id, menuProject.id),
            },
          ]}
          onClose={() => setProjectMenu((open) => (open === projectMenu ? undefined : open))}
        />
      )}
      {renamingProject && (
        <RenameProjectDialog
          name={renamingProject.project.name}
          onClose={() => setRenamingProject(undefined)}
          onRename={(name) =>
            renameProject(renamingProject.agentId, renamingProject.project.id, name)
          }
        />
      )}
      {agent && conversationMenu && menuConversation && (
        <ContextMenu
          label={`Actions for ${menuConversation.title}`}
          target={conversationMenu.target}
          actions={(() => {
            const saveDump = api.saveConversationDebugDump;
            const debugActions: ContextMenuAction[] = saveDump
              ? [
                  {
                    label: 'Save conversation debug dump…',
                    onSelect: () => {
                      setConversationError(undefined);
                      void saveDump(menuConversation.id).catch((error: unknown) =>
                        setConversationError({ agentId: agent.id, message: describeError(error) }),
                      );
                    },
                  },
                ]
              : [];
            if (menuConversation.main) {
              return [
                { label: 'Hide Main Chat', onSelect: () => toggleMainChat(agent.id) },
                ...debugActions,
              ];
            }
            const actions: ContextMenuAction[] = [
              {
                label: 'Rename conversation',
                onSelect: () =>
                  setRenamingConversation({ agentId: agent.id, conversation: menuConversation }),
              },
            ];
            if (agentProjects.length > 0) {
              const currentProject = agentProjects.find(({ conversationIds }) =>
                conversationIds.includes(menuConversation.id),
              );
              actions.push({
                label: currentProject ? 'Move to project' : 'Add to project',
                submenu: [
                  ...agentProjects.map((project) => ({
                    label: project.name,
                    checked: project.id === currentProject?.id,
                    onSelect: () =>
                      void assignConversationProject(agent.id, menuConversation.id, project.id),
                  })),
                  ...(currentProject
                    ? [
                        {
                          label: 'Remove from project',
                          onSelect: () =>
                            void assignConversationProject(agent.id, menuConversation.id, null),
                        },
                      ]
                    : []),
                ],
              });
            }
            return [...actions, ...debugActions];
          })()}
          onClose={() =>
            setConversationMenu((open) => (open === conversationMenu ? undefined : open))
          }
        />
      )}
      {renamingConversation && (
        <RenameConversationDialog
          title={renamingConversation.conversation.title}
          onClose={() => setRenamingConversation(undefined)}
          onRename={async (title) => {
            const {
              agentId,
              conversation: { id },
            } = renamingConversation;
            await api.renameConversation(agentId, id, title);
            setConversationTitles((current) => ({ ...current, [id]: title }));
          }}
        />
      )}
      {agentMenu && menuAgent && (
        <ContextMenu
          label={`Actions for ${menuAgent.name}`}
          target={agentMenu.target}
          actions={[
            ...(cloud
              ? [
                  {
                    label: isFavorite(menuAgent) ? 'Unfavorite' : 'Favorite',
                    disabled: pendingFavorites.has(menuAgent.id),
                    onSelect: () => void changeFavorite(menuAgent),
                  },
                ]
              : []),
            {
              label: hiddenMainChats.has(menuAgent.id)
                ? 'Show agent main chat'
                : 'Hide agent main chat',
              onSelect: () => toggleMainChat(menuAgent.id),
            },
          ]}
          onClose={() => setAgentMenu((open) => (open === agentMenu ? undefined : open))}
        />
      )}
      {favoriteError && (
        <p className="workspace-error" role="alert">
          {favoriteError}
        </p>
      )}
    </div>
  );
}
