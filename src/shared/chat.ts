import type { AgentSchedule, ScheduleAction, ScheduleInput } from './schedules';

export interface Agent {
  id: string;
  name: string;
  model?: string;
  avatar?: string;
}

export interface NewAgent {
  name: string;
  avatar?: string;
}

export interface Conversation {
  id: string;
  title: string;
  lastMessageAt: string | null;
  draft?: boolean;
  model?: string;
}

export interface SubscriptionWindow {
  remainingPercent: number;
  durationMinutes: number | null;
}

export interface ChatModel {
  handle: string;
  label: string;
}

export interface ModelCatalog {
  models: ChatModel[];
  connectedHandles: string[] | null;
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

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  text: string;
}

export interface TurnUpdate {
  conversationId: string;
  messages: Message[];
}

export interface TurnResult {
  messages: Message[];
  conversation?: Conversation;
  error?: string;
}

export interface ChatApi {
  listAgents: () => Promise<Agent[]>;
  createAgent: (input: NewAgent) => Promise<{ agent: Agent; photoError?: string }>;
  listConversations: (agentId: string) => Promise<Conversation[]>;
  createConversation: (agentId: string) => Promise<Conversation>;
  listSchedules: (agentId: string) => Promise<AgentSchedule[]>;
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
  listModels: () => Promise<ChatModel[]>;
  getSubscriptionUsage: (providerName: string) => Promise<SubscriptionWindow[]>;
  listModelCatalog: () => Promise<ModelCatalog>;
  listProviders: () => Promise<ProviderOption[]>;
  listConnectedProviders: () => Promise<ConnectedProvider[]>;
  connectProvider: (input: ProviderConnection) => Promise<void>;
  disconnectProvider: (providerId: string, providerName: string) => Promise<void>;
  cancelProviderSignIn: () => Promise<void>;
  send: (conversationId: string, input: ChatInput) => Promise<TurnResult>;
  stop: (conversationId: string) => Promise<void>;
  onTurnUpdate: (listener: (update: TurnUpdate) => void) => () => void;
}

export const channels = {
  agents: 'violet:agents',
  newAgent: 'violet:new-agent',
  conversations: 'violet:conversations',
  newConversation: 'violet:new-conversation',
  schedules: 'violet:schedules',
  saveSchedule: 'violet:save-schedule',
  deleteSchedule: 'violet:delete-schedule',
  changeSchedule: 'violet:change-schedule',
  messages: 'violet:messages',
  models: 'violet:models',
  subscriptionUsage: 'violet:subscription-usage',
  modelCatalog: 'violet:model-catalog',
  providers: 'violet:providers',
  connectedProviders: 'violet:connected-providers',
  connectProvider: 'violet:connect-provider',
  disconnectProvider: 'violet:disconnect-provider',
  cancelProviderSignIn: 'violet:cancel-provider-sign-in',
  send: 'violet:send',
  stop: 'violet:stop',
  turn: 'violet:turn',
} as const;
