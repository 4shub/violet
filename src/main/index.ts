import {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  nativeTheme,
  shell,
  type IpcMainInvokeEvent,
  type MenuItemConstructorOptions,
} from 'electron';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { appUpdateChannel, type AppUpdate } from '../shared/app-update';
import {
  contextMenuChannel,
  type ContextMenuItemRequest,
  type ContextMenuRequest,
} from '../shared/context-menu';
import { externalWebUrl } from '../shared/external-url';
import { checkForAppUpdate } from './app-update';
import { registerChatIpc } from './chat-ipc';
import { LocalRuntime } from './local-runtime';

declare const MAIN_WINDOW_VITE_DEV_SERVER_URL: string | undefined;
declare const MAIN_WINDOW_VITE_NAME: string;

const rendererPath = join(__dirname, '../renderer', MAIN_WINDOW_VITE_NAME, 'index.html');
const rendererUrl = MAIN_WINDOW_VITE_DEV_SERVER_URL
  ? new URL(MAIN_WINDOW_VITE_DEV_SERVER_URL).href
  : pathToFileURL(rendererPath).href;
const cliPath = app.isPackaged
  ? join(
      process.resourcesPath,
      'app.asar.unpacked',
      'node_modules',
      '@letta-ai',
      'letta-code',
      'letta.js',
    )
  : require.resolve('@letta-ai/letta-code');
const linuxSharpPreloadPath = app.isPackaged
  ? join(process.resourcesPath, 'linux-sharp-preload.cjs')
  : join(app.getAppPath(), 'src', 'main', 'linux-sharp-preload.cjs');
const runtime = new LocalRuntime(cliPath, undefined, linuxSharpPreloadPath);

function openWindow() {
  const isMac = process.platform === 'darwin';
  const overlay = () => ({
    height: 44,
    color: '#00000000',
    symbolColor: nativeTheme.shouldUseDarkColors ? '#f0f0f2' : '#262626',
  });
  const window = new BrowserWindow({
    width: 1100,
    height: 760,
    minWidth: 540,
    minHeight: 440,
    ...(app.isPackaged && !isMac ? { icon: join(process.resourcesPath, 'violet.png') } : {}),
    show: false,
    titleBarStyle: 'hidden',
    ...(isMac ? { trafficLightPosition: { x: 14, y: 15 } } : { titleBarOverlay: overlay() }),
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  if (!isMac) {
    const updateOverlay = () => window.setTitleBarOverlay(overlay());
    nativeTheme.on('updated', updateOverlay);
    window.once('closed', () => nativeTheme.off('updated', updateOverlay));
  }

  window.once('ready-to-show', () => window.show());

  window.webContents.setWindowOpenHandler(({ url }) => {
    const destination = externalWebUrl(url);
    if (destination) {
      void shell.openExternal(destination).catch((error: unknown) => {
        console.error('Could not open the link in the browser', error);
      });
    }
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => {
    callback(false);
  });

  const load = MAIN_WINDOW_VITE_DEV_SERVER_URL
    ? window.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL)
    : window.loadFile(rendererPath);

  void load.catch((error: unknown) => {
    console.error('Could not open Violet', error);
    app.exit(1);
  });
}

void app.whenReady().then(() => {
  function isTrusted(event: IpcMainInvokeEvent) {
    const frame = event.senderFrame;
    return Boolean(frame && frame === event.sender.mainFrame && frame.url === rendererUrl);
  }
  registerChatIpc(runtime, isTrusted);
  let updateCheck: Promise<AppUpdate> | undefined;
  ipcMain.handle(appUpdateChannel, (event) => {
    if (!isTrusted(event)) throw new Error('Unknown update client.');
    updateCheck ??= checkForAppUpdate(app.getVersion()).finally(() => {
      updateCheck = undefined;
    });
    return updateCheck;
  });
  function isValidMenuItems(items: unknown, depth = 0): items is ContextMenuItemRequest[] {
    if (depth > 4 || !Array.isArray(items) || !items.length) return false;
    return items.every(
      (item): item is ContextMenuItemRequest =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as ContextMenuItemRequest).label === 'string' &&
        ((item as ContextMenuItemRequest).submenu === undefined ||
          isValidMenuItems((item as ContextMenuItemRequest).submenu, depth + 1)),
    );
  }

  function buildContextMenuTemplate(
    items: ContextMenuItemRequest[],
    resolve: (path: number[] | undefined) => void,
    prefix: number[] = [],
  ): MenuItemConstructorOptions[] {
    return items.map(({ label, disabled, checked, submenu }, index) => {
      const path = [...prefix, index];
      if (submenu) {
        return {
          label,
          enabled: disabled !== true,
          submenu: buildContextMenuTemplate(submenu, resolve, path),
        };
      }
      return {
        label,
        enabled: disabled !== true,
        ...(checked !== undefined ? { type: 'checkbox' as const, checked } : {}),
        click: () => resolve(path),
      };
    });
  }

  ipcMain.handle(contextMenuChannel, (event, request: ContextMenuRequest) => {
    if (!isTrusted(event)) throw new Error('Unknown context menu client.');
    const window = BrowserWindow.fromWebContents(event.sender);
    if (!window) return;
    if (
      !Number.isFinite(request?.x) ||
      !Number.isFinite(request.y) ||
      !isValidMenuItems(request.items)
    ) {
      throw new Error('Invalid context menu.');
    }

    const zoom = event.sender.getZoomFactor();
    return new Promise<number[] | undefined>((resolve) => {
      const menu = Menu.buildFromTemplate(buildContextMenuTemplate(request.items, resolve));
      menu.popup({
        window,
        x: Math.round(request.x * zoom),
        y: Math.round(request.y * zoom),
        // AppKit can close the menu before dispatching the selected item's action.
        callback: () => setImmediate(() => resolve(undefined)),
      });
    });
  });
  openWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) openWindow();
  });
});

app.on('will-quit', () => runtime.close());

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
