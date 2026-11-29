import {
  messagePreview,
  type Agent,
  type ChatApi,
  type Conversation,
  type Message,
  type TurnUpdate,
} from '../../shared/chat';
import type { AgentSchedule } from '../../shared/schedules';

export const scenarios = {
  loading: 'Loading agents',
  loadingChats: 'Loading conversations',
  loadingSchedules: 'Loading schedules',
  populated: 'Active conversation',
  blank: 'New conversation',
  agents: 'Agent with no conversations',
  empty: 'No agents',
  error: 'Connection error',
} as const;

export type Scenario = keyof typeof scenarios;

const agents: Agent[] = [
  { id: 'atlas', name: 'Atlas' },
  { id: 'lyra', name: 'Lyra' },
  { id: 'sage', name: 'Sage' },
];

function minutesAgo(minutes: number) {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

const conversations: Array<Conversation & { agentId: string }> = [
  {
    id: 'release',
    agentId: 'atlas',
    title: 'Release planning',
    lastMessageAt: minutesAgo(40),
    model: 'chatgpt-plus-pro/demo-gpt',
  },
  {
    id: 'notes',
    agentId: 'atlas',
    title: 'Notes from the workshop on open-source desktop apps',
    lastMessageAt: minutesAgo(180),
  },
  { id: 'reading', agentId: 'atlas', title: 'Reading list', lastMessageAt: minutesAgo(2880) },
  { id: 'ideas', agentId: 'lyra', title: 'Ideas for the studio', lastMessageAt: minutesAgo(1440) },
  { id: 'plans', agentId: 'lyra', title: 'Plans for the studio', lastMessageAt: null },
];

const sample: Message[] = [
  { id: 'hello', role: 'user', text: 'What should we focus on for the first Violet release?' },
  {
    id: 'reply',
    role: 'assistant',
    text: 'Start with the everyday loop: pick an agent, find a conversation, and send a message.\n\nOnce that feels natural, try reopening the same conversation after a restart. That will tell us whether the basics are ready.',
  },
  { id: 'followup', role: 'user', text: 'Let’s keep the first release that small.' },
  {
    id: 'confirm',
    role: 'assistant',
    text: 'Agreed. I’ll put those steps in the release checklist.',
  },
];

export function createDemoChat(scenario: Scenario): ChatApi {
  const workspaceAgents = scenario === 'empty' ? [] : [...agents];
  const chats = scenario === 'agents' ? [] : [...conversations];
  const history = new Map<string, Message[]>(scenario === 'populated' ? [['release', sample]] : []);
  const inactive = new Set<string>();
  const scheduleDefaults = {
    status: 'active',
    expiresAt: null,
    lastRunAt: null,
    timezone: 'America/Los_Angeles',
  } as const;
  const scheduleStore: Array<AgentSchedule & { agentId: string }> = [
    {
      ...scheduleDefaults,
      id: 'daily-brief',
      agentId: 'atlas',
      name: 'Daily briefing',
      lastRunAt: new Date(Date.now() - 24 * 60 * 60_000).toISOString(),
      description: 'Summarize open work and flag what needs attention.',
      prompt: 'Write today’s briefing from the project notes.',
      cron: '0 9 * * *',
      scheduledFor: null,
    },
    {
      ...scheduleDefaults,
      id: 'check-notes',
      agentId: 'atlas',
      name: 'Check release notes',
      description: 'Look for updates to the upcoming release.',
      prompt: 'Check the release notes for new entries.',
      cron: '* * * * *',
      scheduledFor: new Date(Date.now() + 12 * 60_000).toISOString(),
    },
    {
      ...scheduleDefaults,
      id: 'weekly-review',
      agentId: 'atlas',
      name: 'Weekly review',
      description: 'Collect decisions and follow-ups from this week.',
      prompt: 'Summarize the week’s decisions.',
      cron: '0 16 * * 5',
      scheduledFor: null,
    },
  ];
  const listeners = new Set<(update: TurnUpdate) => void>();
  let sequence = 0;
  const connectedModels = [
    { handle: 'demo/sonnet', label: 'Claude Sonnet' },
    { handle: 'chatgpt-plus-pro/demo-gpt', label: 'GPT' },
  ];
  const providers = [
    { id: 'chatgpt', name: 'ChatGPT (Codex subscription)', browserSignIn: true },
    { id: 'google', name: 'Google Gemini' },
    { id: 'openai', name: 'OpenAI' },
    { id: 'anthropic', name: 'Anthropic' },
    { id: 'ollama', name: 'Ollama' },
    { id: 'groq', name: 'Groq' },
    { id: 'mistral', name: 'Mistral' },
    { id: 'deepseek', name: 'DeepSeek' },
    { id: 'openrouter', name: 'OpenRouter' },
    { id: 'together', name: 'Together AI' },
    { id: 'fireworks', name: 'Fireworks AI' },
  ];
  const connectedProviders = new Set<string>();
  const modelFor = (provider: (typeof providers)[number]) => ({
    handle: `demo/${provider.id}`,
    label: provider.name,
  });

  return {
    listAgents: () => {
      if (scenario === 'loading') return new Promise<Agent[]>(() => {});
      if (scenario === 'error') return Promise.reject(new Error('The local App Server stopped.'));
      return Promise.resolve([...workspaceAgents]);
    },
    createAgent: (input) => {
      if (scenario === 'error') return Promise.reject(new Error('The local App Server stopped.'));
      const agent = { ...input, id: `agent-${++sequence}` };
      workspaceAgents.unshift(agent);
      return Promise.resolve({ agent });
    },
    listConversations: (agentId) => {
      if (scenario === 'loadingChats') return new Promise<Conversation[]>(() => {});
      return Promise.resolve(chats.filter((item) => item.agentId === agentId));
    },
    listSchedules: (agentId) =>
      scenario === 'loadingSchedules'
        ? new Promise<AgentSchedule[]>(() => {})
        : Promise.resolve(scheduleStore.filter((item) => item.agentId === agentId)),
    saveSchedule: (agentId, input, id) => {
      const index = scheduleStore.findIndex((item) => item.agentId === agentId && item.id === id);
      const next = {
        ...scheduleDefaults,
        ...scheduleStore[index],
        ...input,
        agentId,
        id: id ?? `schedule-${++sequence}`,
      };
      if (index === -1) scheduleStore.push(next);
      else scheduleStore[index] = next;
      return Promise.resolve(next);
    },
    deleteSchedule: (agentId, id) => {
      const index = scheduleStore.findIndex((item) => item.agentId === agentId && item.id === id);
      if (index >= 0) scheduleStore.splice(index, 1);
      return Promise.resolve();
    },
    changeSchedule: (agentId, id, action, scheduledFor) => {
      const index = scheduleStore.findIndex((item) => item.agentId === agentId && item.id === id);
      const schedule = scheduleStore[index];
      if (!schedule) return Promise.reject(new Error('Schedule not found.'));
      scheduleStore[index] = {
        ...schedule,
        lastRunAt: action === 'run' ? new Date().toISOString() : schedule.lastRunAt,
        status: action === 'pause' ? 'paused' : action === 'resume' ? 'active' : schedule.status,
        scheduledFor: scheduledFor ?? schedule.scheduledFor,
      };
      return Promise.resolve();
    },
    createConversation: (agentId) => {
      const draft = chats.find(
        (item) =>
          item.agentId === agentId && item.title === 'New chat' && !history.get(item.id)?.length,
      );
      if (draft) return Promise.resolve(draft);
      const item = {
        id: `draft-${++sequence}`,
        agentId,
        title: 'New chat',
        lastMessageAt: null,
        draft: true,
      };
      chats.unshift(item);
      return Promise.resolve(item);
    },
    listMessages: (id) => Promise.resolve(history.get(id) ?? []),
    listModels: () => Promise.resolve([...connectedModels]),
    getSubscriptionUsage: (providerName) =>
      Promise.resolve(
        providerName === 'chatgpt-plus-pro'
          ? [
              { remainingPercent: 72, durationMinutes: 300 },
              { remainingPercent: 48, durationMinutes: 10080 },
            ]
          : [],
      ),
    listModelCatalog: () =>
      Promise.resolve({
        models: [
          ...connectedModels,
          ...providers.filter(({ id }) => !connectedProviders.has(id)).map(modelFor),
        ],
        connectedHandles: connectedModels.map(({ handle }) => handle),
      }),
    listProviders: () =>
      Promise.resolve(
        providers.map((provider) => ({
          ...provider,
          baseName: provider.browserSignIn ? 'chatgpt-plus-pro' : provider.id,
          connectedNames: connectedProviders.has(provider.id)
            ? [provider.browserSignIn ? 'chatgpt-plus-pro' : provider.id]
            : [],
          description: provider.browserSignIn
            ? 'Storybook simulates browser sign-in.'
            : 'Use any sample API key to try provider setup in this preview.',
          fields: provider.browserSignIn
            ? []
            : [{ key: 'apiKey', label: 'API key', secret: true, required: true }],
          authMethods: [],
        })),
      ),
    listConnectedProviders: () =>
      Promise.resolve(
        providers
          .filter(({ id }) => connectedProviders.has(id))
          .map(({ id, name, browserSignIn }) => ({
            providerId: id,
            providerName: browserSignIn ? 'chatgpt-plus-pro' : id,
            name,
          })),
      ),
    connectProvider: ({ providerId }) => {
      const provider = providers.find(({ id }) => id === providerId);
      if (provider && !connectedProviders.has(providerId)) {
        connectedProviders.add(providerId);
        connectedModels.push(modelFor(provider));
      }
      return Promise.resolve();
    },
    disconnectProvider: (providerId) => {
      if (connectedProviders.delete(providerId)) {
        const index = connectedModels.findIndex(({ handle }) => handle === `demo/${providerId}`);
        if (index >= 0) connectedModels.splice(index, 1);
      }
      return Promise.resolve();
    },
    cancelProviderSignIn: () => Promise.resolve(),
    send: async (id, input) => {
      inactive.delete(id);
      const user: Message = { id: `user-${++sequence}`, role: 'user', text: messagePreview(input) };
      const reply: Message = { id: `assistant-${++sequence}`, role: 'assistant', text: '' };
      const before = [...(history.get(id) ?? []), user];
      const answer = 'This preview uses sample data. Theme changes only affect the preview.';
      for (const chunk of answer.match(/.{1,7}/g) ?? []) {
        await new Promise((resolve) => setTimeout(resolve, 50));
        if (inactive.has(id)) break;
        reply.text += chunk;
        for (const listener of listeners)
          listener({ conversationId: id, messages: [...before, { ...reply }] });
      }
      const messages = reply.text ? [...before, reply] : before;
      history.set(id, messages);
      const index = chats.findIndex((item) => item.id === id);
      const item = chats[index];
      if (!item) return { messages };
      const conversation = {
        ...item,
        title: item.draft ? messagePreview(input).replace(/\s+/g, ' ').slice(0, 64) : item.title,
        lastMessageAt: new Date().toISOString(),
        draft: false,
      };
      chats[index] = conversation;
      return { messages, conversation };
    },
    stop: (id) => {
      inactive.add(id);
      return Promise.resolve();
    },
    onTurnUpdate: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
