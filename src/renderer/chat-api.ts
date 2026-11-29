import type { ChatApi, ChatInput, NewAgent, ProviderConnection } from '../shared/chat';
import type { ScheduleAction, ScheduleInput } from '../shared/schedules';

declare global {
  interface Window {
    violet: ChatApi;
    violetPlatform?: string;
  }
}

export const chat = {
  listAgents: () => window.violet.listAgents(),
  createAgent: (input: NewAgent) => window.violet.createAgent(input),
  listConversations: (agentId: string) => window.violet.listConversations(agentId),
  listSchedules: (agentId: string) => window.violet.listSchedules(agentId),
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
  createConversation: (agentId: string) => window.violet.createConversation(agentId),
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
  stop: (conversationId: string) => window.violet.stop(conversationId),
  onTurnUpdate: (listener: Parameters<ChatApi['onTurnUpdate']>[0]) =>
    window.violet.onTurnUpdate(listener),
} satisfies ChatApi;
