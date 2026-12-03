import { channels, type ChatApi } from './chat';

export function createChatApi(
  invoke: <Result>(channel: string, ...args: unknown[]) => Promise<Result>,
  onTurnUpdate: ChatApi['onTurnUpdate'],
): ChatApi {
  return {
    getCloudAccount: () => invoke(channels.cloudAccount),
    updateCloudAccount: (change) => invoke(channels.updateCloudAccount, change),
    deviceDirectories: {
      get: (conversationId) => invoke(channels.workingDirectory, conversationId),
      choose: (conversationId) => invoke(channels.chooseWorkingDirectory, conversationId),
    },
    listAgents: () => invoke(channels.agents),
    setAgentFavorite: (agentId, favorite) => invoke(channels.agentFavorite, agentId, favorite),
    createAgent: (input) => invoke(channels.newAgent, input),
    listConversations: (agentId) => invoke(channels.conversations, agentId),
    changeConversation: (agentId, id, action) =>
      invoke(channels.changeConversation, agentId, id, action),
    renameConversation: (agentId, id, title) =>
      invoke(channels.renameConversation, agentId, id, title),
    createConversation: (agentId, projectId, sendingDraftIds, model) =>
      invoke(channels.newConversation, agentId, projectId, sendingDraftIds, model),
    listProjects: (agentId) => invoke(channels.projects, agentId),
    chooseProjectDirectory: () => invoke(channels.chooseProjectDirectory),
    createProject: (agentId, input) => invoke(channels.createProject, agentId, input),
    renameProject: (agentId, projectId, name) =>
      invoke(channels.renameProject, agentId, projectId, name),
    deleteProject: (agentId, projectId) => invoke(channels.deleteProject, agentId, projectId),
    setConversationProject: (agentId, conversationId, projectId) =>
      invoke(channels.setConversationProject, agentId, conversationId, projectId),
    listSchedules: (agentId) => invoke(channels.schedules, agentId),
    listMemory: (agentId) => invoke(channels.memory, agentId),
    listMemoryHistory: (agentId) => invoke(channels.memoryHistory, agentId),
    saveSchedule: (agentId, input, scheduleId) =>
      invoke(channels.saveSchedule, agentId, input, scheduleId),
    deleteSchedule: (agentId, scheduleId) => invoke(channels.deleteSchedule, agentId, scheduleId),
    changeSchedule: (agentId, scheduleId, action, scheduledFor) =>
      invoke(channels.changeSchedule, agentId, scheduleId, action, scheduledFor),
    listMessages: (conversationId) => invoke(channels.messages, conversationId),
    saveConversationDebugDump: (conversationId) =>
      invoke(channels.saveConversationDebugDump, conversationId),
    listModels: () => invoke(channels.models),
    getSubscriptionUsage: (providerName) => invoke(channels.subscriptionUsage, providerName),
    listModelCatalog: () => invoke(channels.modelCatalog),
    listProviders: () => invoke(channels.providers),
    listConnectedProviders: () => invoke(channels.connectedProviders),
    connectProvider: (input) => invoke(channels.connectProvider, input),
    disconnectProvider: (providerId, providerName) =>
      invoke(channels.disconnectProvider, providerId, providerName),
    cancelProviderSignIn: () => invoke(channels.cancelProviderSignIn),
    send: (conversationId, input) => invoke(channels.send, conversationId, input),
    queue: (conversationId, input, itemId) => invoke(channels.queue, conversationId, input, itemId),
    unqueue: (conversationId, itemId) => invoke(channels.unqueue, conversationId, itemId),
    stop: (conversationId) => invoke(channels.stop, conversationId),
    onTurnUpdate,
  };
}
