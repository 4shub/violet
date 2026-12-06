import {
  firstMessageTitle,
  mainChat,
  messagePreview,
  inputImages,
  queuedMessagePreview,
  type Agent,
  type ChatApi,
  type ChatInput,
  type CloudAccountStatus,
  type Conversation,
  type Message,
  type QueuedMessage,
  type TurnUpdate,
} from '../../shared/chat';
import type { MemoryCommit, MemoryFile } from '../../shared/memory';
import type { Project } from '../../shared/projects';
import type { AgentSchedule } from '../../shared/schedules';

export const scenarios = {
  loading: 'Loading agents',
  loadingChats: 'Loading conversations',
  loadingSchedules: 'Loading schedules',
  loadingMemory: 'Loading memory',
  populated: 'Active conversation',
  longChat: 'Long conversation with Markdown',
  chatActivity: 'Thinking and tool calls',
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

const memoryFiles: MemoryFile[] = (
  [
    ['persona.md', '# Persona\nWrite brief, practical release notes. Ask before publishing.', 9],
    ['system/workspace.md', '# Workspace\nViolet uses Electron, React, and Letta Code.', 6],
    ['system/preferences.md', '# Preferences\nFollow the system appearance.', 3],
    [
      'projects/violet.md',
      '# Violet\nBuild chat and agent management around the local App Server.',
      12,
    ],
    [
      'references/releases.md',
      '# Releases\nRecord version, platform, and the matching test run.',
      4,
    ],
    ['notes/testing.md', '# Testing\nUse a disposable profile for desktop checks.', 2],
    ['skills/release-notes/SKILL.md', '# Release notes\nGroup changes by what users can do.', 7],
    ['skills/theme-review/SKILL.md', '# Theme review\nCheck light and dark Storybook previews.', 4],
    ['skills/chat-triage/SKILL.md', '# Chat triage\nCheck the transcript before responding.', 2],
  ] as const
).map(([path, text, repeats]) => {
  const preview = (text + '\n\n').repeat(repeats).trim();
  return {
    path,
    bytes: new TextEncoder().encode(preview).length,
    preview,
    truncated: false,
  };
});

const memoryCommits: MemoryCommit[] = [
  {
    sha: 'f30c7a8fce38',
    message: 'Document release note workflow',
    timestamp: minutesAgo(25),
    author: 'Atlas',
  },
  {
    sha: '1d43bd69182f',
    message: 'Update workspace preferences',
    timestamp: minutesAgo(180),
    author: 'Atlas',
  },
  {
    sha: '5aefa62dd10b',
    message: 'Initialize memory',
    timestamp: minutesAgo(2880),
    author: 'Letta Agent',
  },
];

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

const markdownExample = [
  '## Release checklist',
  'The **desktop build** is ready for review.',
  '- [x] Run the smoke tests\n- [ ] Review the release notes',
  '| Platform | Status |\n| --- | --- |\n| macOS | Ready |\n| Linux | Pending |',
  '```sh\nnpm run check\n```',
  '> Verify the installer on a clean profile.',
].join('\n\n');

const longHistory: Message[] = Array.from({ length: 600 }, (_, index) => ({
  id: `history-${index + 1}`,
  role: index % 2 ? 'assistant' : 'user',
  text:
    index === 599
      ? markdownExample
      : index % 7 === 3
        ? `### Message ${index + 1}\n\n${markdownExample}`
        : `Message ${index + 1}\n\n${index % 2 ? 'The checklist is ready.' : 'Can you check the next release item?'}`,
}));

const activitySample: Message[] = [
  { id: 'activity-user', role: 'user', text: 'Check the release notes and update the checklist.' },
  {
    id: 'activity-thinking',
    role: 'reasoning',
    text: 'I’ll find the latest release notes before updating the checklist.',
    startedAt: 1000,
    finishedAt: 5000,
  },
  {
    id: 'activity-search',
    role: 'tool',
    name: 'search_notes',
    argumentsText: '{ "query": "Violet release" }',
    argumentsComplete: true,
    startedAt: 5000,
    finishedAt: 52000,
    result: { content: 'Release notes found. The desktop smoke test passed.', isError: false },
  },
  {
    id: 'activity-thinking-next',
    role: 'reasoning',
    text: 'The smoke test passed, so I’ll mark that item complete in the checklist.',
    startedAt: 52000,
    finishedAt: 54000,
  },
  {
    id: 'activity-update',
    role: 'tool',
    name: 'update_checklist',
    argumentsText: '{ "task": "Desktop smoke test", "done": true }',
    argumentsComplete: true,
    startedAt: 54000,
    finishedAt: 69000,
    result: { content: 'The release checklist is read-only.', isError: true },
  },
  {
    id: 'activity-reply',
    role: 'assistant',
    text: 'The release notes confirm the desktop smoke test passed. The checklist is read-only, so it still needs a manual update.',
  },
];

function activityStages(turnId: string) {
  const startedAt = Date.now();
  const thinking: Message = {
    id: `${turnId}-thinking`,
    role: 'reasoning',
    text: 'I’ll check the saved notes for the latest release status.',
    startedAt,
  };
  const thought = { ...thinking, finishedAt: startedAt + 1200 };
  const tool: Extract<Message, { role: 'tool' }> = {
    id: `${turnId}-search`,
    role: 'tool',
    name: 'search_notes',
    argumentsComplete: false,
    argumentsText: '{ "query":',
    startedAt: thought.finishedAt,
  };
  const running = {
    ...tool,
    argumentsText: '{ "query": "release status" }',
    argumentsComplete: true,
  };
  const complete = {
    ...running,
    finishedAt: thought.finishedAt + 2700,
    result: { content: 'The desktop smoke test passed.', isError: false },
  };
  return [
    { messages: [thinking], duration: 1200 },
    { messages: [thought, tool], duration: 1200 },
    { messages: [thought, running], duration: 1500 },
    { messages: [thought, complete], duration: 400 },
  ];
}

export function createDemoChat(scenario: Scenario): ChatApi {
  const workspaceAgents = scenario === 'empty' ? [] : [...agents];
  const chats = [
    ...workspaceAgents.map(({ id }) => ({
      ...mainChat(id, id === 'atlas' && scenario !== 'agents' ? minutesAgo(25) : null),
      agentId: id,
    })),
    ...(scenario === 'agents' ? [] : conversations),
  ];
  const history = new Map<string, Message[]>();
  if (scenario !== 'agents' && workspaceAgents.some(({ id }) => id === 'atlas')) {
    history.set('atlas', sample.slice(0, 1));
  }
  if (scenario === 'populated') history.set('release', sample);
  if (scenario === 'longChat') history.set('release', [...activitySample, ...longHistory]);
  if (scenario === 'chatActivity') history.set('release', activitySample);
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
  const activeQueues = new Map<string, Array<{ id: string; text: string; input: ChatInput }>>();
  let sequence = 0;
  const projectStore: Array<Project & { agentId: string }> = [];
  const toProject = (entry: Project & { agentId: string }): Project => ({
    id: entry.id,
    name: entry.name,
    directory: entry.directory,
    device: entry.device,
    conversationIds: [...entry.conversationIds],
    createdAt: entry.createdAt,
  });
  const sampleDirectories = [
    '/Users/demo/Developer/violet',
    '/Users/demo/Developer/letta-code',
    '/Users/demo/Developer/docs',
  ];
  let directoryChoice = 0;
  const connectedModels = [
    { handle: 'demo/sonnet', label: 'Claude Sonnet', providerId: 'anthropic' },
    { handle: 'chatgpt-plus-pro/demo-gpt', label: 'GPT', providerId: 'chatgpt' },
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
  let cloudAccount: CloudAccountStatus = {
    connectionType: 'Local',
    preferredEnvironment: 'local',
    hasApiKey: false,
  };
  const modelFor = (provider: (typeof providers)[number]) => ({
    handle: `demo/${provider.id}`,
    label: provider.name,
    providerId: provider.id,
  });

  return {
    getCloudAccount: () => Promise.resolve(cloudAccount),
    updateCloudAccount: (change) => {
      cloudAccount = { ...cloudAccount };
      if ('connectionType' in change) {
        cloudAccount.connectionType = change.connectionType;
        if (change.connectionType !== 'Both') {
          cloudAccount.preferredEnvironment = change.connectionType === 'Cloud' ? 'cloud' : 'local';
        }
      } else if ('preferredEnvironment' in change) {
        cloudAccount.preferredEnvironment = change.preferredEnvironment;
      } else if ('selectWorkspaceId' in change) {
        cloudAccount.workspaceId = change.selectWorkspaceId;
        cloudAccount.preferredEnvironment = 'cloud';
      } else if ('multipleApiKeys' in change) {
        cloudAccount.multipleApiKeys = change.multipleApiKeys;
        if (change.multipleApiKeys) {
          cloudAccount.apiKeys = change.apiKeys.map(({ name, workspaceId }) => ({
            name,
            workspaceId: workspaceId ?? crypto.randomUUID(),
          }));
          cloudAccount.workspaceId =
            cloudAccount.apiKeys.find(({ workspaceId }) => workspaceId === cloudAccount.workspaceId)
              ?.workspaceId ?? cloudAccount.apiKeys[0]?.workspaceId;
          cloudAccount.hasApiKey = Boolean(cloudAccount.workspaceId);
          if (change.selectCloud && cloudAccount.hasApiKey) {
            cloudAccount.preferredEnvironment = 'cloud';
          } else if (!cloudAccount.hasApiKey && cloudAccount.connectionType === 'Both') {
            cloudAccount.preferredEnvironment = 'local';
          }
        }
      } else {
        const previousId = cloudAccount.workspaceId;
        cloudAccount.hasApiKey = Boolean(change.apiKey?.trim());
        cloudAccount.workspaceId = cloudAccount.hasApiKey
          ? (previousId ?? 'demo-cloud')
          : undefined;
        if (cloudAccount.workspaceId) {
          if (!cloudAccount.apiKeys?.some(({ workspaceId }) => workspaceId === previousId)) {
            cloudAccount.apiKeys = [
              ...(cloudAccount.apiKeys ?? []),
              { name: 'Cloud', workspaceId: cloudAccount.workspaceId },
            ];
          }
        } else {
          cloudAccount.apiKeys = cloudAccount.apiKeys?.filter(
            ({ workspaceId }) => workspaceId !== previousId,
          );
        }
        if (change.apiKey === null && cloudAccount.connectionType === 'Both') {
          cloudAccount.preferredEnvironment = 'local';
        } else if (change.selectCloud && cloudAccount.hasApiKey) {
          cloudAccount.preferredEnvironment = 'cloud';
        }
      }
      return Promise.resolve(cloudAccount);
    },
    listMemory: (agentId) =>
      scenario === 'loadingMemory'
        ? new Promise(() => {})
        : Promise.resolve({ enabled: true, files: agentId === 'atlas' ? memoryFiles : [] }),
    listMemoryHistory: (agentId) => Promise.resolve(agentId === 'atlas' ? memoryCommits : []),
    listAgents: () => {
      if (scenario === 'loading') return new Promise<Agent[]>(() => {});
      if (scenario === 'error') return Promise.reject(new Error('The local App Server stopped.'));
      return Promise.resolve([...workspaceAgents]);
    },
    setAgentFavorite: (id, favorite) => {
      const index = workspaceAgents.findIndex((agent) => agent.id === id);
      const agent = workspaceAgents[index];
      if (!agent) return Promise.reject(new Error('Agent not found.'));
      workspaceAgents[index] = { ...agent, favorite };
      return Promise.resolve();
    },
    createAgent: (input) => {
      if (scenario === 'error') return Promise.reject(new Error('The local App Server stopped.'));
      const agent = { ...input, id: `agent-${++sequence}` };
      workspaceAgents.unshift(agent);
      chats.push({ ...mainChat(agent.id), agentId: agent.id });
      return Promise.resolve({ agent });
    },
    listConversations: (agentId) => {
      if (scenario === 'loadingChats') return new Promise<Conversation[]>(() => {});
      return Promise.resolve(chats.filter((item) => item.agentId === agentId));
    },
    changeConversation: (agentId, id, action) => {
      const index = chats.findIndex((item) => item.id === id && item.agentId === agentId);
      const conversation = chats[index];
      if (!conversation) return Promise.reject(new Error('Conversation not found.'));
      if (action === 'archive') chats.splice(index, 1);
      else chats[index] = { ...conversation, pinned: action === 'pin' };
      return Promise.resolve();
    },
    renameConversation: (agentId, id, title) => {
      const index = chats.findIndex((item) => item.id === id && item.agentId === agentId);
      const conversation = chats[index];
      if (!conversation) return Promise.reject(new Error('Conversation not found.'));
      chats[index] = { ...conversation, title };
      return Promise.resolve();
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
    createConversation: (agentId, projectId, sendingDraftIds, model) => {
      const assigned = new Set(
        projectStore
          .filter((item) => item.agentId === agentId)
          .flatMap(({ conversationIds }) => conversationIds),
      );
      const project = projectId
        ? projectStore.find((item) => item.agentId === agentId && item.id === projectId)
        : undefined;
      const draft = chats.find(
        (item) =>
          item.agentId === agentId &&
          item.title === 'New chat' &&
          !sendingDraftIds?.includes(item.id) &&
          !activeQueues.has(item.id) &&
          !history.get(item.id)?.length &&
          (project ? project.conversationIds.includes(item.id) : !assigned.has(item.id)),
      );
      if (draft) {
        draft.model = model;
        return Promise.resolve(draft);
      }
      const item = {
        id: `draft-${++sequence}`,
        agentId,
        title: 'New chat',
        lastMessageAt: null,
        draft: true,
        model,
      };
      chats.unshift(item);
      if (project && !project.conversationIds.includes(item.id)) {
        project.conversationIds = [...project.conversationIds, item.id];
      }
      return Promise.resolve(item);
    },
    listProjects: (agentId) =>
      Promise.resolve(projectStore.filter((item) => item.agentId === agentId).map(toProject)),
    chooseProjectDirectory: () =>
      Promise.resolve(sampleDirectories[directoryChoice++ % sampleDirectories.length]),
    createProject: (agentId, input) => {
      const project: Project = {
        id: `project-${++sequence}`,
        name: input.name.trim(),
        directory: input.directory,
        device: 'current',
        conversationIds: [],
        createdAt: new Date().toISOString(),
      };
      projectStore.push({ ...project, agentId });
      return Promise.resolve(project);
    },
    renameProject: (agentId, projectId, name) => {
      const entry = projectStore.find((item) => item.agentId === agentId && item.id === projectId);
      if (!entry) return Promise.reject(new Error('Project not found.'));
      entry.name = name.trim();
      return Promise.resolve(toProject(entry));
    },
    deleteProject: (agentId, projectId) => {
      const index = projectStore.findIndex(
        (item) => item.agentId === agentId && item.id === projectId,
      );
      if (index >= 0) projectStore.splice(index, 1);
      return Promise.resolve();
    },
    setConversationProject: (agentId, conversationId, projectId) => {
      for (const entry of projectStore) {
        if (entry.agentId !== agentId) continue;
        const without = entry.conversationIds.filter((id) => id !== conversationId);
        entry.conversationIds = entry.id === projectId ? [...without, conversationId] : without;
      }
      return Promise.resolve(
        projectStore.filter((item) => item.agentId === agentId).map(toProject),
      );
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
      const queueEntries: Array<{ id: string; text: string; input: ChatInput }> = [];
      activeQueues.set(id, queueEntries);
      let messages = [...(history.get(id) ?? [])];
      function queueSnapshot(): QueuedMessage[] {
        return queueEntries.map(({ id: itemId, text }) => ({ id: itemId, text }));
      }
      function publish(next: Message[]) {
        messages = next;
        for (const listener of listeners) {
          listener({ conversationId: id, messages, queue: queueSnapshot() });
        }
      }

      async function runTurn(turnInput: ChatInput) {
        const user: Message = {
          id: `user-${++sequence}`,
          role: 'user',
          text: messagePreview(turnInput),
          images: inputImages(turnInput),
        };
        const reply: Message = { id: `assistant-${++sequence}`, role: 'assistant', text: '' };
        const before = [...messages, user];
        publish(before);

        if (scenario === 'chatActivity') {
          for (const stage of activityStages(user.id)) {
            if (inactive.has(id)) break;
            publish([...before, ...stage.messages]);
            await new Promise((resolve) => setTimeout(resolve, stage.duration));
          }
        }

        const activity = messages;
        const answer =
          scenario === 'chatActivity'
            ? 'The latest release notes confirm that the desktop smoke test passed.'
            : scenario === 'longChat'
              ? markdownExample
              : 'This preview uses sample data. Theme changes only affect the preview.';
        for (const chunk of answer.match(/[\s\S]{1,7}/g) ?? []) {
          await new Promise((resolve) => setTimeout(resolve, 50));
          if (inactive.has(id)) break;
          reply.text += chunk;
          publish([...activity, { ...reply }]);
        }
        if (inactive.has(id)) {
          const finishedAt = Date.now();
          messages = messages.map((message, index) =>
            index >= before.length &&
            message.startedAt !== undefined &&
            message.finishedAt === undefined
              ? { ...message, finishedAt }
              : message,
          );
        }
      }

      try {
        await runTurn(input);
        while (!inactive.has(id) && queueEntries.length > 0) {
          const next = queueEntries.shift();
          if (!next) break;
          await runTurn(next.input);
        }
      } finally {
        activeQueues.delete(id);
      }

      history.set(id, messages);
      const index = chats.findIndex((item) => item.id === id);
      const item = chats[index];
      if (!item) return { messages };
      const conversation = {
        ...item,
        title: item.draft ? firstMessageTitle(input) : item.title,
        lastMessageAt: new Date().toISOString(),
        draft: false,
      };
      chats[index] = conversation;
      return { messages, conversation };
    },
    queue: (id, input, itemId) => {
      const entries = activeQueues.get(id);
      if (!entries || inactive.has(id)) return Promise.resolve(null);
      const entry = {
        id: itemId ?? `queue-${++sequence}`,
        text: queuedMessagePreview(input) || 'Queued message',
        input,
      };
      entries.push(entry);
      const queue = entries.map(({ id: entryId, text }) => ({ id: entryId, text }));
      for (const listener of listeners) listener({ conversationId: id, queue });
      return Promise.resolve({ id: entry.id, text: entry.text });
    },
    unqueue: (id, itemId) => {
      const entries = activeQueues.get(id);
      if (!entries) return Promise.resolve(false);
      const index = entries.findIndex((entry) => entry.id === itemId);
      if (index < 0) return Promise.resolve(false);
      entries.splice(index, 1);
      const queue = entries.map(({ id: entryId, text }) => ({ id: entryId, text }));
      for (const listener of listeners) listener({ conversationId: id, queue });
      return Promise.resolve(true);
    },
    stop: (id) => {
      inactive.add(id);
      const entries = activeQueues.get(id);
      if (entries) entries.length = 0;
      return Promise.resolve();
    },
    onTurnUpdate: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
