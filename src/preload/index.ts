import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { appUpdateChannel } from '../shared/app-update';
import {
  channels,
  cloudChannel,
  cloudTurnChannel,
  type ChatApi,
  type TurnUpdate,
} from '../shared/chat';
import { createChatApi } from '../shared/chat-api';
import { contextMenuChannel, type ContextMenuRequest } from '../shared/context-menu';

function subscribe(channel: string, listener: (update: TurnUpdate) => void) {
  const relay = (_event: IpcRendererEvent, update: TurnUpdate) => listener(update);
  ipcRenderer.on(channel, relay);
  return () => ipcRenderer.removeListener(channel, relay);
}

const chat = createChatApi(
  (channel, ...args) => ipcRenderer.invoke(channel, ...args),
  (listener) => subscribe(channels.turn, listener),
);

contextBridge.exposeInMainWorld('violet', chat);
contextBridge.exposeInMainWorld('violetCloud', {
  invoke: (workspaceId: string, channel: string, ...args: unknown[]) =>
    ipcRenderer.invoke(cloudChannel(channel), workspaceId, ...args),
  onTurnUpdate: (workspaceId: string, listener: Parameters<ChatApi['onTurnUpdate']>[0]) =>
    subscribe(cloudTurnChannel(workspaceId), listener),
});
contextBridge.exposeInMainWorld('violetPlatform', process.platform);
contextBridge.exposeInMainWorld('violetCheckForUpdate', () => ipcRenderer.invoke(appUpdateChannel));
contextBridge.exposeInMainWorld('violetContextMenu', (request: ContextMenuRequest) =>
  ipcRenderer.invoke(contextMenuChannel, request),
);
