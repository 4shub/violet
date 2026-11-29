import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { channels, type ChatApi, type TurnUpdate } from '../shared/chat';

const chat: ChatApi = {
  listAgents: () => ipcRenderer.invoke(channels.agents),
  createAgent: (input) => ipcRenderer.invoke(channels.newAgent, input),
  listConversations: (agentId) => ipcRenderer.invoke(channels.conversations, agentId),
  createConversation: (agentId) => ipcRenderer.invoke(channels.newConversation, agentId),
  listSchedules: (agentId) => ipcRenderer.invoke(channels.schedules, agentId),
  saveSchedule: (agentId, input, scheduleId) =>
    ipcRenderer.invoke(channels.saveSchedule, agentId, input, scheduleId),
  deleteSchedule: (agentId, scheduleId) =>
    ipcRenderer.invoke(channels.deleteSchedule, agentId, scheduleId),
  changeSchedule: (agentId, scheduleId, action, scheduledFor) =>
    ipcRenderer.invoke(channels.changeSchedule, agentId, scheduleId, action, scheduledFor),
  listMessages: (conversationId) => ipcRenderer.invoke(channels.messages, conversationId),
  listModels: () => ipcRenderer.invoke(channels.models),
  getSubscriptionUsage: (providerName) =>
    ipcRenderer.invoke(channels.subscriptionUsage, providerName),
  listModelCatalog: () => ipcRenderer.invoke(channels.modelCatalog),
  listProviders: () => ipcRenderer.invoke(channels.providers),
  listConnectedProviders: () => ipcRenderer.invoke(channels.connectedProviders),
  connectProvider: (input) => ipcRenderer.invoke(channels.connectProvider, input),
  disconnectProvider: (providerId, providerName) =>
    ipcRenderer.invoke(channels.disconnectProvider, providerId, providerName),
  cancelProviderSignIn: () => ipcRenderer.invoke(channels.cancelProviderSignIn),
  send: (conversationId, input) => ipcRenderer.invoke(channels.send, conversationId, input),
  stop: (conversationId) => ipcRenderer.invoke(channels.stop, conversationId),
  onTurnUpdate(listener) {
    const relay = (_event: IpcRendererEvent, update: TurnUpdate) => listener(update);
    ipcRenderer.on(channels.turn, relay);
    return () => ipcRenderer.removeListener(channels.turn, relay);
  },
};

contextBridge.exposeInMainWorld('violet', chat);
contextBridge.exposeInMainWorld('violetPlatform', process.platform);
