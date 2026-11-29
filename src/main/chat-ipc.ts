import { ipcMain, type IpcMainInvokeEvent, type WebContents } from 'electron';
import type { LettaConversation, LettaCodeSession, TranscriptRow } from '@letta-ai/letta-agent-sdk';
import type { AppServerClient } from '@letta-ai/letta-code/app-server-client';
import { randomUUID } from 'node:crypto';
import {
  channels,
  messagePreview,
  type Agent,
  type ConnectedProvider,
  type Conversation,
  type Message,
  type ModelCatalog,
  type ProviderOption,
  type SubscriptionWindow,
  type TurnResult,
  type TurnUpdate,
} from '../shared/chat';
import { loadAgentAvatar, prepareAgentAvatar } from './agent-avatars';
import type { LocalRuntime } from './local-runtime';
import { readChatInput, toLettaMessage } from './chat-input';
import { changeSchedule, deleteSchedule, listSchedules, saveSchedule } from './schedules';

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

function transcript(rows: readonly TranscriptRow[]): Message[] {
  return rows.flatMap((row) => {
    if (row.kind !== 'user' && row.kind !== 'assistant') return [];
    // Letta prepends harness context to the first stored user message.
    const text =
      row.kind === 'user'
        ? row.text.replace(/^(?:\s*<system-reminder>[\s\S]*?<\/system-reminder>)+\s*/, '')
        : row.text;
    return text.trim() ? [{ id: row.key, role: row.kind, text }] : [];
  });
}

function readId(value: unknown): string {
  if (typeof value !== 'string' || !value || value.length > 256) throw new Error('Invalid ID.');
  return value;
}

export function registerChatIpc(
  runtime: LocalRuntime,
  isTrusted: (event: IpcMainInvokeEvent) => boolean,
) {
  const active = new Map<string, { session?: LettaCodeSession; stopped: boolean }>();
  const openingDrafts = new Map<string, Promise<Conversation>>();

  function handle<T>(
    channel: string,
    action: (sender: WebContents, ...args: unknown[]) => T | Promise<T>,
  ) {
    ipcMain.handle(channel, (event, ...args: unknown[]) => {
      if (!isTrusted(event)) throw new Error('Unknown chat client.');
      return action(event.sender, ...args);
    });
  }

  async function history(conversationId: string) {
    const [{ createTranscriptAccumulator }, client] = await Promise.all([
      import('@letta-ai/letta-agent-sdk'),
      runtime.client(),
    ]);
    const page = await client.conversations.listMessages(conversationId, {
      limit: 100,
      order: 'desc',
    });
    return transcript(createTranscriptAccumulator().rebase(page, { order: 'desc' }));
  }

  handle(channels.agents, async () => {
    const client = await runtime.client();
    const agents = await client.agents.list({ limit: 100 });
    return Promise.all(
      agents.map(async ({ id, name, model }) => ({
        id,
        name,
        model: model ?? undefined,
        avatar: await loadAgentAvatar(id),
      })),
    );
  });

  handle(channels.newAgent, async (_sender, input) => {
    if (!input || typeof input !== 'object') throw new Error('Invalid agent details.');
    const { name, avatar } = input as { name?: unknown; avatar?: unknown };
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 80) {
      throw new Error('Enter an agent name between 1 and 80 characters.');
    }

    const client = await runtime.client();
    const { entries, availableHandles } = await client.models.list();
    const model =
      entries.find(({ isDefault, handle }) => isDefault && availableHandles?.includes(handle))
        ?.handle ?? availableHandles?.[0];
    const picture = await prepareAgentAvatar(avatar);
    try {
      const id = await client.createAgent({ name: name.trim(), model });
      const agent: Agent = { id, name: name.trim(), model };
      if (picture) {
        try {
          agent.avatar = await picture.save(id);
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

  async function loadModelCatalog(): Promise<ModelCatalog> {
    const client = await runtime.client();
    const { entries, availableHandles } = await client.models.list();
    const models = new Map(entries.map(({ handle, label }) => [handle, { handle, label }]));
    for (const handle of availableHandles ?? []) {
      if (!models.has(handle)) models.set(handle, { handle, label: handle });
    }
    return { models: [...models.values()], connectedHandles: availableHandles ?? null };
  }

  handle(channels.modelCatalog, loadModelCatalog);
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
  handle(channels.models, async () => {
    const { models, connectedHandles } = await loadModelCatalog();
    if (!connectedHandles) return models;
    const connected = new Set(connectedHandles);
    return models.filter(({ handle }) => connected.has(handle));
  });

  handle(channels.conversations, async (_sender, agentId) => {
    const client = await runtime.client();
    const conversations = await client.conversations.list({
      agentId: readId(agentId),
      limit: 100,
      orderBy: 'lastMessageAt',
      order: 'desc',
    });
    return Promise.all(
      conversations.map(async (conversation) => {
        const summary = conversationSummary(conversation);
        if (!isUntitledConversation(conversation)) return summary;
        // Local Letta can report a timestamp for an empty conversation after reload.
        const messages = await history(conversation.id).catch(() => undefined);
        return { ...summary, draft: messages?.length === 0 };
      }),
    );
  });

  async function openDraft(agentId: string): Promise<Conversation> {
    const client = await runtime.client();
    const limit = 100;
    let after: string | undefined;
    for (;;) {
      const conversations = await client.conversations.list({
        agentId,
        archiveStatus: 'unarchived',
        limit,
        after,
      });
      for (const conversation of conversations) {
        if (
          !conversation.archived &&
          isUntitledConversation(conversation) &&
          !(await history(conversation.id)).length
        ) {
          return { ...conversationSummary(conversation), draft: true };
        }
      }
      const next = conversations.at(-1)?.id;
      if (conversations.length < limit || !next || after === next) break;
      after = next;
    }
    return { ...conversationSummary(await client.conversations.create({ agentId })), draft: true };
  }

  handle(channels.newConversation, (_sender, rawAgentId) => {
    const agentId = readId(rawAgentId);
    const pending = openingDrafts.get(agentId);
    if (pending) return pending;

    const draft = openDraft(agentId).finally(() => openingDrafts.delete(agentId));
    openingDrafts.set(agentId, draft);
    return draft;
  });

  handle(channels.messages, (_sender, conversationId) => history(readId(conversationId)));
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

  handle(channels.send, async (sender, rawId, rawInput): Promise<TurnResult> => {
    const conversationId = readId(rawId);
    const input = readChatInput(rawInput);
    const content = toLettaMessage(input);
    if (active.has(conversationId)) throw new Error('This chat is already responding.');

    const turn: { session?: LettaCodeSession; stopped: boolean } = { stopped: false };
    active.set(conversationId, turn);
    let messages: Message[] = [];

    try {
      const [{ createTranscriptAccumulator }, client, previous] = await Promise.all([
        import('@letta-ai/letta-agent-sdk'),
        runtime.client(),
        history(conversationId),
      ]);
      messages = previous;
      if (turn.stopped) return { messages };

      const session = client.resumeSession(conversationId, {
        permissionMode: 'strict',
        canUseTool: () => ({
          behavior: 'deny',
          message: 'Tool approvals are unavailable in Violet.',
        }),
      });
      turn.session = session;
      const accumulator = createTranscriptAccumulator();
      const user: Message = { id: randomUUID(), role: 'user', text: messagePreview(input) };
      const updatedModel = input.model
        ? await session.updateModel({ modelHandle: input.model })
        : undefined;
      if (turn.stopped) return { messages };
      await session.send(content);
      messages = [...previous, user];
      if (turn.stopped) await session.abort();

      let failure: string | undefined;
      let lastRows: readonly TranscriptRow[] | undefined;
      for await (const event of session.stream()) {
        if (event.type === 'error') failure = event.message;
        if (event.type === 'result' && !event.success) {
          failure =
            event.errorDetail ?? event.error ?? failure ?? 'Letta could not complete this turn.';
        }
        const rows = accumulator.apply(event);
        if (rows === lastRows) continue;
        lastRows = rows;
        messages = [
          ...previous,
          user,
          ...transcript(rows).filter((message) => message.role === 'assistant'),
        ];
        if (!sender.isDestroyed()) {
          const update: TurnUpdate = { conversationId, messages };
          sender.send(channels.turn, update);
        }
      }

      const saved = await history(conversationId);
      const priorIds = new Set(previous.map(({ id }) => id));
      const hasNewMessages = saved.some(({ id }) => !priorIds.has(id));
      if (hasNewMessages) messages = saved;

      let conversation: Conversation | undefined;
      const firstMessage = !previous.length && saved.some(({ role }) => role === 'user');
      if (hasNewMessages || updatedModel) {
        try {
          const stored = await client.conversations.retrieve(conversationId);
          const title = Array.from(
            (input.text || input.attachments[0]?.name || 'New chat').replace(/\s+/g, ' '),
          )
            .slice(0, 64)
            .join('');
          conversation = conversationSummary(
            firstMessage && !stored.summary?.trim()
              ? await client.conversations.update(conversationId, { summary: title })
              : stored,
          );
          conversation.draft = saved.length === 0 && isUntitledConversation(stored);
          if (updatedModel) conversation.model = updatedModel.modelHandle ?? input.model;
        } catch (error) {
          console.error('Could not refresh conversation details', error);
        }
      }
      return { messages, conversation, error: turn.stopped ? undefined : failure };
    } catch (error) {
      if (turn.stopped) return { messages };
      if (!messages.length) throw error;
      return {
        messages,
        error: error instanceof Error ? error.message : 'The turn was interrupted.',
      };
    } finally {
      turn.session?.close();
      active.delete(conversationId);
    }
  });

  handle(channels.stop, async (_sender, rawId) => {
    const turn = active.get(readId(rawId));
    if (!turn) return;
    turn.stopped = true;
    await turn.session?.abort();
  });
}
