import type { AgentSchedule, ScheduleAction, ScheduleInput } from './schedules';
import type { MemoryCommit, MemoryIndex } from './memory';
import type { NewProject, Project } from './projects';
import type {
  AskUserQuestionReceipt,
  AskUserQuestionResponse,
} from '@letta-ai/letta-code/ask-user-question';

export interface Agent {
  id: string;
  name: string;
  model?: string;
  avatar?: string;
  favorite?: boolean;
}

export interface NewAgent {
  name: string;
  avatar?: string;
}

export interface Conversation {
  id: string;
  title: string;
  lastMessageAt: string | null;
  main?: boolean;
  draft?: boolean;
  pinned?: boolean;
  model?: string;
}

export function mainChat(agentId: string, lastMessageAt: string | null = null): Conversation {
  return { id: agentId, title: 'Main Chat', lastMessageAt, main: true };
}

export type ConversationAction = 'pin' | 'unpin' | 'archive';

export interface SubscriptionWindow {
  remainingPercent: number;
  durationMinutes: number | null;
}

export interface ChatModel {
  handle: string;
  label: string;
  providerId?: string;
}

export function modelProviderId(handle?: string) {
  if (!handle) return undefined;
  const separator = handle.indexOf('/');
  return separator > 0 ? handle.slice(0, separator) : undefined;
}

export interface ModelCatalog {
  models: ChatModel[];
  connectedHandles: string[] | null;
  byokProviderAliases?: Record<string, string>;
}

export interface ProviderField {
  key: string;
  label: string;
  placeholder?: string;
  secret?: boolean;
  required?: boolean;
}

export interface ProviderOption {
  id: string;
  name: string;
  baseName: string;
  connectedNames: string[];
  description: string;
  browserSignIn?: boolean;
  fields: ProviderField[];
  authMethods: { id: string; label: string; fields: ProviderField[] }[];
}

export interface ProviderConnection {
  providerId: string;
  authMethodId?: string;
  fields: Record<string, string>;
}

export interface ConnectedProvider {
  providerId: string;
  providerName: string;
  name: string;
}

export interface Attachment {
  name: string;
  bytes: ArrayBuffer;
}

export interface ChatInput {
  text: string;
  model?: string;
  attachments: Attachment[];
  computer?: ChatComputer;
  cwd?: string;
  questionAnswer?: QuestionAnswer;
}

export interface QuestionAnswer {
  toolCallId: string;
  answers: Record<string, string>;
}

export type ChatComputer = { kind: 'device' | 'cloud' };

export interface DeviceDirectories {
  get: (conversationId: string) => Promise<string>;
  choose: (conversationId: string) => Promise<string | undefined>;
}

export const attachmentLimits = { count: 4, totalBytes: 6 * 1024 * 1024, textBytes: 128 * 1024 };

export function attachmentMediaType(name: string) {
  const extension = name.split('.').at(-1)?.toLowerCase();
  switch (extension) {
    case 'png':
      return 'image/png';
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'gif':
      return 'image/gif';
    case 'webp':
      return 'image/webp';
  }
  return undefined;
}

export function messagePreview(input: ChatInput) {
  return [input.text, ...input.attachments.map(({ name }) => `📎 ${name}`)]
    .filter(Boolean)
    .join('\n');
}

export function queuedMessagePreview(input: ChatInput) {
  return messagePreview(input).replace(/\s+/g, ' ').trim();
}

export interface QueuedMessage {
  id: string;
  text: string;
}

export function firstMessageTitle(input: ChatInput) {
  const text = input.text || input.attachments[0]?.name || 'New chat';
  return Array.from(text.replace(/\s+/g, ' ')).slice(0, 64).join('');
}

export interface MessageTiming {
  startedAt?: number;
  finishedAt?: number;
}

export interface MessageImage {
  name: string;
  url: string;
}

export function inputImages(input: ChatInput): MessageImage[] | undefined {
  const images = input.attachments.flatMap(({ name, bytes }) => {
    const mediaType = attachmentMediaType(name);
    if (!mediaType) return [];
    const data = new Uint8Array(bytes);
    const chunks: string[] = [];
    for (let offset = 0; offset < data.length; offset += 32_768) {
      chunks.push(String.fromCharCode(...data.subarray(offset, offset + 32_768)));
    }
    return [{ name, url: `data:${mediaType};base64,${btoa(chunks.join(''))}` }];
  });
  return images.length ? images : undefined;
}

// Only embedded raster images are displayed; history must not trigger remote requests.
export function isPreviewImageUrl(url: string) {
  return /^data:image\/(?:png|jpeg|gif|webp);base64,[a-z\d+/=\s]+$/i.test(url);
}

export function contentImages(content: unknown): MessageImage[] | undefined {
  if (!Array.isArray(content)) return;
  const images: MessageImage[] = [];
  let name: string | undefined;
  for (const part of content) {
    if (!part || typeof part !== 'object') continue;
    const record = part as Record<string, unknown>;
    if (record.type === 'text' && typeof record.text === 'string') {
      name = /(?:^|\r?\n)Attachment: ([^\r\n]+)\s*$/.exec(record.text)?.[1]?.trim();
    }
    if (record.type !== 'image' || !record.source || typeof record.source !== 'object') continue;
    const source = record.source as Record<string, unknown>;
    const url =
      typeof source.data === 'string' && typeof source.media_type === 'string'
        ? `data:${source.media_type};base64,${source.data}`
        : typeof source.url === 'string'
          ? source.url
          : '';
    if (isPreviewImageUrl(url)) images.push({ name: name || `Image ${images.length + 1}`, url });
    name = undefined;
  }
  return images.length ? images : undefined;
}

export type Message = MessageTiming &
  (
    | {
        id: string;
        role: 'user' | 'assistant' | 'reasoning';
        text: string;
        images?: MessageImage[];
      }
    | {
        id: string;
        role: 'notification';
        summary: string;
        source?: string;
        detail?: string;
      }
    | {
        id: string;
        role: 'question';
        request: AskUserQuestionReceipt;
        response?: AskUserQuestionResponse;
      }
    | {
        id: string;
        role: 'tool';
        name: string;
        argumentsText?: string;
        argumentsComplete: boolean;
        result?: { content: string; isError: boolean };
      }
  );

export interface HiddenTranscriptRow {
  key: string;
  kind: 'user' | 'assistant' | 'reasoning';
  uuid?: string;
  reason: 'task-notification' | 'system-context' | 'empty';
  rawPreview: string;
}

export interface ConversationDebugDump {
  capturedAt: string;
  app: {
    version: string;
    platform: string;
    electron?: string;
  };
  environment: Environment;
  conversationId: string;
  lastMessageAt: string | null;
  counts: {
    rawMessages: number;
    transcriptRows: number;
    renderedMessages: number;
    hiddenRows: number;
  };
  hiddenRows: HiddenTranscriptRow[];
  rawMessages: unknown[];
  transcriptRows: unknown[];
  renderedMessages: unknown[];
}

export interface TurnUpdate {
  conversationId: string;
  messages?: Message[];
  queue?: QueuedMessage[];
}

export interface TurnResult {
  /** Null when stopped before history loaded; keep the renderer’s pre-send messages. */
  messages: Message[] | null;
  conversation?: Conversation;
  error?: string;
}

export const connectionTypes = ['Local', 'Cloud', 'Both'] as const;
export type ConnectionType = (typeof connectionTypes)[number];
export const lettaApiKeysUrl = 'https://chat.letta.com/preferences/api-keys';
export const lettaModelsUrl = 'https://chat.letta.com/preferences/models';

export function isConnectionType(value: unknown): value is ConnectionType {
  return connectionTypes.some((type) => type === value);
}

export interface CloudAccountStatus {
  connectionType: ConnectionType;
  preferredEnvironment: Environment;
  hasApiKey: boolean;
  needsOnboarding?: boolean;
  workspaceId?: string;
  multipleApiKeys?: boolean;
  apiKeys?: CloudApiKeyProfile[];
}

export interface CloudApiKeyProfile {
  workspaceId: string;
  name: string;
}

export const cloudApiKeyNameLimit = 64;
export const cloudApiKeyProfileLimit = 25;

export type Environment = 'local' | 'cloud';

export function cloudChannel(channel: string) {
  return `${channel}:cloud`;
}

export function cloudTurnChannel(workspaceId: string) {
  return `${channels.turn}:cloud:${workspaceId}`;
}

export type CloudAccountChange =
  | { connectionType: ConnectionType; apiKey?: string }
  | { preferredEnvironment: Environment }
  | { apiKey: string | null; selectCloud?: true }
  | { selectWorkspaceId: string }
  | { multipleApiKeys: false; apiKey?: string }
  | {
      multipleApiKeys: true;
      apiKeys: Array<{ workspaceId?: string; name: string; apiKey?: string }>;
      selectCloud?: true;
    };

export interface ChatApi {
  deviceDirectories?: DeviceDirectories;
  getCloudAccount: () => Promise<CloudAccountStatus>;
  updateCloudAccount: (change: CloudAccountChange) => Promise<CloudAccountStatus>;
  listAgents: () => Promise<Agent[]>;
  getAgentAvatar?: (agentId: string) => Promise<string | undefined>;
  setAgentFavorite: (agentId: string, favorite: boolean) => Promise<void>;
  createAgent: (input: NewAgent) => Promise<{ agent: Agent; photoError?: string }>;
  listConversations: (agentId: string) => Promise<Conversation[]>;
  changeConversation: (agentId: string, id: string, action: ConversationAction) => Promise<void>;
  renameConversation: (agentId: string, id: string, title: string) => Promise<void>;
  createConversation: (
    agentId: string,
    projectId?: string,
    sendingDraftIds?: string[],
    model?: string,
  ) => Promise<Conversation>;
  listProjects: (agentId: string) => Promise<Project[]>;
  chooseProjectDirectory: () => Promise<string | undefined>;
  createProject: (agentId: string, input: NewProject) => Promise<Project>;
  renameProject: (agentId: string, projectId: string, name: string) => Promise<Project>;
  deleteProject: (agentId: string, projectId: string) => Promise<void>;
  setConversationProject: (
    agentId: string,
    conversationId: string,
    projectId: string | null,
  ) => Promise<Project[]>;
  listSchedules: (agentId: string) => Promise<AgentSchedule[]>;
  listMemory: (agentId: string) => Promise<MemoryIndex>;
  listMemoryHistory: (agentId: string) => Promise<MemoryCommit[]>;
  saveSchedule: (
    agentId: string,
    input: ScheduleInput,
    scheduleId?: string,
  ) => Promise<AgentSchedule>;
  deleteSchedule: (agentId: string, scheduleId: string) => Promise<void>;
  changeSchedule: (
    agentId: string,
    scheduleId: string,
    action: ScheduleAction,
    scheduledFor?: string,
  ) => Promise<void>;
  listMessages: (conversationId: string) => Promise<Message[]>;
  saveConversationDebugDump?: (conversationId: string) => Promise<void>;
  listModels: () => Promise<ChatModel[]>;
  getSubscriptionUsage: (providerName: string) => Promise<SubscriptionWindow[]>;
  listModelCatalog: () => Promise<ModelCatalog>;
  listProviders: () => Promise<ProviderOption[]>;
  listConnectedProviders: () => Promise<ConnectedProvider[]>;
  connectProvider: (input: ProviderConnection) => Promise<void>;
  disconnectProvider: (providerId: string, providerName: string) => Promise<void>;
  cancelProviderSignIn: () => Promise<void>;
  send: (conversationId: string, input: ChatInput) => Promise<TurnResult>;
  queue: (
    conversationId: string,
    input: ChatInput,
    itemId?: string,
  ) => Promise<QueuedMessage | null>;
  unqueue: (conversationId: string, itemId: string) => Promise<boolean>;
  stop: (conversationId: string) => Promise<void>;
  onTurnUpdate: (listener: (update: TurnUpdate) => void) => () => void;
}

export const channels = {
  cloudAccount: 'violet:cloud-account',
  workingDirectory: 'violet:working-directory',
  chooseWorkingDirectory: 'violet:choose-working-directory',
  updateCloudAccount: 'violet:update-cloud-account',
  agents: 'violet:agents',
  agentAvatar: 'violet:agent-avatar',
  agentFavorite: 'violet:agent-favorite',
  newAgent: 'violet:new-agent',
  conversations: 'violet:conversations',
  changeConversation: 'violet:change-conversation',
  renameConversation: 'violet:rename-conversation',
  newConversation: 'violet:new-conversation',
  projects: 'violet:projects',
  chooseProjectDirectory: 'violet:choose-project-directory',
  createProject: 'violet:create-project',
  renameProject: 'violet:rename-project',
  deleteProject: 'violet:delete-project',
  setConversationProject: 'violet:set-conversation-project',
  schedules: 'violet:schedules',
  memory: 'violet:memory',
  memoryHistory: 'violet:memory-history',
  saveSchedule: 'violet:save-schedule',
  deleteSchedule: 'violet:delete-schedule',
  changeSchedule: 'violet:change-schedule',
  messages: 'violet:messages',
  saveConversationDebugDump: 'violet:save-conversation-debug-dump',
  models: 'violet:models',
  subscriptionUsage: 'violet:subscription-usage',
  modelCatalog: 'violet:model-catalog',
  providers: 'violet:providers',
  connectedProviders: 'violet:connected-providers',
  connectProvider: 'violet:connect-provider',
  disconnectProvider: 'violet:disconnect-provider',
  cancelProviderSignIn: 'violet:cancel-provider-sign-in',
  send: 'violet:send',
  queue: 'violet:queue',
  unqueue: 'violet:unqueue',
  stop: 'violet:stop',
  turn: 'violet:turn',
} as const;
