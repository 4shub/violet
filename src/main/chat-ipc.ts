import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  type IpcMainInvokeEvent,
  type WebContents,
} from 'electron';
import type {
  LettaAgentClient,
  LettaConversation,
  LettaConversationMessage,
  LettaCodeSession,
  TranscriptRow,
} from '@letta-ai/letta-agent-sdk';
import type { AppServerClient } from '@letta-ai/letta-code/app-server-client';
import {
  prepareAskUserQuestionNotif,
  type AskUserQuestionResponse,
} from '@letta-ai/letta-code/ask-user-question';
import { randomUUID } from 'node:crypto';
import { realpath, stat, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import {
  channels,
  cloudChannel,
  cloudTurnChannel,
  firstMessageTitle,
  inputImages,
  contentImages,
  mainChat,
  messagePreview,
  modelProviderId,
  type Agent,
  type ConnectedProvider,
  type Conversation,
  type Message,
  type MessageTiming,
  type ModelCatalog,
  type ProviderOption,
  type SubscriptionWindow,
  type TurnResult,
  type TurnUpdate,
} from '../shared/chat';
import type { NewProject } from '../shared/projects';
import { loadAgentAvatar, loadMemoryAvatar, prepareAgentAvatar } from './agent-avatars';
import type { LocalRuntime } from './local-runtime';
import { getConversationDirectory, setConversationDirectory } from './conversation-directories';
import { readChatInput, toLettaMessage } from './chat-input';
import { getCloudAccount, getCloudCredential, updateCloudAccount } from './cloud-account';
import {
  cloudJson,
  createCloudClient,
  getCloudAgentAvatar,
  listCloudConversationPins,
  listCloudFavorites,
  setCloudAgentFavorite,
  setCloudConversationPin,
} from './cloud-runtime';
import {
  changeCloudSchedule,
  deleteCloudSchedule,
  listCloudSchedules,
  saveCloudSchedule,
} from './cloud-schedules';
import { listCloudMemory, listCloudMemoryHistory, listMemory, listMemoryHistory } from './memory';
import { listConversationPins, setConversationPin } from './conversation-pins';
import { createProjectStore } from './projects';
import { changeSchedule, deleteSchedule, listSchedules, saveSchedule } from './schedules';
import { buildConversationDebugDump, buildTranscript, transcript } from './transcript';
import { TurnQueue } from './turn-queue';

const chatGptProviderId = 'openai-codex-oauth';

async function listProviderEntries(client: AppServerClient) {
  const response = await client.request(
    'list_connect_providers',
    { target: 'local' },
    { predicate: (message) => message.type === 'list_connect_providers_response' },
  );
  if (!response.success) throw new Error('Letta couldn’t list providers.');
  return response.providers;
}

function conversationSummary(conversation: LettaConversation): Conversation {
  const title = conversation.summary?.trim();
  return {
    id: conversation.id,
    title: title || 'New chat',
    model: conversation.model ?? undefined,
    lastMessageAt: conversation.last_message_at ?? null,
  };
}

function isUntitledConversation(conversation: LettaConversation) {
  const title = conversation.summary?.trim();
  return !title || title === 'New chat';
}

function markQuestionAnswered(messages: Message[], response: AskUserQuestionResponse) {
  return messages.map((message) =>
    message.role === 'question' &&
    message.request.toolCallId === response.toolCallId &&
    !message.response
      ? { ...message, response }
      : message,
  );
}

function readId(value: unknown): string {
  if (typeof value !== 'string' || !value || value.length > 256) throw new Error('Invalid ID.');
  return value;
}

export function registerChatIpc(
  runtime: LocalRuntime,
  isTrusted: (event: IpcMainInvokeEvent) => boolean,
) {
  const active = new Map<
    string,
    { queue: TurnQueue; signal: AbortSignal; stop: () => Promise<void> }
  >();
  const openingDrafts = new Map<string, Promise<Conversation>>();
  const projectStore = createProjectStore(() => join(app.getPath('userData'), 'projects'));

  function handle<T>(
    channel: string,
    action: (sender: WebContents, ...args: unknown[]) => T | Promise<T>,
  ) {
    ipcMain.handle(channel, (event, ...args: unknown[]) => {
      if (!isTrusted(event)) throw new Error('Unknown chat client.');
      return action(event.sender, ...args);
    });
  }

  handle(channels.cloudAccount, () => getCloudAccount());
  handle(channels.updateCloudAccount, async (_sender, change) => {
    const account = await updateCloudAccount(change);
    runtime.retainCloudWorkspace(
      account.connectionType === 'Local' ? undefined : account.workspaceId,
    );
    return account;
  });

  function handleWorkspace<T>(
    channel: string,
    action: (
      sender: WebContents,
      client: LettaAgentClient,
      workspaceId: string | undefined,
      ...args: unknown[]
    ) => T | Promise<T>,
  ) {
    handle(channel, async (sender, ...args) =>
      action(sender, await runtime.client(), undefined, ...args),
    );
    handleCloud(channel, (sender, client, workspaceId, _apiKey, ...args) =>
      action(sender, client, workspaceId, ...args),
    );
  }

  function handleCloud<T>(
    channel: string,
    action: (
      sender: WebContents,
      client: LettaAgentClient,
      workspaceId: string,
      apiKey: string,
      ...args: unknown[]
    ) => T | Promise<T>,
  ) {
    handle(cloudChannel(channel), async (sender, id, ...args) => {
      const workspaceId = readId(id);
      const apiKey = await getCloudCredential(workspaceId);
      const client = await createCloudClient(apiKey);
      try {
        return await action(sender, client, workspaceId, apiKey, ...args);
      } finally {
        await client.close();
      }
    });
  }

  function scopedId(workspaceId: string | undefined, id: string) {
    return workspaceId ? `${workspaceId}:${id}` : id;
  }

  function handleDirectory<T>(channel: string, action: (sender: WebContents, key: string) => T) {
    handle(channel, (sender, id) => action(sender, readId(id)));
    handle(cloudChannel(channel), async (sender, rawWorkspaceId, id) => {
      const workspaceId = readId(rawWorkspaceId);
      await getCloudCredential(workspaceId);
      return action(sender, scopedId(workspaceId, readId(id)));
    });
  }

  function handleActiveTurn<T>(
    channel: string,
    action: (turnId: string, ...args: unknown[]) => T | Promise<T>,
  ) {
    handle(channel, (_sender, rawId, ...args) => action(readId(rawId), ...args));
    handle(cloudChannel(channel), async (_sender, rawWorkspaceId, rawId, ...args) => {
      const workspaceId = readId(rawWorkspaceId);
      await getCloudCredential(workspaceId);
      return action(scopedId(workspaceId, readId(rawId)), ...args);
    });
  }

  handleDirectory(channels.workingDirectory, (_sender, key) => getConversationDirectory(key));
  handleDirectory(channels.chooseWorkingDirectory, async (sender, key) => {
    const window = BrowserWindow.fromWebContents(sender);
    if (!window) throw new Error('Couldn’t open the folder picker.');
    const result = await dialog.showOpenDialog(window, {
      title: 'Choose working directory',
      defaultPath: await getConversationDirectory(key),
      properties: ['openDirectory'],
    });
    const selected = result.filePaths[0];
    if (result.canceled || !selected) return;
    const directory = await realpath(selected);
    if (!(await stat(directory)).isDirectory()) throw new Error('Choose an existing folder.');
    await setConversationDirectory(key, directory);
    return directory;
  });

  handle(channels.chooseProjectDirectory, async (sender) => {
    const window = BrowserWindow.fromWebContents(sender);
    if (!window) throw new Error('Couldn’t open the folder picker.');
    const result = await dialog.showOpenDialog(window, {
      title: 'Choose project repository',
      defaultPath: app.getPath('home'),
      properties: ['openDirectory'],
    });
    const selected = result.filePaths[0];
    if (result.canceled || !selected) return;
    const directory = await realpath(selected);
    if (!(await stat(directory)).isDirectory()) throw new Error('Choose an existing folder.');
    return directory;
  });

  function handleScopedProject<T>(
    channel: string,
    action: (scopeKey: string, ...args: unknown[]) => Promise<T>,
  ) {
    handle(channel, (_sender, agentId, ...args) => action(readId(agentId), ...args));
    handle(cloudChannel(channel), async (_sender, rawWorkspaceId, agentId, ...args) => {
      const workspaceId = readId(rawWorkspaceId);
      await getCloudCredential(workspaceId);
      return action(scopedId(workspaceId, readId(agentId)), ...args);
    });
  }

  handleScopedProject(channels.projects, (scopeKey) => projectStore.listProjects(scopeKey));
  handleScopedProject(channels.createProject, (scopeKey, input) => {
    if (!input || typeof input !== 'object') throw new Error('Invalid project details.');
    return projectStore.createProject(scopeKey, input as NewProject);
  });
  handleScopedProject(channels.renameProject, (scopeKey, projectId, name) =>
    projectStore.renameProject(scopeKey, readId(projectId), typeof name === 'string' ? name : ''),
  );
  handleScopedProject(channels.deleteProject, (scopeKey, projectId) =>
    projectStore.deleteProject(scopeKey, readId(projectId)),
  );
  handleScopedProject(channels.setConversationProject, (scopeKey, conversationId, projectId) =>
    projectStore.setConversationProject(
      scopeKey,
      readId(conversationId),
      projectId === null ? null : readId(projectId),
    ),
  );

  function handleCloudRequest<T>(
    channel: string,
    action: (apiKey: string, ...args: unknown[]) => Promise<T>,
  ) {
    handle(cloudChannel(channel), async (_sender, id, ...args) =>
      action(await getCloudCredential(readId(id)), ...args),
    );
  }

  function memoryAgentId(value: unknown) {
    const id = readId(value);
    if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error('Invalid agent ID.');
    return id;
  }

  handle(channels.memory, (_sender, agentId) =>
    runtime.withAppServer((client) => listMemory(client, memoryAgentId(agentId))),
  );
  handle(channels.memoryHistory, (_sender, agentId) =>
    runtime.withAppServer((client) => listMemoryHistory(client, memoryAgentId(agentId))),
  );
  handleCloudRequest(channels.memory, (apiKey, agentId) =>
    listCloudMemory(apiKey, memoryAgentId(agentId)),
  );
  handleCloudRequest(channels.memoryHistory, (apiKey, agentId) =>
    listCloudMemoryHistory(apiKey, memoryAgentId(agentId)),
  );

  async function mainChatPage(agentId: string, limit: number, workspaceId?: string) {
    const query = { limit, order: 'desc' as const };
    if (workspaceId) {
      const params = new URLSearchParams({
        agent_id: agentId,
        limit: String(query.limit),
        order: query.order,
      });
      return {
        messages: await cloudJson<LettaConversationMessage[]>(
          await getCloudCredential(workspaceId),
          `/v1/conversations/default/messages?${params}`,
          'load Main Chat',
        ),
      };
    }
    return runtime.withAppServer(async (appServer) => {
      const response = await appServer.request(
        'conversation_messages_list',
        { conversation_id: 'default', query: { ...query, agent_id: agentId } },
        { predicate: (message) => message.type === 'conversation_messages_list_response' },
      );
      if (!response.success) throw new Error(response.error ?? 'Letta couldn’t load Main Chat.');
      return response;
    });
  }

  async function history(
    client: LettaAgentClient,
    conversationId: string,
    liveTimings?: ReadonlyMap<string, MessageTiming>,
    workspaceId?: string,
  ) {
    const { createTranscriptAccumulator } = await import('@letta-ai/letta-agent-sdk');
    const page = conversationId.startsWith('agent-')
      ? await mainChatPage(conversationId, 100, workspaceId)
      : await client.conversations.listMessages(conversationId, { limit: 100, order: 'desc' });
    const dates = new Map(page.messages.map(({ id, date }) => [id, Date.parse(date)]));
    const imagesById = new Map(
      page.messages.flatMap((message) =>
        message.message_type === 'user_message'
          ? [[message.id, contentImages(message.content)] as const]
          : [],
      ),
    );
    function timestamp(id?: string) {
      const time = id ? dates.get(id) : undefined;
      return Number.isFinite(time) ? time : undefined;
    }
    const rows = createTranscriptAccumulator().rebase(page, { order: 'desc' });
    const { messages, hiddenRows } = buildTranscript(
      rows,
      (row) => {
        const live = liveTimings?.get(row.key);
        return {
          startedAt: live?.startedAt ?? timestamp(row.uuid),
          finishedAt:
            live?.finishedAt ??
            (row.kind === 'tool_call' ? timestamp(row.result?.uuid) : undefined),
        };
      },
      imagesById,
    );
    return {
      page,
      rows,
      messages,
      hiddenRows,
      lastMessageAt: page.messages[0]?.date ?? null,
    };
  }

  async function listAgents(
    client: LettaAgentClient,
    workspaceId?: string,
    cloudFavorites?: Promise<Agent[]>,
  ) {
    const [listed, favorites] = await Promise.all([
      client.agents.list({ limit: 100 }),
      cloudFavorites ?? [],
    ]);
    const agents = new Map(favorites.map((agent) => [agent.id, agent]));
    for (const agent of listed) {
      const { id, name, model, llm_config } = agent;
      const favorite =
        workspaceId && (agents.has(id) || ('is_favorited' in agent && agent.is_favorited === true));
      agents.set(id, {
        id,
        name,
        model: model ?? llm_config?.handle ?? agents.get(id)?.model,
        favorite: favorite || undefined,
      });
    }
    return Promise.all(
      [...agents.values()].map(async (agent) => ({
        ...agent,
        avatar: await loadAgentAvatar(scopedId(workspaceId, agent.id)),
      })),
    );
  }

  handle(channels.agents, async () => {
    const agents = await listAgents(await runtime.client());
    if (agents.every((agent) => agent.avatar)) return agents;
    return runtime
      .withAppServer((client) =>
        Promise.all(
          agents.map(async (agent) => ({
            ...agent,
            avatar:
              agent.avatar ?? (await loadMemoryAvatar(client, agent.id).catch(() => undefined)),
          })),
        ),
      )
      .catch(() => agents);
  });
  handle(cloudChannel(channels.agentFavorite), async (_sender, id, rawAgentId, favorite) => {
    const agentId = readId(rawAgentId);
    if (typeof favorite !== 'boolean') throw new Error('Invalid favorite state.');
    await setCloudAgentFavorite(await getCloudCredential(readId(id)), agentId, favorite);
  });
  handleCloudRequest(channels.agentAvatar, (apiKey, agentId) =>
    getCloudAgentAvatar(apiKey, memoryAgentId(agentId)),
  );
  handleCloud(channels.agents, (_sender, client, workspaceId, apiKey) =>
    listAgents(
      client,
      workspaceId,
      listCloudFavorites(apiKey).catch(() => []),
    ),
  );

  handleWorkspace(channels.newAgent, async (_sender, client, workspaceId, input) => {
    if (!input || typeof input !== 'object') throw new Error('Invalid agent details.');
    const { name, avatar } = input as { name?: unknown; avatar?: unknown };
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 80) {
      throw new Error('Enter an agent name between 1 and 80 characters.');
    }

    const { entries, availableHandles } = await client.models.list();
    const model =
      entries.find(({ isDefault, handle }) => isDefault && availableHandles?.includes(handle))
        ?.handle ?? availableHandles?.[0];
    const picture = await prepareAgentAvatar(avatar);
    try {
      const id = await client.createAgent({ name: name.trim(), model });
      const created = await client.agents.retrieve(id).catch(() => undefined);
      const agent: Agent = {
        id,
        name: name.trim(),
        model: created?.model ?? created?.llm_config?.handle ?? model,
      };
      if (picture) {
        try {
          agent.avatar = await picture.save(scopedId(workspaceId, id));
        } catch (error) {
          console.error('Could not save agent picture', error);
          return { agent, photoError: 'Agent created. Violet couldn’t save its profile picture.' };
        }
      }
      return { agent };
    } finally {
      await picture?.cleanup();
    }
  });

  async function loadModelCatalog(client: LettaAgentClient): Promise<ModelCatalog> {
    const { entries, availableHandles, byokProviderAliases } = await client.models.list();
    const models = new Map(entries.map(({ handle, label }) => [handle, { handle, label }]));
    for (const handle of availableHandles ?? []) {
      if (!models.has(handle)) models.set(handle, { handle, label: handle });
    }
    return {
      models: [...models.values()],
      connectedHandles: availableHandles ?? null,
      byokProviderAliases,
    };
  }

  handleWorkspace(channels.modelCatalog, (_sender, client) => loadModelCatalog(client));
  handle(channels.subscriptionUsage, (_sender, input): Promise<SubscriptionWindow[]> => {
    const providerName = readId(input);
    if (!/^[A-Za-z0-9._-]+$/.test(providerName)) return Promise.resolve([]);
    return runtime.withAppServer(async (client) => {
      async function readUsage(name?: string) {
        return client.request(
          'chatgpt_usage_read',
          { target: 'local', provider_name: name },
          { predicate: (message) => message.type === 'chatgpt_usage_read_response' },
        );
      }
      let response = await readUsage(providerName);
      // Letta can use a canonical model prefix backed by either default OAuth alias.
      if (
        response.error?.code === 'not_connected' &&
        ['openai-codex', 'chatgpt-plus-pro'].includes(providerName)
      ) {
        response = await readUsage();
      }
      if (!response.success || !response.usage) return [];
      return [response.usage.primary, response.usage.secondary].flatMap((window) => {
        if (window?.usedPercent == null || !Number.isFinite(window.usedPercent)) return [];
        return [
          {
            remainingPercent: Math.max(0, Math.min(100, 100 - window.usedPercent)),
            durationMinutes: window.windowDurationMins,
          },
        ];
      });
    });
  });
  handle(channels.providers, (): Promise<ProviderOption[]> =>
    runtime.withAppServer(async (client) => {
      const providers = await listProviderEntries(client);
      return providers
        .filter((provider) => !provider.is_oauth || provider.id === chatGptProviderId)
        .map((provider) => ({
          id: provider.id,
          name:
            provider.id === chatGptProviderId
              ? 'ChatGPT (Codex subscription)'
              : provider.display_name,
          baseName: provider.provider_name,
          connectedNames: provider.connected_providers
            .filter(({ is_connected }) => is_connected)
            .map(({ provider_name }) => provider_name ?? provider.provider_name),
          description:
            provider.id === chatGptProviderId
              ? 'Sign in with your ChatGPT account in your browser.'
              : provider.description,
          browserSignIn: provider.id === chatGptProviderId,
          fields: provider.fields ?? [],
          authMethods: provider.auth_methods ?? [],
        }));
    }),
  );
  handle(channels.connectedProviders, () =>
    runtime.withAppServer(async (client) => {
      const connected = new Map<string, ConnectedProvider>();
      for (const provider of await listProviderEntries(client)) {
        for (const { is_connected, provider_name } of provider.connected_providers) {
          if (!is_connected || !provider_name || connected.has(provider_name)) continue;
          connected.set(provider_name, {
            providerId: provider.id,
            providerName: provider_name,
            name:
              provider.id === chatGptProviderId
                ? 'ChatGPT (Codex subscription)'
                : provider.display_name,
          });
        }
      }
      return [...connected.values()];
    }),
  );
  handle(channels.connectProvider, async (_sender, input) => {
    if (!input || typeof input !== 'object') throw new Error('Invalid provider details.');
    const { providerId, authMethodId, fields } = input as Record<string, unknown>;
    if (!fields || typeof fields !== 'object' || Array.isArray(fields)) {
      throw new Error('Invalid provider fields.');
    }
    const entries = Object.entries(fields) as [string, unknown][];
    if (
      entries.length > 32 ||
      entries.some(
        ([key, value]) => key.length > 128 || typeof value !== 'string' || value.length > 16_384,
      )
    )
      throw new Error('Invalid provider fields.');

    const command = {
      target: 'local',
      provider_id: readId(providerId),
      auth_method_id: authMethodId === undefined ? undefined : readId(authMethodId),
      fields: Object.fromEntries(entries),
    };
    const ensureAvailable = async (client: AppServerClient) => {
      const providers = await listProviderEntries(client);
      const provider = providers.find(({ id }) => id === command.provider_id);
      if (!provider || (provider.is_oauth && provider.id !== chatGptProviderId))
        throw new Error('This provider is unavailable.');
      if (provider.connected.is_connected) {
        throw new Error('This provider is already connected in local Letta.');
      }
    };
    if (command.provider_id === chatGptProviderId) {
      if (command.auth_method_id || entries.length) throw new Error('Invalid sign-in details.');
      await runtime.withAppServer(ensureAvailable);
      await runtime.connectChatGpt();
      // The CLI shares the provider store, while the running App Server caches the model list.
      await runtime
        .withAppServer((client) =>
          client.request(
            'list_models',
            { force: true },
            {
              predicate: (message) => message.type === 'list_models_response',
            },
          ),
        )
        .catch(() => {});
      return;
    }
    await runtime.withAppServer(async (client) => {
      await ensureAvailable(client);
      const response = await client.request('connect_provider', command, {
        predicate: (message) => message.type === 'connect_provider_response',
      });
      if (!response.success)
        throw new Error('Letta couldn’t save this provider. Check your settings and try again.');
    });
  });
  handle(channels.disconnectProvider, (_sender, providerId, providerName) =>
    runtime.withAppServer(async (client) => {
      const response = await client.request(
        'disconnect_provider',
        {
          target: 'local',
          provider_id: readId(providerId),
          provider_name: readId(providerName),
        },
        { predicate: (message) => message.type === 'disconnect_provider_response' },
      );
      if (!response.success) throw new Error('Letta couldn’t disconnect this provider.');
    }),
  );
  handle(channels.cancelProviderSignIn, () => {
    runtime.cancelProviderSignIn();
  });
  handleWorkspace(channels.models, async (_sender, client) => {
    const { models, connectedHandles, byokProviderAliases } = await loadModelCatalog(client);
    const connected = connectedHandles && new Set(connectedHandles);
    const aliases = new Map(Object.entries(byokProviderAliases ?? {}));
    return models
      .filter(({ handle }) => !connected || connected.has(handle))
      .map((model) => {
        const provider = modelProviderId(model.handle);
        return provider ? { ...model, providerId: aliases.get(provider) ?? provider } : model;
      });
  });

  handleWorkspace(channels.conversations, async (_sender, client, workspaceId, rawAgentId) => {
    const agentId = readId(rawAgentId);
    const [conversations, devicePins, cloudPins, mainPage] = await Promise.all([
      client.conversations.list({
        agentId,
        archiveStatus: 'unarchived',
        limit: 100,
        orderBy: 'lastMessageAt',
        order: 'desc',
      }),
      listConversationPins(scopedId(workspaceId, agentId)),
      workspaceId
        ? getCloudCredential(workspaceId)
            .then((apiKey) => listCloudConversationPins(apiKey, agentId))
            .catch(() => [])
        : [],
      mainChatPage(agentId, 1, workspaceId).catch(() => undefined),
    ]);
    const pins = new Set([...devicePins, ...cloudPins.map(({ id }) => id)]);
    const listed = new Set(conversations.map(({ id }) => id));
    const olderCloudPins = cloudPins.filter(({ id, archived }) => !archived && !listed.has(id));
    for (const { id } of cloudPins) listed.add(id);
    const olderPins = await Promise.allSettled(
      [...devicePins]
        .filter((id) => !listed.has(id))
        .map((id) => client.conversations.retrieve(id)),
    );
    const all = [
      // The bundled local backend returns archived records even with archive_status set.
      ...conversations.filter(({ archived }) => !archived),
      ...olderCloudPins,
      ...olderPins.flatMap((result) =>
        result.status === 'fulfilled' && result.value.agent_id === agentId && !result.value.archived
          ? [result.value]
          : [],
      ),
    ];
    const summaries = await Promise.all(
      all.map(async (conversation) => {
        const summary = {
          ...conversationSummary(conversation),
          pinned:
            pins.has(conversation.id) ||
            Boolean(workspaceId && 'is_pinned' in conversation && conversation.is_pinned === true),
        };
        if (!isUntitledConversation(conversation)) return summary;
        // Local Letta can report a timestamp for an empty conversation after reload.
        const chatHistory = await history(client, conversation.id).catch(() => undefined);
        return { ...summary, draft: chatHistory?.messages.length === 0 };
      }),
    );
    return [mainChat(agentId, mainPage?.messages[0]?.date), ...summaries];
  });

  handleWorkspace(
    channels.changeConversation,
    async (_sender, client, workspaceId, rawAgentId, rawId, action) => {
      const agentId = readId(rawAgentId);
      const id = readId(rawId);
      if (id.startsWith('agent-')) throw new Error('Main Chat cannot be pinned or archived.');
      if (action !== 'pin' && action !== 'unpin' && action !== 'archive')
        throw new Error('Invalid conversation action.');
      const conversation = await client.conversations.retrieve(id);
      if (conversation.agent_id !== agentId)
        throw new Error('Conversation not found for this agent.');
      if (action === 'archive') {
        if (active.has(scopedId(workspaceId, id)))
          throw new Error('Wait for the response to finish before archiving.');
        await client.conversations.update(id, { archived: true });
      } else if (workspaceId) {
        await setCloudConversationPin(await getCloudCredential(workspaceId), id, action === 'pin');
        await setConversationPin(scopedId(workspaceId, agentId), id, false);
      } else {
        await setConversationPin(scopedId(workspaceId, agentId), id, action === 'pin');
      }
    },
  );

  handleWorkspace(
    channels.renameConversation,
    async (_sender, client, _workspaceId, rawAgentId, rawId, rawTitle) => {
      const agentId = readId(rawAgentId);
      const id = readId(rawId);
      if (id.startsWith('agent-')) throw new Error('Main Chat cannot be renamed.');
      const title = typeof rawTitle === 'string' ? rawTitle.trim() : '';
      if (!title) throw new Error('Enter a conversation title.');
      const conversation = await client.conversations.retrieve(id);
      if (conversation.agent_id !== agentId || conversation.archived)
        throw new Error('Conversation not found for this agent.');
      await client.conversations.update(id, { summary: title });
    },
  );

  async function openDraft(
    client: LettaAgentClient,
    agentId: string,
    workspaceId: string | undefined,
    projectId: string | undefined,
    sendingDraftIds: ReadonlySet<string>,
    model?: string,
  ): Promise<Conversation> {
    const scopeKey = scopedId(workspaceId, agentId);
    const allProjects = await projectStore.listProjects(scopeKey);
    const project = projectId ? allProjects.find(({ id }) => id === projectId) : undefined;
    if (projectId && !project) throw new Error('Project not found.');
    const projectConversationIds = project ? new Set(project.conversationIds) : undefined;
    const assignedIds = new Set(allProjects.flatMap(({ conversationIds }) => conversationIds));

    const limit = 100;
    let after: string | undefined;
    let draft: Conversation | undefined;
    for (;;) {
      const conversations = await client.conversations.list({
        agentId,
        archiveStatus: 'unarchived',
        limit,
        after,
      });
      for (const conversation of conversations) {
        const sending = () =>
          sendingDraftIds.has(conversation.id) ||
          active.has(scopedId(workspaceId, conversation.id));
        const matchesScope = projectConversationIds
          ? projectConversationIds.has(conversation.id)
          : !assignedIds.has(conversation.id);
        if (
          matchesScope &&
          !conversation.archived &&
          isUntitledConversation(conversation) &&
          !sending() &&
          !(await history(client, conversation.id)).messages.length &&
          !sending()
        ) {
          // Reopening an unused draft should behave like creating a fresh conversation.
          const selected =
            (conversation.model ?? undefined) === model
              ? conversation
              : await client.conversations.update(conversation.id, { model: model ?? null });
          draft = { ...conversationSummary(selected), draft: true };
          break;
        }
      }
      if (draft) break;
      const next = conversations.at(-1)?.id;
      if (conversations.length < limit || !next || after === next) break;
      after = next;
    }
    draft ??= {
      ...conversationSummary(await client.conversations.create({ agentId, model })),
      draft: true,
    };
    if (project) {
      await setConversationDirectory(scopedId(workspaceId, draft.id), project.directory);
      await projectStore.setConversationProject(scopeKey, draft.id, project.id);
    }
    return draft;
  }

  handleWorkspace(
    channels.newConversation,
    (_sender, client, workspaceId, rawAgentId, rawProjectId, rawSendingDraftIds, rawModel) => {
      const agentId = readId(rawAgentId);
      const projectId = rawProjectId === undefined ? undefined : readId(rawProjectId);
      const model = rawModel === undefined ? undefined : readId(rawModel);
      if (rawSendingDraftIds !== undefined && !Array.isArray(rawSendingDraftIds))
        throw new Error('Invalid draft IDs.');
      const sendingDraftIds = new Set(rawSendingDraftIds?.map((id: unknown) => readId(id)));
      const key = JSON.stringify([
        workspaceId,
        agentId,
        projectId,
        [...sendingDraftIds].sort(),
        model,
      ]);
      const pending = openingDrafts.get(key);
      if (pending) return pending;

      const draft = openDraft(
        client,
        agentId,
        workspaceId,
        projectId,
        sendingDraftIds,
        model,
      ).finally(() => openingDrafts.delete(key));
      openingDrafts.set(key, draft);
      return draft;
    },
  );

  handleWorkspace(
    channels.messages,
    async (_sender, client, workspaceId, conversationId) =>
      (await history(client, readId(conversationId), undefined, workspaceId)).messages,
  );
  handleWorkspace(
    channels.saveConversationDebugDump,
    async (sender, client, workspaceId, rawConversationId) => {
      const conversationId = readId(rawConversationId);
      const window = BrowserWindow.fromWebContents(sender);
      if (!window) throw new Error('Couldn’t open the save dialog.');
      const { response } = await dialog.showMessageBox(window, {
        type: 'warning',
        message: 'Export conversation debug dump?',
        detail:
          'This file contains recent chat messages, tool output, and internal notifications. It is saved locally. Review it for private information before sharing.',
        buttons: ['Cancel', 'Continue'],
        defaultId: 0,
        cancelId: 0,
      });
      if (response !== 1) return;
      const result = await dialog.showSaveDialog(window, {
        title: 'Save conversation debug dump',
        defaultPath: 'violet-conversation-debug.json',
        filters: [{ name: 'JSON', extensions: ['json'] }],
      });
      if (result.canceled || !result.filePath) return;
      const { page, rows, messages, hiddenRows, lastMessageAt } = await history(
        client,
        conversationId,
        undefined,
        workspaceId,
      );
      const dump = buildConversationDebugDump({
        appVersion: app.getVersion(),
        platform: process.platform,
        electronVersion: process.versions.electron,
        environment: workspaceId ? 'cloud' : 'local',
        conversationId,
        lastMessageAt,
        rawMessages: page.messages,
        transcriptRows: rows,
        renderedMessages: messages,
        hiddenRows,
      });
      await writeFile(result.filePath, JSON.stringify(dump, null, 2) + '\n', { mode: 0o600 });
    },
  );
  handle(channels.schedules, (_sender, rawAgentId) => {
    const agentId = readId(rawAgentId);
    return runtime.withAppServer((client) => listSchedules(client, agentId));
  });
  handle(channels.saveSchedule, async (_sender, rawAgentId, input, rawId) => {
    const agentId = readId(rawAgentId);
    const id = rawId === undefined ? undefined : readId(rawId);
    if (!id) await (await runtime.client()).agents.retrieve(agentId);
    return runtime.withAppServer((client) => saveSchedule(client, agentId, input, id));
  });
  handle(channels.deleteSchedule, (_sender, rawAgentId, rawId) => {
    const agentId = readId(rawAgentId);
    const id = readId(rawId);
    return runtime.withAppServer((client) => deleteSchedule(client, agentId, id));
  });
  handle(channels.changeSchedule, (_sender, rawAgentId, rawId, action, scheduledFor) => {
    const agentId = readId(rawAgentId);
    const id = readId(rawId);
    if (action !== 'run' && action !== 'pause' && action !== 'resume')
      throw new Error('Invalid schedule action.');
    return runtime.withAppServer((client) =>
      changeSchedule(client, agentId, id, action, scheduledFor),
    );
  });
  handleCloudRequest(channels.schedules, (apiKey, agentId) =>
    listCloudSchedules(apiKey, readId(agentId)),
  );
  handleCloudRequest(channels.saveSchedule, (apiKey, agentId, input, rawId) =>
    saveCloudSchedule(
      apiKey,
      readId(agentId),
      input,
      rawId === undefined ? undefined : readId(rawId),
    ),
  );
  handleCloudRequest(channels.deleteSchedule, (apiKey, agentId, id) =>
    deleteCloudSchedule(apiKey, readId(agentId), readId(id)),
  );
  handleCloudRequest(channels.changeSchedule, (apiKey, agentId, id, action, scheduledFor) => {
    if (action !== 'run' && action !== 'pause' && action !== 'resume')
      throw new Error('Invalid schedule action.');
    return changeCloudSchedule(apiKey, readId(agentId), readId(id), action, scheduledFor);
  });

  function handlePendingWorkspaceTurn(
    channel: string,
    sendTurn: (
      sender: WebContents,
      workspaceId: string | undefined,
      id: unknown,
      input: unknown,
    ) => Promise<TurnResult>,
  ) {
    handle(channel, (sender, id, input) => sendTurn(sender, undefined, id, input));
    handle(cloudChannel(channel), (sender, workspaceId, id, input) =>
      sendTurn(sender, readId(workspaceId), id, input),
    );
  }

  handlePendingWorkspaceTurn(
    channels.send,
    async (sender, workspaceId, rawId, rawInput): Promise<TurnResult> => {
      const conversationId = readId(rawId);
      const isMainChat = conversationId.startsWith('agent-');
      const turnId = scopedId(workspaceId, conversationId);
      const input = readChatInput(rawInput);
      if (active.has(turnId)) throw new Error('This chat is already responding.');

      let messages: Message[] | null = null;
      let messagesReady = false;
      const liveTimings = new Map<string, MessageTiming>();
      const turnQueue = new TurnQueue(() => publish(false));
      const cancellation = new AbortController();
      const { signal } = cancellation;
      const stopped = new Promise<never>((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('Turn stopped.')), { once: true });
      });
      let cloudClient: LettaAgentClient | undefined;
      let session: LettaCodeSession | undefined;
      let submitted = false;
      let abortRequest: Promise<void> | undefined;
      const turn = {
        queue: turnQueue,
        signal,
        async stop() {
          if (signal.aborted) return;
          cancellation.abort();
          await Promise.allSettled([turnQueue.clearOnStop(), abortSubmittedTurn()]);
        },
      };
      active.set(turnId, turn);

      async function prepare<T>(work: Promise<T>): Promise<T> {
        const value = await Promise.race([work, stopped]);
        signal.throwIfAborted();
        return value;
      }

      function abortSubmittedTurn() {
        if (submitted && session) abortRequest ??= session.abort().catch(() => undefined);
        return abortRequest;
      }

      function publish(includeMessages = messagesReady) {
        if (sender.isDestroyed()) return;
        const update: TurnUpdate = {
          conversationId,
          ...(includeMessages && messages ? { messages } : {}),
          queue: turnQueue.snapshot(),
        };
        sender.send(workspaceId ? cloudTurnChannel(workspaceId) : channels.turn, update);
      }

      function finishActivity() {
        const now = Date.now();
        messages =
          messages?.map((message) => {
            const timing = liveTimings.get(message.id);
            if (!timing || (message.role !== 'reasoning' && message.role !== 'tool'))
              return message;
            timing.finishedAt ??= now;
            return { ...message, ...timing };
          }) ?? null;
      }

      try {
        // Register the turn before awaiting workspace setup so an immediate Stop can find it.
        const apiKey = workspaceId ? await prepare(getCloudCredential(workspaceId)) : undefined;
        const client =
          apiKey !== undefined
            ? await prepare(
                createCloudClient(apiKey).then(async (client) => {
                  // Creation can finish after cancellation has already released the turn.
                  if (signal.aborted) await client.close();
                  else cloudClient = client;
                  return client;
                }),
              )
            : await prepare(runtime.client());
        const [{ createTranscriptAccumulator }, { messages: previous }] = await prepare(
          Promise.all([
            import('@letta-ai/letta-agent-sdk'),
            history(client, conversationId, undefined, workspaceId),
          ]),
        );
        messages = previous;

        let response: AskUserQuestionResponse | undefined;
        if (input.questionAnswer) {
          const { toolCallId, answers } = input.questionAnswer;
          const question = previous.find(
            (message) =>
              message.role === 'question' &&
              message.request.toolCallId === toolCallId &&
              !message.response,
          );
          if (question?.role !== 'question') throw new Error('This question is no longer open.');
          response = {
            ...question.request,
            type: 'ask_user_question_response',
            status: 'answered',
            answers,
          };
        }
        const content = response ? prepareAskUserQuestionNotif(response) : toLettaMessage(input);
        const thisDevice = workspaceId && (!input.computer || input.computer.kind === 'device');
        const cwd =
          !workspaceId || thisDevice
            ? (input.cwd ?? (await prepare(getConversationDirectory(turnId))))
            : undefined;
        if (
          cwd &&
          (!isAbsolute(cwd) || !(await prepare(stat(cwd).catch(() => null)))?.isDirectory())
        ) {
          throw new Error('The working directory is unavailable. Choose another folder.');
        }
        const sessionClient =
          thisDevice && apiKey !== undefined
            ? await prepare(runtime.cloudTurnClient(workspaceId, apiKey))
            : workspaceId
              ? client
              : await prepare(runtime.turnClient());
        session = sessionClient.resumeSession(conversationId, {
          permissionMode: 'unrestricted',
          canUseTool: () => ({ behavior: 'allow' }),
          ...(cwd ? { cwd } : {}),
        });
        const accumulator = createTranscriptAccumulator();
        // The SDK initializes lazily inside send(); abort() is a no-op until it is ready.
        await prepare(session.ready());
        const updatedModel = input.model
          ? await prepare(session.updateModel({ modelHandle: input.model }))
          : undefined;
        signal.throwIfAborted();
        const otid = randomUUID();
        turnQueue.setInitialMessage(otid, content);
        await session.send(content, { otid });
        submitted = true;
        let committedMessages: Message[] = response
          ? markQuestionAnswered(previous, response)
          : [
              ...previous,
              { id: otid, role: 'user', text: messagePreview(input), images: inputImages(input) },
            ];
        messages = committedMessages;
        messagesReady = true;
        if (response) publish(true);
        if (!signal.aborted) await turnQueue.attachSession(session, { waitForTurnStart: true });

        if (signal.aborted) await abortSubmittedTurn();
        let failure: string | undefined;
        let pendingFallbackUsers: Message[] = [];

        function commitSegment(rows: readonly TranscriptRow[]) {
          const now = Date.now();
          const segment = transcript(rows, (row) => {
            const timing = liveTimings.get(row.key);
            if (timing && (row.kind === 'reasoning' || row.kind === 'tool_call')) {
              timing.finishedAt ??= now;
            }
            return timing;
          }).filter((message) => message.role !== 'user');
          if (segment.length) committedMessages = [...committedMessages, ...segment];
        }

        for (;;) {
          let sawResult = false;
          let turnSucceeded = true;
          let lastRows: readonly TranscriptRow[] | undefined;
          for await (const event of session.stream()) {
            if (event.type === 'queue_update') {
              turnQueue.handleQueueUpdate(event.queue);
              continue;
            }
            if (event.type === 'loop_status') {
              if (event.status !== 'WAITING_ON_INPUT') {
                await turnQueue.markInitialTurnStarted();
              }
              continue;
            }
            if (event.type === 'stream_event') {
              const delta = turnQueue.handleUserMessageDelta(event.event);
              if (delta.initial) {
                await turnQueue.markInitialTurnStarted();
                continue;
              }
              if (delta.message) {
                pendingFallbackUsers = [];
                commitSegment(accumulator.rows());
                accumulator.reset();
                lastRows = undefined;
                const userMessage = delta.message;
                const replacement =
                  'text' in userMessage && userMessage.text.includes('<task-notification>')
                    ? transcript(
                        [
                          {
                            kind: 'user',
                            key: userMessage.id,
                            uuid: userMessage.id,
                            text: userMessage.text,
                          },
                        ],
                        () => ({ startedAt: userMessage.startedAt }),
                        new Map([[userMessage.id, userMessage.images]]),
                      )
                    : [userMessage];
                // Output can arrive before the user echo. If we've already
                // shown a queue fallback, replace it in place rather than append.
                committedMessages = committedMessages.some(({ id }) => id === userMessage.id)
                  ? committedMessages.flatMap((message) =>
                      message.id === userMessage.id ? replacement : [message],
                    )
                  : [...committedMessages, ...replacement];
                messages = committedMessages;
                publish(true);
                continue;
              }
            }
            if (
              event.type === 'assistant' ||
              event.type === 'reasoning' ||
              event.type === 'tool_call' ||
              event.type === 'tool_result'
            ) {
              await turnQueue.markInitialTurnStarted();
            }
            if (event.type === 'error') {
              failure = event.message;
              turnSucceeded = false;
            }
            if (event.type === 'result') {
              sawResult = true;
              if (!event.success) {
                turnSucceeded = false;
                failure =
                  event.errorDetail ??
                  event.error ??
                  failure ??
                  'Letta could not complete this turn.';
              }
            }
            const rows = accumulator.apply(event);
            if (rows === lastRows) continue;
            lastRows = rows;
            if (pendingFallbackUsers.length > 0 && rows.length > 0) {
              committedMessages = [...committedMessages, ...pendingFallbackUsers];
              pendingFallbackUsers = [];
            }
            const now = Date.now();
            for (const [index, row] of rows.entries()) {
              const timing = liveTimings.get(row.key) ?? { startedAt: now };
              const next = rows[index + 1];
              if (
                (row.kind === 'tool_call' && row.result) ||
                (row.kind === 'reasoning' && next && next.kind !== 'reasoning')
              ) {
                timing.finishedAt ??= now;
              }
              liveTimings.set(row.key, timing);
            }
            messages = [
              ...committedMessages,
              ...transcript(rows, (row) => liveTimings.get(row.key)).filter(
                (message) => message.role !== 'user',
              ),
            ];
            publish(true);
          }

          if (signal.aborted || !sawResult || !turnSucceeded) break;
          await turnQueue.markInitialTurnStarted();
          const nextTurn = turnQueue.prepareNextTurn();
          if (!nextTurn.continue) break;
          commitSegment(accumulator.rows());
          accumulator.reset();
          pendingFallbackUsers = nextTurn.fallbackUserMessages;
          messages = committedMessages;
          publish(true);
        }

        turnQueue.close();
        finishActivity();
        const { messages: saved, lastMessageAt } = await history(
          client,
          conversationId,
          liveTimings,
          workspaceId,
        );
        const priorIds = new Set(previous.map(({ id }) => id));
        const hasNewMessages = saved.some(({ id }) => !priorIds.has(id));
        if (hasNewMessages) messages = response ? markQuestionAnswered(saved, response) : saved;

        let conversation: Conversation | undefined;
        const firstMessage =
          !previous.some(({ role }) => role === 'user' || role === 'assistant') &&
          saved.some(({ role }) => role === 'user');
        if (isMainChat) {
          if (hasNewMessages || updatedModel)
            conversation = {
              ...mainChat(conversationId, lastMessageAt),
              model: updatedModel?.modelHandle ?? input.model,
            };
        } else if (hasNewMessages || updatedModel) {
          try {
            const stored = await client.conversations.retrieve(conversationId);
            conversation = conversationSummary(
              firstMessage && !stored.summary?.trim()
                ? await client.conversations.update(conversationId, {
                    summary: firstMessageTitle(input),
                  })
                : stored,
            );
            conversation.draft = saved.length === 0 && isUntitledConversation(stored);
            if (updatedModel) conversation.model = updatedModel.modelHandle ?? input.model;
          } catch (error) {
            console.error('Could not refresh conversation details', error);
          }
        }
        return { messages, conversation, error: signal.aborted ? undefined : failure };
      } catch (error) {
        finishActivity();
        if (signal.aborted) return { messages };
        if (!messages?.length) throw error;
        return {
          messages,
          error: error instanceof Error ? error.message : 'The turn was interrupted.',
        };
      } finally {
        turnQueue.close();
        try {
          session?.close();
          await cloudClient?.close();
        } finally {
          active.delete(turnId);
        }
      }
    },
  );

  handleActiveTurn(channels.queue, async (turnId, rawInput, rawItemId) => {
    const input = readChatInput(rawInput);
    const itemId = rawItemId === undefined ? undefined : readId(rawItemId);
    const turn = active.get(turnId);
    if (!turn || turn.signal.aborted) return null;
    return turn.queue.enqueue(input, itemId);
  });

  handleActiveTurn(channels.unqueue, async (turnId, rawItemId) => {
    const itemId = readId(rawItemId);
    const turn = active.get(turnId);
    if (!turn) return false;
    return turn.queue.unqueue(itemId);
  });

  handleActiveTurn(channels.stop, (turnId) => active.get(turnId)?.stop());
}
