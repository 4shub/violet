import {
  channels,
  type ChatApi,
  type ChatInput,
  type NewAgent,
  type ProviderConnection,
} from '../shared/chat';
import { createChatApi } from '../shared/chat-api';
import type { ContextMenuRequest } from '../shared/context-menu';
import type { ScheduleAction, ScheduleInput } from '../shared/schedules';

declare global {
  interface Window {
    violet: ChatApi & Required<Pick<ChatApi, 'deviceDirectories' | 'saveConversationDebugDump'>>;
    violetCloud: {
      invoke<Result>(workspaceId: string, channel: string, ...args: unknown[]): Promise<Result>;
      onTurnUpdate(
        workspaceId: string,
        listener: Parameters<ChatApi['onTurnUpdate']>[0],
      ): () => void;
    };
    violetPlatform?: string;
    violetContextMenu?: (request: ContextMenuRequest) => Promise<number[] | undefined>;
  }
}

export const chat = {
  getCloudAccount: () => window.violet.getCloudAccount(),
  updateCloudAccount: (change: Parameters<ChatApi['updateCloudAccount']>[0]) =>
    window.violet.updateCloudAccount(change),
  deviceDirectories: {
    get: (conversationId: string) => window.violet.deviceDirectories.get(conversationId),
    choose: (conversationId: string) => window.violet.deviceDirectories.choose(conversationId),
  },
  listAgents: () => window.violet.listAgents(),
  setAgentFavorite: (agentId: string, favorite: boolean) =>
    window.violet.setAgentFavorite(agentId, favorite),
  createAgent: (input: NewAgent) => window.violet.createAgent(input),
  listConversations: (agentId: string) => window.violet.listConversations(agentId),
  changeConversation: (...args: Parameters<ChatApi['changeConversation']>) =>
    window.violet.changeConversation(...args),
  renameConversation: (...args: Parameters<ChatApi['renameConversation']>) =>
    window.violet.renameConversation(...args),
  listSchedules: (agentId: string) => window.violet.listSchedules(agentId),
  listMemory: (agentId: string) => window.violet.listMemory(agentId),
  listMemoryHistory: (agentId: string) => window.violet.listMemoryHistory(agentId),
  saveSchedule: (agentId: string, input: ScheduleInput, scheduleId?: string) =>
    window.violet.saveSchedule(agentId, input, scheduleId),
  deleteSchedule: (agentId: string, scheduleId: string) =>
    window.violet.deleteSchedule(agentId, scheduleId),
  changeSchedule: (
    agentId: string,
    scheduleId: string,
    action: ScheduleAction,
    scheduledFor?: string,
  ) => window.violet.changeSchedule(agentId, scheduleId, action, scheduledFor),
  listMessages: (conversationId: string) => window.violet.listMessages(conversationId),
  saveConversationDebugDump: (conversationId: string) =>
    window.violet.saveConversationDebugDump(conversationId),
  createConversation: (agentId, projectId, sendingDraftIds) =>
    window.violet.createConversation(agentId, projectId, sendingDraftIds),
  listProjects: (agentId: string) => window.violet.listProjects(agentId),
  chooseProjectDirectory: () => window.violet.chooseProjectDirectory(),
  createProject: (...args: Parameters<ChatApi['createProject']>) =>
    window.violet.createProject(...args),
  renameProject: (...args: Parameters<ChatApi['renameProject']>) =>
    window.violet.renameProject(...args),
  deleteProject: (...args: Parameters<ChatApi['deleteProject']>) =>
    window.violet.deleteProject(...args),
  setConversationProject: (...args: Parameters<ChatApi['setConversationProject']>) =>
    window.violet.setConversationProject(...args),
  listModels: () => window.violet.listModels(),
  getSubscriptionUsage: (providerName: string) => window.violet.getSubscriptionUsage(providerName),
  listModelCatalog: () => window.violet.listModelCatalog(),
  listProviders: () => window.violet.listProviders(),
  listConnectedProviders: () => window.violet.listConnectedProviders(),
  connectProvider: (input: ProviderConnection) => window.violet.connectProvider(input),
  disconnectProvider: (providerId: string, providerName: string) =>
    window.violet.disconnectProvider(providerId, providerName),
  cancelProviderSignIn: () => window.violet.cancelProviderSignIn(),
  send: (conversationId: string, input: ChatInput) => window.violet.send(conversationId, input),
  queue: (conversationId: string, input: ChatInput, itemId?: string) =>
    window.violet.queue(conversationId, input, itemId),
  unqueue: (conversationId: string, itemId: string) =>
    window.violet.unqueue(conversationId, itemId),
  stop: (conversationId: string) => window.violet.stop(conversationId),
  onTurnUpdate: (listener: Parameters<ChatApi['onTurnUpdate']>[0]) =>
    window.violet.onTurnUpdate(listener),
} satisfies ChatApi;

export function createCloudChat(workspaceId: string): ChatApi {
  const avatars = new Map<string, { expires: number; request: Promise<string | undefined> }>();

  return {
    ...createChatApi(
      (channel, ...args) => window.violetCloud.invoke(workspaceId, channel, ...args),
      (listener) => window.violetCloud.onTurnUpdate(workspaceId, listener),
    ),
    getAgentAvatar(agentId) {
      const now = Date.now();
      const cached = avatars.get(agentId);
      if (cached && cached.expires > now) return cached.request;
      const request = window.violetCloud
        .invoke<string | undefined>(workspaceId, channels.agentAvatar, agentId)
        .catch(() => {
          avatars.delete(agentId);
          return undefined;
        });
      avatars.set(agentId, { expires: now + 5 * 60_000, request });
      return request;
    },
    getCloudAccount: chat.getCloudAccount,
    updateCloudAccount: chat.updateCloudAccount,
    chooseProjectDirectory: chat.chooseProjectDirectory,
    getSubscriptionUsage: () => Promise.resolve([]),
  };
}
