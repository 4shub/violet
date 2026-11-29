import { app, BrowserWindow, nativeTheme, shell } from 'electron';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { externalWebUrl } from '../shared/external-url';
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
const runtime = new LocalRuntime(cliPath);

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
  registerChatIpc(runtime, (event) => {
    const frame = event.senderFrame;
    return Boolean(frame && frame === event.sender.mainFrame && frame.url === rendererUrl);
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
