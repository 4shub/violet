import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { LettaCodeSession } from '@letta-ai/letta-agent-sdk';
import {
  _electron as electron,
  expect,
  test as base,
  type ElectronApplication,
} from '@playwright/test';
import type { BrowserWindow, Menu, OpenDialogOptions } from 'electron';
import { channels } from '../../src/shared/chat';

const model = 'violet-fixture:latest';
const providerModel = 'violet-provider-fixture';

const test = base.extend<{ profile: string }>({
  // eslint-disable-next-line no-empty-pattern -- Playwright requires destructured fixture dependencies.
  profile: async ({}, use) => {
    const profile = await mkdtemp(join(tmpdir(), 'violet-e2e-'));
    try {
      await writeFile(
        join(profile, 'cloud-account.json'),
        JSON.stringify({ connectionType: 'Local' }),
      );
      await use(profile);
    } finally {
      await rm(profile, { recursive: true, force: true, maxRetries: 6, retryDelay: 250 });
    }
  },
});

function profileEnv(profile: string) {
  return {
    ...process.env,
    LETTA_CONFIG_DIR: join(profile, 'letta'),
    LETTA_LOCAL_BACKEND_DIR: join(profile, 'agents'),
    LETTA_CODE_TELEM: '0',
    DO_NOT_TRACK: '1',
  };
}

function launch(profile: string, env = profileEnv(profile)) {
  const buildDirectory = resolve(
    process.env.VIOLET_TEST_OUT_DIR ?? 'out',
    `Violet-${process.platform}-${process.arch}`,
  );
  const binaryPath = {
    darwin: 'Violet.app/Contents/MacOS/Violet',
    win32: 'Violet.exe',
    linux: 'Violet',
  }[process.platform as 'darwin' | 'win32' | 'linux'];

  return electron.launch({
    executablePath: join(buildDirectory, binaryPath),
    cwd: buildDirectory,
    args: [`--user-data-dir=${profile}`],
    chromiumSandbox: true,
    env,
  });
}

async function captureContextMenu(desktop: ElectronApplication) {
  // Playwright drives the renderer and cannot click items in an Electron popup.
  const popup = await desktop.evaluateHandle(({ Menu }) => {
    let open: { menu: Menu; close?: () => void } | undefined;
    Menu.prototype.popup = function (this: Menu, options) {
      open = { menu: this, close: options?.callback };
    };
    return {
      labels: () => open?.menu.items.map(({ label }) => label) ?? [],
      close(path?: string[]) {
        if (!open) throw new Error('No context menu is open.');
        open.close?.();
        if (path?.length) {
          let currentMenu: Menu | undefined = open.menu;
          let item: Electron.MenuItem | undefined;
          for (const label of path) {
            item = currentMenu?.items.find((candidate) => candidate.label === label);
            if (!item?.enabled) throw new Error(`Menu item "${label}" is unavailable.`);
            currentMenu = item.submenu ?? undefined;
          }
          if (!item) throw new Error(`Menu item "${path.join(' > ')}" is unavailable.`);
          (item.click as () => void)();
        }
        open = undefined;
      },
    };
  });
  const labels = () => popup.evaluate((menu) => menu.labels());
  return {
    labels,
    async choose(...path: string[]) {
      await expect.poll(labels).toContain(path[0]);
      await popup.evaluate((menu, items) => menu.close(items), path);
    },
    dismiss: () => popup.evaluate((menu) => menu.close()),
  };
}

test('completes first-launch onboarding and remembers the Local choice', async ({ profile }) => {
  await rm(join(profile, 'cloud-account.json'));
  const desktop = await launch(profile);
  try {
    const window = await desktop.firstWindow();
    const welcome = window.getByRole('dialog', { name: 'Welcome to Violet' });
    await expect(welcome.getByText('Violet is an open-source client for Letta.')).toBeVisible();
    await expect
      .poll(() => welcome.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth))
      .toBeGreaterThan(0);
    await expect(welcome).toHaveCSS('width', '300px');
    await expect(welcome).toHaveCSS('height', '350px');
    const bounds = await welcome.boundingBox();
    const viewport = await window.evaluate(() => ({ width: innerWidth, height: innerHeight }));
    expect(bounds!.x + bounds!.width / 2).toBeCloseTo(viewport.width / 2, 0);
    expect(bounds!.y + bounds!.height / 2).toBeCloseTo(viewport.height / 2, 0);
    const continueButton = welcome.getByRole('button', { name: 'Continue' });
    const footer = await continueButton.boundingBox();
    const form = await welcome.locator('form').boundingBox();
    expect(footer!.width).toBeCloseTo(form!.width);
    expect(footer!.y + footer!.height).toBeCloseTo(form!.y + form!.height);
    await continueButton.click();
    const setup = window.getByRole('dialog', { name: 'How do you use Letta?' });
    await setup.getByRole('button', { name: 'Back to welcome' }).click();
    await expect(continueButton).toBeFocused();
    await continueButton.click();
    const selector = setup.getByRole('radiogroup');
    const selectorBounds = await selector.boundingBox();
    expect(selectorBounds!.width).toBeCloseTo(form!.width);
    const key = setup.getByLabel('Letta API Key', { exact: true });
    await expect(key).toBeHidden();
    for (const mode of ['Cloud', 'Both']) {
      await setup.getByRole('radio', { name: mode, exact: true }).click();
      await expect(key).toBeVisible();
      await expect(key).toHaveAttribute('required', '');
      await setup.getByRole('button', { name: 'Continue' }).click();
      await expect(key).toBeFocused();
      await expect(key).toHaveCSS('outline-style', 'solid');
      await expect(key).toHaveCSS('outline-offset', '-2px');
      await expect(setup.getByRole('button', { name: 'Continue' })).toBeInViewport();
      expect(await selector.boundingBox()).toEqual(selectorBounds);
      expect(await setup.getByRole('button', { name: 'Continue' }).boundingBox()).toEqual(footer);
    }
    await setup.getByRole('radio', { name: 'Local', exact: true }).click();
    await setup.getByRole('button', { name: 'Continue' }).click();
    await expect(setup).toBeHidden();
    await expect(window.getByText('No local agents yet')).toBeVisible({ timeout: 20_000 });
    await window.reload();
    await expect(window.getByText('No local agents yet')).toBeVisible({ timeout: 20_000 });
    await expect(welcome).toHaveCount(0);
  } finally {
    await desktop.close();
  }
});

test('validates a key before completing Cloud onboarding', async ({ profile }) => {
  const settingsFile = join(profile, 'cloud-account.json');
  await rm(settingsFile);
  const desktop = await launch(profile);
  try {
    await desktop.evaluate(({ safeStorage }) => {
      safeStorage.isAsyncEncryptionAvailable = () => Promise.resolve(true);
      safeStorage.encryptStringAsync = () => Promise.resolve(Buffer.from('encrypted-fixture'));
      safeStorage.decryptStringAsync = () =>
        Promise.resolve({ result: 'violet-onboarding-key', shouldReEncrypt: false });
      const fetchOther = globalThis.fetch;
      globalThis.fetch = async (input, init) => {
        const request = new Request(input, init);
        if (new URL(request.url).origin !== 'https://api.letta.com') return fetchOther(input, init);
        if (request.headers.get('authorization') !== 'Bearer violet-onboarding-key') {
          return Response.json({ detail: 'Invalid API key' }, { status: 401 });
        }
        return Response.json([]);
      };
    });
    const window = await desktop.firstWindow();
    await window
      .getByRole('dialog', { name: 'Welcome to Violet' })
      .getByRole('button', { name: 'Continue' })
      .click();
    const setup = window.getByRole('dialog', { name: 'How do you use Letta?' });
    await setup.getByRole('radio', { name: 'Both', exact: true }).click();
    const key = setup.getByLabel('Letta API Key', { exact: true });
    await key.fill('violet-invalid-key');
    await setup.getByRole('button', { name: 'Continue' }).click();
    await expect(setup.getByRole('alert')).toContainText('rejected this API key');
    await expect(readFile(settingsFile, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
    await key.fill('violet-onboarding-key');
    await setup.getByRole('button', { name: 'Continue' }).click();
    await expect(setup).toBeHidden();
    await expect(window.getByText('No cloud agents yet')).toBeVisible();
    const stored = await readFile(settingsFile, 'utf8');
    expect(JSON.parse(stored)).toMatchObject({
      connectionType: 'Both',
      preferredEnvironment: 'cloud',
    });
    expect(stored).not.toContain('violet-onboarding-key');
  } finally {
    await desktop.close();
  }
});

test('manages named Cloud keys and switches the active credential from the toolbar', async ({
  profile,
}) => {
  const settingsFile = join(profile, 'cloud-account.json');
  await writeFile(
    settingsFile,
    JSON.stringify({
      connectionType: 'Both',
      encryptedApiKey: Buffer.from('work-ciphertext').toString('base64'),
    }),
  );

  const desktop = await launch(profile);
  try {
    await desktop.evaluate(({ safeStorage }) => {
      safeStorage.isAsyncEncryptionAvailable = () => Promise.resolve(true);
      safeStorage.encryptStringAsync = () => Promise.resolve(Buffer.from('personal-ciphertext'));
      safeStorage.decryptStringAsync = (encrypted) =>
        Promise.resolve({
          result: encrypted.toString() === 'work-ciphertext' ? 'work-fixture' : 'personal-fixture',
          shouldReEncrypt: false,
        });
      const fetchOther = globalThis.fetch;
      globalThis.fetch = async (input, init) => {
        const request = new Request(input, init);
        const url = new URL(request.url);
        if (url.origin !== 'https://api.letta.com') return fetchOther(input, init);
        const token = request.headers.get('authorization');
        if (token !== 'Bearer work-fixture' && token !== 'Bearer personal-fixture') {
          return Response.json({ detail: 'Invalid API key' }, { status: 401 });
        }
        if (url.pathname.replace(/\/$/, '') === '/v1/agents') {
          const name = token === 'Bearer work-fixture' ? 'Work Agent' : 'Personal Agent';
          return Response.json([{ id: 'agent-shared-fixture', name }]);
        }
        return Response.json([]);
      };
    });
    const window = await desktop.firstWindow();
    const toolbar = window.getByRole('banner', { name: 'Window toolbar' });
    const picker = window.getByRole('group', { name: 'Agent environment' });
    const pill = (name: string) => toolbar.getByRole('button', { name, exact: true });
    const openSettings = async (name: string) => {
      await pill(name).click();
      await picker.getByRole('button', { name: 'Configure Letta Settings' }).click();
    };
    const keyDialog = window.getByRole('dialog', { name: /Update API Keys?/ });
    const options = keyDialog.getByRole('button', { name: 'API key options' });
    const save = keyDialog.getByRole('button', { name: 'Save', exact: true });

    await openSettings('Local');
    await window.getByRole('button', { name: 'Update API Key', exact: true }).click();
    await options.click();
    await keyDialog.getByRole('button', { name: 'Enable multiple API key mode' }).click();
    const firstName = keyDialog.getByLabel('API key 1 name');
    await expect(firstName).toHaveValue('Cloud');
    await expect(keyDialog.getByLabel('API key 1 value')).toHaveValue('');
    await firstName.fill('Work');
    await keyDialog.getByRole('button', { name: 'Add API key' }).click();
    const secondName = keyDialog.getByLabel('API key 2 name');
    await expect(secondName).toBeFocused();
    await secondName.fill('Personal');
    const secondKey = keyDialog.getByLabel('API key 2 value');
    await secondKey.fill('invalid-fixture');
    await save.click();
    await expect(keyDialog.getByRole('alert')).toContainText('rejected this API key');
    expect(await readFile(settingsFile, 'utf8')).not.toContain('Personal');
    await secondKey.fill('personal-fixture');
    await save.click();
    await expect(keyDialog).toBeHidden();
    const stored = await readFile(settingsFile, 'utf8');
    expect(stored).not.toContain('personal-fixture');
    expect(JSON.parse(stored)).toMatchObject({ multipleApiKeys: true });

    await pill('Local').click();
    await picker.getByRole('button', { name: /^Work Agents hosted/ }).click();
    await expect(pill('Work')).toBeVisible();
    await expect(window.getByRole('button', { name: 'Work Agent', exact: true })).toBeVisible();
    await pill('Work').click();
    await expect(picker.getByRole('button', { name: /^Work Agents hosted/ })).toBeDisabled();
    await picker.getByRole('button', { name: /^Personal Agents hosted/ }).click();
    await expect(window.getByRole('button', { name: 'Personal Agent', exact: true })).toBeVisible();
    await window.reload();
    await expect(pill('Personal')).toBeVisible();
    await expect(window.getByRole('button', { name: 'Personal Agent', exact: true })).toBeVisible();

    await openSettings('Personal');
    await window.getByRole('button', { name: 'Update API Keys', exact: true }).click();
    await options.click();
    await keyDialog.getByRole('button', { name: 'Disable multiple API key mode' }).click();
    await save.click();
    await expect(keyDialog).toBeHidden();
    await expect(pill('Cloud')).toBeVisible();
    await pill('Cloud').click();
    await expect(picker.getByRole('button', { name: /^Work Agents hosted/ })).toHaveCount(0);
    await picker.getByRole('button', { name: 'Configure Letta Settings' }).click();
    await window.getByRole('button', { name: 'Update API Key', exact: true }).click();
    await options.click();
    await keyDialog.getByRole('button', { name: 'Enable multiple API key mode' }).click();
    await expect(firstName).toHaveValue('Work');
    await expect(secondName).toHaveValue('Personal');
    await save.click();
    await expect(pill('Personal')).toBeVisible();
  } finally {
    await desktop.close();
  }
});

test('starts bundled Letta with an isolated renderer and a fresh profile', async ({ profile }) => {
  const desktop = await launch(profile);
  let selectedDirectory: string;
  try {
    const window = await desktop.firstWindow();
    await expect(window.getByRole('heading', { name: 'Chats' })).toBeVisible();
    await expect(window.getByRole('navigation', { name: 'Agents' })).toBeVisible();
    await expect(window.getByRole('button', { name: 'New Chat' })).toBeDisabled();
    await expect(window.getByText('No local agents yet')).toBeVisible({ timeout: 20_000 });
    expect(await desktop.evaluate(({ app }) => app.isPackaged)).toBe(true);
    expect(await window.evaluate(() => 'require' in window)).toBe(false);
    await expect(window.locator('.window-bar')).toHaveAttribute('data-platform', process.platform);
    const addAgent = window.getByRole('button', { name: 'Create an agent' });
    await addAgent.click();
    const dialog = window.getByRole('dialog', { name: 'Create an agent' });
    const name = dialog.getByRole('textbox', { name: 'Agent name' });
    await expect(name).toBeFocused();
    await expect(dialog.getByRole('button', { name: 'Create', exact: true })).toBeDisabled();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    await addAgent.click();
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toBeHidden();
    await addAgent.click();
    await name.fill('Juniper');
    await dialog.getByRole('button', { name: 'Create', exact: true }).click();
    await expect(dialog).toBeHidden({ timeout: 20_000 });
    const juniper = window.getByRole('button', { name: 'Juniper', exact: true });
    await expect(juniper).toHaveAttribute('aria-pressed', 'true');
    await expect(juniper.locator('.avatar-art svg')).toBeVisible();
    const agentTooltip = window.getByRole('tooltip', { name: 'Juniper', exact: true });
    await juniper.hover();
    await expect(agentTooltip).toBeVisible();
    await addAgent.hover();
    await expect(agentTooltip).toBeHidden();
    await addAgent.focus();
    await window.keyboard.press('Shift+Tab');
    await expect(juniper).toBeFocused();
    await expect(agentTooltip).toBeVisible();
    await window.keyboard.press('Escape');
    await expect(agentTooltip).toBeHidden();

    selectedDirectory = await desktop.evaluate(({ app, dialog }) => {
      const folder = app.getPath('userData');
      dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [folder] });
      return process.getBuiltinModule('node:fs').realpathSync.native(folder);
    });
    await window.getByRole('button', { name: 'New Chat', exact: true }).click();
    const folderPicker = window.getByRole('button', { name: /^Change working directory/ });
    await expect(folderPicker).toBeVisible();
    await expect(window.getByRole('button', { name: /^Execution environment:/ })).toHaveCount(0);
    await folderPicker.click();
    await expect(folderPicker).toHaveAccessibleName(
      `Change working directory: ${selectedDirectory}`,
    );
    const main = window.getByRole('button', { name: 'Main Chat', exact: true });
    await main.hover();
    await window.getByRole('button', { name: 'Hide Main Chat', exact: true }).click();
    await expect(main).toHaveCount(0);
  } finally {
    await desktop.close();
  }

  const reopened = await launch(profile);
  try {
    const contextMenu = await captureContextMenu(reopened);
    const window = await reopened.firstWindow();
    const juniper = window.getByRole('button', { name: 'Juniper', exact: true });
    await juniper.click();
    await window.getByRole('button', { name: 'New Chat', exact: true }).click();
    await expect(
      window.getByRole('button', { name: `Change working directory: ${selectedDirectory}` }),
    ).toBeVisible();
    const main = window.getByRole('button', { name: 'Main Chat', exact: true });
    await expect(main).toHaveCount(0);
    await juniper.click({ button: 'right' });
    await contextMenu.choose('Show agent main chat');
    await expect(main).toBeVisible();
    await juniper.click({ button: 'right' });
    await contextMenu.choose('Hide agent main chat');
    await expect(main).toHaveCount(0);
  } finally {
    await reopened.close();
  }
});

test('prompts for a Cloud key, validates it, and opens the Cloud workspace', async ({
  profile,
}) => {
  const desktop = await launch(profile);
  try {
    const contextMenu = await captureContextMenu(desktop);
    const debugPath = join(profile, 'conversation-debug.json');
    await desktop.evaluate(({ dialog }, filePath) => {
      dialog.showMessageBox = () => Promise.resolve({ response: 1, checkboxChecked: false });
      dialog.showSaveDialog = () => Promise.resolve({ canceled: false, filePath });
    }, debugPath);
    const command = `printf '%s\\n' 'hello  world'\nprintf '%s\\n' '${'hello  world '.repeat(20)}'`;
    const cloudFixture = await desktop.evaluateHandle(
      ({ app, dialog, ipcMain, nativeImage, safeStorage }, command) => {
        const agentId = 'agent-a3427b23-82d0-4e58-a231-a42381911210';
        const conversationId = 'conv-e3427b23-82d0-4e58-a231-a42381911212';
        const olderConversationId = 'conv-e3427b23-82d0-4e58-a231-a42381911213';
        const questionRequest = {
          type: 'ask_user_question',
          version: 2,
          toolCallId: 'question-fixture',
          questions: [
            {
              question: 'Which language should I use?',
              header: 'Language',
              options: [
                { label: 'TypeScript', description: 'Use the existing tooling.' },
                { label: 'Python', description: 'Use Python tooling.' },
              ],
            },
            {
              question: 'What should I include?',
              header: 'Scope',
              multiSelect: true,
              options: [
                { label: 'Tests', description: 'Verify behavior.' },
                { label: 'Docs', description: 'Explain usage.' },
              ],
            },
          ],
        };
        let asked = false;
        const continueThinking = new Promise<void>((resolve) =>
          ipcMain.once('violet-test:continue-thinking', () => resolve()),
        );
        const continueTools = new Promise<void>((resolve) =>
          ipcMain.once('violet-test:continue-tools', () => resolve()),
        );
        const finishCommand = new Promise<void>((resolve) =>
          ipcMain.once('violet-test:finish-command', () => resolve()),
        );
        const finishTool = new Promise<void>((resolve) =>
          ipcMain.once('violet-test:finish-tool', () => resolve()),
        );
        const finishCloudQueueTurn = new Promise<void>((resolve) =>
          ipcMain.once('violet-test:finish-cloud-queue-turn', () => resolve()),
        );
        const finishCloudQueueFollowUp = new Promise<void>((resolve) =>
          ipcMain.once('violet-test:finish-cloud-queue-follow-up', () => resolve()),
        );
        let answerNotification = '';
        let cloudQueueCompleted: Array<{
          id: string;
          message_type: 'user_message' | 'assistant_message';
          content: string;
          date: string;
        }> = [];
        let juniperFavorite = true;
        let olderFavorite = true;
        let pinned = true;
        let summary = 'Cloud history';
        const fs = process.getBuiltinModule('node:fs');
        const path = process.getBuiltinModule('node:path');
        const home = app.getPath('home');
        const folder = path.join(
          app.getPath('userData'),
          'cloud-composer-fixture',
          'working-directory',
        );
        fs.mkdirSync(folder, { recursive: true });
        const directory = fs.realpathSync.native(folder);
        let openCount = 0;
        dialog.showOpenDialog = (
          parentOrOptions: BrowserWindow | OpenDialogOptions,
          options?: OpenDialogOptions,
        ) => {
          const settings = options ?? parentOrOptions;
          const defaultPath = openCount === 0 ? home : directory;
          if (
            !('properties' in settings) ||
            !settings.properties?.includes('openDirectory') ||
            settings.defaultPath !== defaultPath
          ) {
            throw new Error('Violet did not open the folder picker at the current directory.');
          }
          return Promise.resolve(
            openCount++ === 0
              ? { canceled: false, filePaths: [folder] }
              : { canceled: true, filePaths: [] },
          );
        };
        // Keep the packaged test independent of the desktop keychain and its permission prompts.
        safeStorage.isAsyncEncryptionAvailable = () => Promise.resolve(true);
        safeStorage.encryptStringAsync = () => Promise.resolve(Buffer.from('encrypted-fixture'));
        safeStorage.decryptStringAsync = () =>
          Promise.resolve({ result: 'violet-cloud-fixture-key', shouldReEncrypt: false });
        const fetchOther = globalThis.fetch;
        globalThis.fetch = async (input, init) => {
          const request = new Request(input, init);
          const url = new URL(request.url);
          if (url.origin !== 'https://api.letta.com') return fetchOther(input, init);
          if (request.headers.get('authorization') !== 'Bearer violet-cloud-fixture-key') {
            return Response.json({ detail: 'Invalid API key' }, { status: 401 });
          }
          switch (url.pathname.replace(/\/$/, '')) {
            case '/v1/agents':
              return Response.json([
                { id: 'agent-cloud-recent', name: 'Cloud Recent' },
                { id: agentId, name: 'Cloud Juniper', model: 'fixture/cloud' },
                ...(!olderFavorite
                  ? [{ id: 'agent-cloud-older', name: 'Cloud Older Favorite' }]
                  : []),
              ]);
            case '/v1/agents/favorites':
              return Response.json([
                ...(juniperFavorite
                  ? [{ id: agentId, name: 'Cloud Juniper', is_favorited: true }]
                  : []),
                ...(olderFavorite
                  ? [{ id: 'agent-cloud-older', name: 'Cloud Older Favorite', is_favorited: true }]
                  : []),
              ]);
            case `/v1/agents/${agentId}/profile-picture`:
              return Response.json({
                data_url: nativeImage
                  .createFromBitmap(Buffer.from([0, 0, 255, 255]), { width: 1, height: 1 })
                  .toDataURL()
                  .replace('image/png', 'application/octet-stream'),
                commit_sha: null,
              });
            case `/v1/agents/${agentId}/favorite`:
              if (request.method !== 'PUT' && request.method !== 'DELETE') {
                return new Response(null, { status: 405 });
              }
              juniperFavorite = request.method === 'PUT';
              return new Response(null, { status: 204 });
            case '/v1/agents/agent-cloud-older/favorite':
              olderFavorite = request.method === 'PUT';
              return new Response(null, { status: 204 });
            case '/v1/conversations':
              if (url.searchParams.get('is_pinned') === 'true') {
                if (Number(url.searchParams.get('limit')) > 100)
                  return Response.json({ message: 'Limit must be at most 100.' }, { status: 400 });
                return Response.json([
                  {
                    id: olderConversationId,
                    agent_id: agentId,
                    summary: 'Older Cloud pin',
                    is_pinned: true,
                  },
                ]);
              }
              return Response.json([
                {
                  id: conversationId,
                  agent_id: agentId,
                  summary,
                  is_pinned: pinned,
                },
              ]);
            case `/v1/conversations/${conversationId}`:
              if (request.method === 'PATCH') {
                const body = (await request.json()) as { is_pinned?: boolean; summary?: string };
                pinned = body.is_pinned ?? pinned;
                summary = body.summary ?? summary;
              }
              return Response.json({
                id: conversationId,
                agent_id: agentId,
                summary,
                is_pinned: pinned,
              });
            case `/v1/conversations/${olderConversationId}`:
              return Response.json({
                id: olderConversationId,
                agent_id: agentId,
                summary: 'Older Cloud pin',
                is_pinned: true,
              });
            case `/v1/agents/${agentId}/memory-files`:
              return Response.json({
                memfs_enabled: true,
                entries: [
                  { relative_path: 'persona.md', content: 'Cloud memory fixture', size: 20 },
                ],
              });
            case `/v1/agents/${agentId}/memory-files/history`:
              return Response.json({
                commits: [
                  {
                    sha: '12345678',
                    message: 'Update Cloud memory',
                    timestamp: '2026-01-01T00:00:00Z',
                    author_name: null,
                  },
                  ...Array.from({ length: 24 }, (_, index) => ({
                    sha: (index + 16).toString(16).padEnd(8, '0'),
                    message: `Earlier memory update ${index + 1}`,
                    timestamp: '2025-12-31T00:00:00Z',
                    author_name: null,
                  })),
                ],
              });
            case `/v1/agents/${agentId}/schedule`:
              return Response.json({
                has_next_page: false,
                scheduled_messages: [
                  {
                    id: 'scheduled-cloud-fixture',
                    name: 'Cloud check-in',
                    status: 'active',
                    schedule: { type: 'recurring', cron_expression: '0 9 * * *' },
                    next_scheduled_time: '2099-01-01T09:00:00Z',
                    message: { messages: [{ role: 'user', content: 'Cloud schedule fixture' }] },
                  },
                ],
              });
            case '/v1/conversations/default/messages':
              if (url.searchParams.get('agent_id') !== agentId)
                return Response.json({ message: 'Unexpected Main Chat agent.' }, { status: 400 });
              return Response.json([
                {
                  id: 'main-chat-message',
                  message_type: 'assistant_message',
                  content: 'This message belongs to Main Chat.',
                  date: '2026-01-01T00:00:00Z',
                },
                {
                  id: 'main-chat-monitor',
                  message_type: 'user_message',
                  content:
                    '<task-notification>\n<task-id>monitor-fixture</task-id>\n<summary>Monitor event</summary>\n<result>Desktop checks passed.</result>\n</task-notification>',
                  date: '2025-12-31T23:59:59Z',
                },
              ]);
            case `/v1/conversations/${conversationId}/messages`:
              return Response.json([
                ...cloudQueueCompleted,
                ...(answerNotification
                  ? [
                      {
                        id: 'saved-question-answer',
                        message_type: 'user_message',
                        content: answerNotification,
                        date: '2026-01-01T00:00:03Z',
                      },
                    ]
                  : []),
                ...(asked
                  ? [
                      {
                        id: 'saved-question-result',
                        message_type: 'tool_return_message',
                        tool_call_id: questionRequest.toolCallId,
                        tool_return: JSON.stringify(questionRequest),
                        status: 'success',
                        date: '2026-01-01T00:00:02Z',
                      },
                      {
                        id: 'saved-question-call',
                        message_type: 'tool_call_message',
                        tool_call: {
                          tool_call_id: questionRequest.toolCallId,
                          name: 'AskUserQuestion',
                          arguments: JSON.stringify({ questions: questionRequest.questions }),
                        },
                        date: '2026-01-01T00:00:01Z',
                      },
                    ]
                  : []),
                {
                  id: 'message-fixture',
                  message_type: 'assistant_message',
                  content:
                    'This message came from the Cloud workspace.\n\n**Markdown fixture**\n\n[Reference](https://example.com/reference)',
                  date: '2026-01-01T00:00:00Z',
                },
                {
                  id: 'saved-skill',
                  message_type: 'user_message',
                  content:
                    '<skill_content name="letta-guide">\nRead the Letta guide.\n<skill_resources>\nguide.md\n</skill_resources>\n</skill_content>\n\nCheck the documentation.',
                  date: '2025-12-31T23:59:59.500Z',
                },
                {
                  id: 'saved-tool-result',
                  message_type: 'tool_return_message',
                  tool_call_id: 'saved-tool',
                  tool_return: 'Document not found.',
                  status: 'error',
                  date: '2025-12-31T23:59:59.100Z',
                },
                {
                  id: 'saved-tool-call',
                  message_type: 'tool_call_message',
                  tool_call: { tool_call_id: 'saved-tool', name: 'get_document', arguments: '{}' },
                  date: '2025-12-31T23:59:58.600Z',
                },
                {
                  id: 'saved-thinking',
                  message_type: 'reasoning_message',
                  reasoning: 'Look up the document.',
                  date: '2025-12-31T23:59:58.300Z',
                },
              ]);
            case '/v1/models':
              return Response.json([{ handle: 'fixture/cloud', display_name: 'Cloud model' }]);
            default:
              return Response.json({ detail: 'Unexpected fixture request' }, { status: 404 });
          }
        };
        const { createRequire } = process.getBuiltinModule('node:module');
        const load = createRequire(`${app.getAppPath()}/package.json`);
        const { LettaAgentClient } = load(
          '@letta-ai/letta-agent-sdk',
        ) as typeof import('@letta-ai/letta-agent-sdk');
        const { parseAskUserQuestionNotif } = load(
          '@letta-ai/letta-code/ask-user-question',
        ) as typeof import('@letta-ai/letta-code/ask-user-question');
        let readyGate: Promise<void> | undefined;
        let releaseReady = () => {};
        let waitingForReady = false;
        LettaAgentClient.prototype.resumeSession = function (id, options) {
          if (id !== conversationId && id !== agentId)
            throw new Error('Unexpected conversation for Cloud fixture.');
          const backend = this.backend;
          let askQuestion = false;
          let cloudQueueMode = false;
          let cloudQueueTurnIndex = 0;
          let queueSeq = 0;
          let computerReply: string | undefined;
          let finish = () => {};
          const promise = new Promise<void>((resolve) => {
            finish = resolve;
          });
          const runtimeQueue: Array<{
            id: string;
            clientMessageId: string;
            kind: string;
            source: string;
            content: string;
            enqueuedAt: string;
          }> = [];
          const pendingEvents: Array<Record<string, unknown>> = [];
          let wakeStream: (() => void) | undefined;
          const pushEvent = (event: Record<string, unknown>) => {
            pendingEvents.push(event);
            wakeStream?.();
            wakeStream = undefined;
          };
          return {
            ready() {
              const gate = readyGate;
              readyGate = undefined;
              if (gate) waitingForReady = true;
              return (gate ?? Promise.resolve()).then(() => ({ agentId, conversationId: id }));
            },
            async send(message: string, sendOptions?: { otid?: string }) {
              const approval = await options?.canUseTool?.('search_notes', { query: 'meeting' });
              if (options?.permissionMode !== 'unrestricted' || approval?.behavior !== 'allow') {
                throw new Error('Expected Violet to auto-approve the tool call.');
              }
              if (cloudQueueMode) {
                const item = {
                  id: `cloud-q-${++queueSeq}`,
                  clientMessageId: sendOptions?.otid ?? `cm-${queueSeq}`,
                  kind: 'message',
                  source: 'user',
                  content: message,
                  enqueuedAt: '2026-01-01T00:00:05Z',
                };
                runtimeQueue.push(item);
                pushEvent({ type: 'queue_update', queue: [...runtimeQueue] });
                return;
              }
              if (message === 'Run on this device' || message === 'Run in the selected directory') {
                const fromHome = message === 'Run on this device';
                if (backend !== 'remote' || options.cwd !== (fromHome ? home : directory)) {
                  throw new Error(
                    `Expected ${fromHome ? home : directory} via the local app server, received ${options.cwd} (${backend}).`,
                  );
                }
                computerReply = fromHome
                  ? 'Running on this device.'
                  : 'Running in the selected directory.';
                return;
              }
              if (backend !== 'cloud' || options.cwd !== undefined) {
                throw new Error(
                  'Expected Violet to use the Cloud server without a local directory.',
                );
              }
              if (message === 'Start cloud queue turn') {
                cloudQueueMode = true;
                return;
              }
              if (message === 'Send to Main Chat') {
                if (id !== agentId) throw new Error('Expected the agent’s default conversation.');
                computerReply = 'Reply from Cloud Main Chat.';
                return;
              }
              if (message === 'Ask me a question') askQuestion = true;
              if (message.startsWith('<task-notification>')) {
                const [response] = parseAskUserQuestionNotif(message);
                if (
                  response?.toolCallId !== questionRequest.toolCallId ||
                  response.answers?.['Which language should I use?'] !== 'TypeScript' ||
                  response.answers['What should I include?'] !== 'Tests, Docs, Examples'
                ) {
                  throw new Error('Violet did not submit the selected answers.');
                }
                answerNotification = message;
                computerReply = 'Thanks for the answers.';
              }
            },
            removeQueuedMessage(itemId: string) {
              const index = runtimeQueue.findIndex((item) => item.id === itemId);
              if (index < 0) return Promise.resolve({ itemId, removed: false });
              runtimeQueue.splice(index, 1);
              pushEvent({ type: 'queue_update', queue: [...runtimeQueue] });
              return Promise.resolve({ itemId, removed: true });
            },
            async *stream() {
              if (cloudQueueMode) {
                if (cloudQueueTurnIndex === 0) {
                  cloudQueueTurnIndex = 1;
                  yield {
                    type: 'stream_event',
                    event: {
                      message_type: 'user_message',
                      id: 'msg-cloud-initial',
                      content: 'Start cloud queue turn',
                    },
                    uuid: 'msg-cloud-initial',
                  };
                  yield {
                    type: 'assistant',
                    content: 'Working on cloud queue turn.',
                    uuid: 'fixture-cloud-queue-1',
                  };
                  let done = false;
                  void finishCloudQueueTurn.then(() => {
                    done = true;
                    wakeStream?.();
                    wakeStream = undefined;
                  });
                  while (!done) {
                    while (pendingEvents.length) yield pendingEvents.shift()!;
                    if (done) break;
                    await new Promise<void>((resolve) => {
                      wakeStream = resolve;
                    });
                  }
                  while (pendingEvents.length) yield pendingEvents.shift()!;
                  yield { type: 'queue_update', queue: runtimeQueue.slice(1) };
                  yield { type: 'result', success: true };
                  return;
                }
                const next = runtimeQueue.shift();
                yield { type: 'queue_update', queue: [...runtimeQueue] };
                if (next) {
                  yield {
                    type: 'assistant',
                    content: 'Handled queued cloud follow-up.',
                    uuid: 'fixture-cloud-queue-2',
                  };
                  yield {
                    type: 'stream_event',
                    event: {
                      message_type: 'user_message',
                      id: `user-msg-${next.id}`,
                      otid: next.clientMessageId,
                      content: next.content,
                    },
                    uuid: `user-msg-${next.id}`,
                  };
                  yield {
                    type: 'stream_event',
                    event: {
                      message_type: 'user_message',
                      id: `msg-${next.id}`,
                      content: next.content,
                    },
                    uuid: `msg-${next.id}`,
                  };
                  yield {
                    type: 'assistant',
                    content: 'Live echo received.',
                    uuid: 'echo-received',
                  };
                  await finishCloudQueueFollowUp;
                  cloudQueueCompleted = [
                    {
                      id: 'saved-cloud-queue-reply-2',
                      message_type: 'assistant_message',
                      content: 'Handled queued cloud follow-up.',
                      date: '2026-01-01T00:00:07Z',
                    },
                    {
                      id: 'saved-cloud-queue-user-2',
                      message_type: 'user_message',
                      content: next.content,
                      date: '2026-01-01T00:00:06Z',
                    },
                    {
                      id: 'saved-cloud-queue-reply-1',
                      message_type: 'assistant_message',
                      content: 'Working on cloud queue turn.',
                      date: '2026-01-01T00:00:05Z',
                    },
                    {
                      id: 'saved-cloud-queue-user-1',
                      message_type: 'user_message',
                      content: 'Start cloud queue turn',
                      date: '2026-01-01T00:00:04Z',
                    },
                  ];
                }
                yield { type: 'result', success: true };
                return;
              }
              if (askQuestion) {
                yield {
                  type: 'tool_call',
                  toolName: 'AskUserQuestion',
                  toolCallId: questionRequest.toolCallId,
                  toolInput: { questions: questionRequest.questions },
                  uuid: 'live-question',
                };
                yield {
                  type: 'tool_result',
                  toolCallId: questionRequest.toolCallId,
                  content: JSON.stringify(questionRequest),
                  isError: false,
                  uuid: 'live-question-result',
                };
                asked = true;
                return;
              }
              if (computerReply) {
                yield { type: 'assistant', content: computerReply, uuid: 'fixture-computer-turn' };
                return;
              }
              yield { type: 'reasoning', content: 'Search the notes.', uuid: 'live-thinking' };
              await continueThinking;
              yield {
                type: 'tool_call',
                toolName: 'Read',
                toolCallId: 'live-read',
                toolInput: { file_path: '/workspace/README.md' },
                uuid: 'live-read-call',
              };
              await continueTools;
              yield {
                type: 'tool_result',
                toolCallId: 'live-read',
                content: 'Workspace notes.',
                isError: false,
                uuid: 'live-read-result',
              };
              yield {
                type: 'tool_call',
                toolName: 'exec_command',
                toolCallId: 'live-command',
                toolInput: {
                  cmd: command,
                  description: 'Print a greeting',
                },
                uuid: 'live-command-call',
              };
              await finishCommand;
              yield {
                type: 'tool_result',
                toolCallId: 'live-command',
                content: 'hello  world',
                isError: false,
                uuid: 'live-command-result',
              };
              yield {
                type: 'reasoning',
                content: 'Now look up the meeting note.',
                uuid: 'live-thinking-next',
              };
              yield {
                type: 'tool_call',
                toolName: 'search_notes',
                toolCallId: 'live-tool',
                toolInput: { query: 'meeting' },
                uuid: 'live-tool-call',
              };
              await finishTool;
              yield {
                type: 'tool_result',
                toolCallId: 'live-tool',
                content: 'Found one note.',
                isError: false,
                uuid: 'live-tool-result',
              };
              yield {
                type: 'assistant',
                content: 'Streaming from the cloud fixture.',
                uuid: 'fixture-turn',
              };
              await promise;
            },
            abort() {
              finish();
              return Promise.resolve();
            },
            close: finish,
          } as unknown as LettaCodeSession;
        };
        return {
          home,
          directory,
          blockNextReady() {
            readyGate = new Promise<void>((resolve) => {
              releaseReady = resolve;
            });
          },
          isWaitingForReady: () => waitingForReady,
          releaseReady: () => releaseReady(),
        };
      },
      command,
    );
    const { home, directory } = await cloudFixture.evaluate(({ home, directory }) => ({
      home,
      directory,
    }));

    const window = await desktop.firstWindow();
    const toolbar = window.getByRole('banner', { name: 'Window toolbar' });
    const environment = window.getByRole('group', { name: 'Agent environment' });
    await toolbar.getByRole('button', { name: 'Local', exact: true }).click();
    await environment.getByRole('button', { name: 'Configure Letta Settings' }).click();
    await window.getByRole('radio', { name: 'Both', exact: true }).click();
    const dialog = window.getByRole('dialog', { name: 'Add Letta API Key' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(dialog).toBeHidden();

    await toolbar.getByRole('button', { name: 'Local', exact: true }).click();
    await environment.getByRole('button', { name: /Agents hosted on Letta Cloud/ }).click();
    const key = dialog.getByLabel('Letta API Key', { exact: true });
    const save = dialog.getByRole('button', { name: 'Save', exact: true });
    await key.fill('violet-invalid-fixture-key');
    await save.click();
    await expect(dialog.getByRole('alert')).toContainText('rejected this API key');
    await key.fill('violet-cloud-fixture-key');
    await save.click();
    await expect(dialog).toBeHidden();
    await expect(toolbar.getByRole('button', { name: 'Cloud', exact: true })).toBeVisible();
    await expect(window.getByRole('button', { name: 'Cloud Juniper', exact: true })).toBeVisible();
    const cloudAgents = window.getByRole('navigation', { name: 'Agents' });
    const showOtherAgents = cloudAgents.getByRole('button', { name: 'Show other agents' });
    const hideOtherAgents = cloudAgents.getByRole('button', { name: 'Hide other agents' });
    const recentAgent = cloudAgents.getByRole('button', { name: 'Cloud Recent', exact: true });
    await expect(recentAgent).toHaveCount(0);
    await expect(showOtherAgents).toHaveAttribute('aria-expanded', 'false');
    await showOtherAgents.click();
    await expect(hideOtherAgents).toHaveAttribute('aria-expanded', 'true');
    await expect(
      cloudAgents.getByRole('button', { name: 'Cloud Juniper', exact: true }).locator('img'),
    ).toHaveJSProperty('naturalWidth', 1);
    await expect(
      cloudAgents
        .getByRole('button', { name: 'Cloud Recent', exact: true })
        .locator('.avatar-art svg'),
    ).toBeVisible();
    await expect(cloudAgents.getByRole('button').nth(0)).toHaveAccessibleName('Cloud Juniper');
    await expect(cloudAgents.getByRole('button').nth(1)).toHaveAccessibleName(
      'Cloud Older Favorite',
    );
    await hideOtherAgents.click();
    await expect(recentAgent).toHaveCount(0);
    await showOtherAgents.click();
    await expect(recentAgent).toBeVisible();
    const pinnedChats = window.getByRole('list', { name: 'Pinned' });
    await expect(
      pinnedChats.getByRole('button', { name: 'Cloud history', exact: true }),
    ).toBeVisible();
    await expect(
      pinnedChats.getByRole('button', { name: 'Older Cloud pin', exact: true }),
    ).toBeVisible();
    await window.getByRole('button', { name: 'Schedules', exact: true }).click();
    await expect(window.getByRole('button', { name: 'Cloud check-in', exact: true })).toBeVisible();
    await window.getByRole('button', { name: 'Memory', exact: true }).click();
    const memory = window.getByRole('main', { name: 'Memory', exact: true });
    const history = memory.getByRole('region', { name: 'Memory History' });
    const historyHeading = history.getByRole('heading', { name: 'Memory History' });
    const commits = history.getByRole('group', { name: 'Memory commits' });
    const persona = memory.getByRole('button', { name: /persona\.md/ });
    await expect(historyHeading).toBeVisible();
    await persona.hover();
    const memoryTooltip = window.getByRole('tooltip', { name: 'persona.md', exact: true });
    await expect(memoryTooltip).toBeVisible();
    await historyHeading.hover();
    await expect(memoryTooltip).toBeHidden();
    await expect(commits.getByText('Update Cloud memory')).toBeVisible();
    const [pageBox, historyBox, headingBox] = await Promise.all(
      [memory, history, historyHeading].map((element) => element.boundingBox()),
    );
    expect(historyBox!.height).toBeGreaterThanOrEqual(400);
    expect(pageBox!.y + pageBox!.height - historyBox!.y - historyBox!.height).toBeLessThan(30);
    await commits.evaluate((element) => element.scrollTo(0, 150));
    await expect(commits).toHaveJSProperty('scrollTop', 150);
    expect((await historyHeading.boundingBox())!.y).toBeCloseTo(headingBox!.y);
    const pinnedHistory = pinnedChats.getByRole('button', { name: 'Cloud history', exact: true });
    const main = window.getByRole('button', { name: 'Main Chat', exact: true });
    const composer = window.getByRole('textbox', { name: 'Message Cloud Juniper' });
    const sendMessage = window.getByRole('button', { name: 'Send message' });
    await expect(main.locator('time')).toHaveAttribute('datetime', '2026-01-01T00:00:00Z');
    await main.click();
    await expect(window.getByText('This message belongs to Main Chat.')).toBeVisible();
    await expect(window.locator('.message-user')).toHaveCount(0);
    const notifications = window.locator('details.message-activity').filter({
      has: window.getByText('Notification', { exact: true }),
    });
    const update = notifications.getByText('Monitor: Monitor event', { exact: true });
    const detail = notifications.getByText('Desktop checks passed.', { exact: true });
    await expect(update).toBeHidden();
    await notifications.getByText('Notification', { exact: true }).click();
    await expect(update).toBeVisible();
    await expect(detail).toBeHidden();
    await update.click();
    await expect(detail).toBeVisible();
    await main.press('Shift+F10');
    await contextMenu.choose('Save conversation debug dump…');
    await expect
      .poll(async () =>
        readFile(debugPath, 'utf8')
          .then((text): unknown => JSON.parse(text))
          .catch(() => undefined),
      )
      .toMatchObject({
        environment: 'cloud',
        counts: { rawMessages: 2, renderedMessages: 2, hiddenRows: 0 },
        renderedMessages: expect.arrayContaining([
          expect.objectContaining({ role: 'notification', summary: 'Monitor event' }),
        ]),
      });
    await composer.fill('Send to Main Chat');
    await pinnedHistory.click();
    await expect(composer).toHaveValue('');
    await composer.fill('History draft\nSecond line');
    await main.click();
    await expect(composer).toHaveValue('Send to Main Chat');
    await window.getByRole('button', { name: 'Execution environment: This device' }).click();
    await window
      .getByRole('group', { name: 'Execution environments' })
      .getByRole('button', { name: 'Cloud', exact: true })
      .click();
    await test.step('Stop a Cloud request before the session is ready', async () => {
      await cloudFixture.evaluate((fixture) => fixture.blockNextReady());
      try {
        await composer.fill('Cancel this before it sends');
        await sendMessage.click();
        await expect
          .poll(() => cloudFixture.evaluate((fixture) => fixture.isWaitingForReady()))
          .toBe(true);
        await window.getByRole('button', { name: 'Stop response' }).click();
        await expect(sendMessage).toBeVisible();
        await expect(window.getByText('Cancel this before it sends', { exact: true })).toHaveCount(
          0,
        );
        await expect(window.getByText('This message belongs to Main Chat.')).toBeVisible();
      } finally {
        await cloudFixture.evaluate((fixture) => fixture.releaseReady());
      }
    });
    await composer.fill('Send to Main Chat');
    await sendMessage.click();
    await expect(window.getByText('Reply from Cloud Main Chat.')).toBeVisible();
    await pinnedHistory.click();
    await expect(composer).toHaveValue('History draft\nSecond line');
    await main.click();
    await expect(composer).toHaveValue('');
    await pinnedHistory.click();
    await expect(composer).toHaveValue('History draft\nSecond line');
    await composer.clear();
    await expect(window.getByText('This message belongs to Main Chat.')).toHaveCount(0);
    await pinnedHistory.hover();
    await window.getByRole('button', { name: 'Unpin Cloud history', exact: true }).click();
    const recentHistory = window
      .getByRole('list', { name: 'Recent' })
      .getByRole('button', { name: 'Cloud history', exact: true });
    await expect(recentHistory).toBeVisible();
    await recentHistory.hover();
    await window.getByRole('button', { name: 'Pin Cloud history', exact: true }).click();
    await expect(pinnedHistory).toBeVisible();
    await expect(window.getByText('This message came from the Cloud workspace.')).toBeVisible();
    const transcript = window.locator('.transcript');
    await expect(transcript.locator('strong').getByText('Markdown fixture')).toBeVisible();
    await expect(transcript.getByRole('link', { name: 'Reference' })).toHaveAttribute(
      'href',
      'https://example.com/reference',
    );
    const skill = transcript.locator('details').filter({ hasText: 'Used Skill: letta-guide' });
    const skillSummary = skill.locator('summary');
    await expect(skillSummary).toHaveText('Used Skill: letta-guide');
    await expect(transcript.getByText('Check the documentation.')).toBeVisible();
    await expect(skill).toHaveJSProperty('open', false);
    await skillSummary.press('Enter');
    await expect(skill).toHaveJSProperty('open', true);
    await expect(skill.locator('pre')).toContainText('<skill_resources>');
    await expect(skill.locator('pre')).toBeVisible();
    await skillSummary.click();
    await expect(skill).toHaveJSProperty('open', false);
    const savedWork = transcript.locator('.message-activity');
    await expect(savedWork).toHaveCount(1);
    const savedTool = savedWork.locator('.tool-call');
    await expect(savedWork.getByText('Look up the document.')).toBeHidden();
    await expect(savedTool).toBeHidden();
    await savedWork.getByText('Worked for 1 second', { exact: true }).click();
    await expect(savedWork.getByText('Look up the document.')).toBeVisible();
    await savedTool.locator('summary').click();
    await expect(savedTool.getByText('Failed', { exact: true })).toBeVisible();
    await expect(savedTool.getByText('Document not found.')).toBeVisible();
    expect(await readFile(join(profile, 'cloud-account.json'), 'utf8')).not.toContain(
      'violet-cloud-fixture-key',
    );

    const executionEnvironments = window.getByRole('group', { name: 'Execution environments' });
    const thisDevice = window.getByRole('button', { name: 'Execution environment: This device' });
    await expect(thisDevice).toBeVisible();
    await thisDevice.hover();
    const deviceTooltip = window.getByRole('tooltip', { name: 'This device', exact: true });
    await expect(deviceTooltip).toBeVisible();
    await expect(thisDevice).toHaveText('');
    const directoryButton = window.getByRole('button', { name: /^Change working directory:/ });
    await expect(directoryButton).toHaveAccessibleName(`Change working directory: ${home}`);
    const attachmentButton = window.getByRole('button', { name: 'Add image or file' });
    await attachmentButton.hover();
    await expect(deviceTooltip).toBeHidden();
    const [attachmentIcon, computerIcon, folderIcon] = await Promise.all(
      [attachmentButton, thisDevice, directoryButton].map((button) =>
        button.locator('svg').boundingBox(),
      ),
    );
    expect(computerIcon!.y).toBeCloseTo(attachmentIcon!.y);
    expect(folderIcon!.y).toBeCloseTo(attachmentIcon!.y);
    expect(computerIcon!.x - attachmentIcon!.x).toBeCloseTo(folderIcon!.x - computerIcon!.x);
    await composer.fill('Run on this device');
    await sendMessage.click();
    await expect(window.getByText('Running on this device.')).toBeVisible({ timeout: 20_000 });
    await thisDevice.click();
    await expect(executionEnvironments.getByRole('button')).toHaveText(['This device', 'Cloud']);
    await expect(
      executionEnvironments.getByRole('button', { name: 'This device' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await executionEnvironments.getByRole('button', { name: 'Cloud', exact: true }).click();
    await expect(executionEnvironments).toBeHidden();
    await expect(directoryButton).toBeHidden();
    const cloud = window.getByRole('button', { name: 'Execution environment: Cloud' });
    await attachmentButton.hover();
    await expect(attachmentButton.and(window.locator('button:hover'))).toBeVisible();
    await cloud.hover();
    const cloudTooltip = window.getByRole('tooltip', { name: 'Cloud', exact: true });
    await expect(cloudTooltip).toBeVisible();
    await cloud.click();
    await expect(cloudTooltip).toBeHidden();
    await executionEnvironments.getByRole('button', { name: 'This device' }).click();
    await directoryButton.click();
    await expect(directoryButton).toHaveAccessibleName(`Change working directory: ${directory}`);
    await expect(directoryButton).toBeEnabled();
    const directoryTooltip = window.getByRole('tooltip', { name: /….*working-directory$/ });
    await attachmentButton.hover();
    await directoryButton.hover();
    await expect(directoryTooltip).toBeVisible();
    await window.keyboard.press('Escape');
    await expect(directoryTooltip).toBeHidden();
    await directoryButton.click();
    await expect(directoryButton).toHaveAccessibleName(`Change working directory: ${directory}`);
    await composer.fill('Run in the selected directory');
    await sendMessage.click();
    await expect(window.getByText('Running in the selected directory.')).toBeVisible();
    await thisDevice.click();
    await executionEnvironments.getByRole('button', { name: 'Cloud', exact: true }).click();
    await composer.fill('Test cloud streaming');
    await window.emulateMedia({ reducedMotion: 'no-preference' });
    await sendMessage.click();
    await expect(
      transcript.locator('summary .activity-shimmer', { hasText: 'Thinking…' }),
    ).toHaveCSS('animation-name', 'thinking-shimmer');
    await desktop.evaluate(({ ipcMain }) => ipcMain.emit('violet-test:continue-thinking'));
    const liveAction = transcript.locator('summary .activity-shimmer');
    await expect(liveAction).toHaveText('Reading README.md');
    await expect(liveAction).toHaveCSS('animation-name', 'thinking-shimmer');
    await desktop.evaluate(({ ipcMain }) => ipcMain.emit('violet-test:continue-tools'));
    await expect(liveAction).toHaveJSProperty(
      'textContent',
      `Running ${command.replace('\n', ' ')}…`,
    );
    await expect(liveAction).toHaveCSS('text-wrap-mode', 'nowrap');
    await expect(liveAction).toHaveCSS('text-overflow', 'ellipsis');
    expect(await liveAction.evaluate((label) => label.scrollWidth > label.clientWidth)).toBe(true);
    await desktop.evaluate(({ ipcMain }) => ipcMain.emit('violet-test:finish-command'));
    await expect(liveAction).toHaveText('Running search notes');
    await desktop.evaluate(({ ipcMain }) => ipcMain.emit('violet-test:finish-tool'));
    await expect(window.getByText('Streaming from the cloud fixture.')).toBeVisible();
    await expect(transcript.locator('.activity-shimmer')).toHaveCount(0);
    await expect(window.getByRole('button', { name: 'Stop response' })).toBeVisible();
    await expect(transcript.getByRole('status').filter({ hasText: 'Thinking…' })).toHaveCount(0);
    await expect(transcript.locator('.message-activity')).toHaveCount(2);
    const liveWork = transcript.locator('.message-activity').filter({ hasText: 'search_notes' });
    const liveTool = liveWork.locator('.tool-call').filter({ hasText: 'search_notes' });
    await expect(liveWork.getByText('Search the notes.')).toBeHidden();
    await expect(liveTool).toBeHidden();
    await liveWork.getByText(/^Worked for /).click();
    await expect(liveWork.getByText('Search the notes.')).toBeVisible();
    await expect(liveWork.getByText('Now look up the meeting note.')).toBeVisible();
    await expect(liveTool.getByText('Completed', { exact: true })).toBeVisible();
    await expect(liveTool.locator('summary')).toHaveCount(1);
    await liveTool.locator('summary').click();
    await expect(liveTool.getByText('"query": "meeting"', { exact: false })).toBeVisible();
    await expect(liveTool.getByText('Found one note.')).toBeVisible();
    const stop = window.getByRole('button', { name: 'Stop response' });
    await stop.click();
    await expect(stop).toHaveCount(0);

    await composer.fill('Ask me a question');
    await sendMessage.click();
    const language = transcript.getByRole('group', { name: 'Which language should I use?' });
    const scope = transcript.getByRole('group', { name: 'What should I include?' });
    const submitAnswers = transcript.getByRole('button', { name: 'Submit answers' });
    await expect(language).toBeVisible();
    await expect(submitAnswers).toBeDisabled();
    await language.getByRole('radio', { name: /^TypeScript/ }).check();
    await scope.getByRole('checkbox', { name: /^Tests/ }).check();
    await scope.getByRole('checkbox', { name: /^Docs/ }).check();
    await scope.getByRole('checkbox', { name: 'Other' }).check();
    await expect(submitAnswers).toBeDisabled();
    await scope.getByRole('textbox').fill('Examples');
    await submitAnswers.click();
    await expect(scope.getByText('Tests, Docs, Examples')).toBeVisible();
    await expect(transcript.getByText('Thanks for the answers.')).toBeVisible();
    await expect(submitAnswers).toHaveCount(0);
    await expect(transcript.getByText(/<task-notification>/)).toHaveCount(0);

    await composer.fill('Start cloud queue turn');
    await sendMessage.click();
    await expect(transcript.getByText('Working on cloud queue turn.')).toBeVisible();
    await expect(transcript.getByText('Start cloud queue turn', { exact: true })).toHaveCount(1);
    await expect(window.getByRole('button', { name: 'Stop response' })).toBeVisible();
    await composer.fill('Skip this cloud item');
    await window.getByRole('button', { name: 'Queue message' }).click();
    await composer.fill('Run this cloud item');
    await composer.press('Enter');
    const cloudQueue = window.getByRole('list', { name: 'Queued messages' });
    await expect(cloudQueue).toBeVisible();
    await expect(cloudQueue.getByRole('listitem')).toHaveCount(2);
    await expect(cloudQueue.getByText('Skip this cloud item', { exact: true })).toBeVisible();
    await expect(cloudQueue.getByText('Run this cloud item', { exact: true })).toBeVisible();
    const [cloudQueueBox, cloudComposerBox, cloudItemTextBox, cloudRemoveBox] = await Promise.all([
      cloudQueue.boundingBox(),
      window.locator('.composer').boundingBox(),
      cloudQueue.getByText('Skip this cloud item', { exact: true }).boundingBox(),
      cloudQueue
        .getByRole('button', { name: 'Remove queued message: Skip this cloud item' })
        .boundingBox(),
    ]);
    expect(cloudQueueBox!.y + cloudQueueBox!.height).toBeLessThan(cloudComposerBox!.y);
    expect(cloudQueueBox!.x).toBe(cloudComposerBox!.x);
    expect(cloudQueueBox!.width).toBe(cloudComposerBox!.width);
    expect(cloudRemoveBox!.x).toBeGreaterThan(cloudItemTextBox!.x + cloudItemTextBox!.width);
    await cloudQueue
      .getByRole('button', { name: 'Remove queued message: Skip this cloud item' })
      .click();
    await expect(cloudQueue.getByRole('listitem')).toHaveCount(1);
    await expect(cloudQueue.getByText('Skip this cloud item')).toHaveCount(0);
    await desktop.evaluate(({ ipcMain }) => ipcMain.emit('violet-test:finish-cloud-queue-turn'));
    await expect(transcript.getByText('Live echo received.', { exact: true })).toBeVisible();
    await expect(transcript.getByText('Run this cloud item', { exact: true })).toHaveCount(1);
    await desktop.evaluate(({ ipcMain }) =>
      ipcMain.emit('violet-test:finish-cloud-queue-follow-up'),
    );
    await expect(
      transcript.getByText('Handled queued cloud follow-up.', { exact: true }),
    ).toBeVisible();
    await expect(transcript.getByText('Skip this cloud item')).toHaveCount(0);
    await expect(cloudQueue).toHaveCount(0);
    await expect(window.getByRole('button', { name: 'Stop response' })).toHaveCount(0);

    const juniper = cloudAgents.getByRole('button', { name: 'Cloud Juniper', exact: true });
    await juniper.click({ button: 'right' });
    await contextMenu.choose('Unfavorite');
    await expect(cloudAgents.getByRole('button').first()).toHaveAccessibleName(
      'Cloud Older Favorite',
    );
    await expect(juniper).toHaveAttribute('aria-pressed', 'true');

    await toolbar.getByRole('button', { name: 'Cloud', exact: true }).click();
    await environment.getByRole('button', { name: /Self-hosted Letta agents/ }).click();
    await expect(window.getByText('No local agents yet')).toBeVisible({ timeout: 20_000 });
    await window.reload();
    await expect(toolbar.getByRole('button', { name: 'Local', exact: true })).toBeVisible();
    await expect(window.getByText('No local agents yet')).toBeVisible({ timeout: 20_000 });
    await expect(window.getByRole('button', { name: 'Cloud Juniper', exact: true })).toHaveCount(0);
    await toolbar.getByRole('button', { name: 'Local', exact: true }).click();
    await environment.getByRole('button', { name: /Agents hosted on Letta Cloud/ }).click();
    await expect(toolbar.getByRole('button', { name: 'Cloud', exact: true })).toBeVisible();
    await window.reload();
    await expect(toolbar.getByRole('button', { name: 'Cloud', exact: true })).toBeVisible();
    await expect(cloudAgents.getByRole('button').first()).toHaveAccessibleName(
      'Cloud Older Favorite',
    );
    await showOtherAgents.click();
    await juniper.press('Shift+F10');
    await contextMenu.choose('Favorite');
    await expect(cloudAgents.getByRole('button').nth(1)).toHaveAccessibleName('Cloud Juniper');
    await juniper.click({ button: 'right' });
    await expect.poll(contextMenu.labels).toContain('Unfavorite');
    await contextMenu.dismiss();
    await hideOtherAgents.click();
    await juniper.click({ button: 'right' });
    await contextMenu.choose('Unfavorite');
    const older = cloudAgents.getByRole('button', { name: 'Cloud Older Favorite', exact: true });
    await older.click({ button: 'right' });
    await contextMenu.choose('Unfavorite');
    await expect(recentAgent).toBeVisible();
    await expect(juniper).toBeVisible();
    await expect(older).toBeVisible();
    await expect(showOtherAgents.or(hideOtherAgents)).toHaveCount(0);
    await juniper.click();
    const conversationList = window.getByRole('navigation', { name: 'Conversations' });
    await conversationList
      .getByRole('button', { name: 'Cloud history', exact: true })
      .press('Shift+F10');
    await contextMenu.choose('Rename conversation');
    const renameCloudChat = window.getByRole('dialog', { name: 'Rename conversation' });
    await renameCloudChat.getByRole('textbox', { name: 'Conversation title' }).fill('Cloud notes');
    await renameCloudChat.getByRole('button', { name: 'Rename', exact: true }).click();
    const renamedCloudChat = conversationList.getByRole('button', {
      name: 'Cloud notes',
      exact: true,
    });
    await expect(renamedCloudChat).toBeVisible();
    await window.reload();
    await juniper.click();
    await expect(renamedCloudChat).toBeVisible();
    await window.getByRole('button', { name: 'Settings', exact: true }).click();
    const cloudSettings = window.getByRole('tabpanel', { name: 'Models', exact: true });
    const configureModels = cloudSettings.getByRole('link', { name: 'Configure models' });
    await expect(configureModels).toHaveAttribute(
      'href',
      'https://chat.letta.com/preferences/models',
    );
    await expect(cloudSettings.getByRole('list', { name: 'Connected models' })).toHaveCount(0);
  } finally {
    await desktop.close();
  }
});

test('shows the installed version and available updates in General Settings', async ({
  profile,
}) => {
  const desktop = await launch(profile);
  try {
    const window = await desktop.firstWindow();
    const release = await desktop.evaluateHandle(({ app, net }) => {
      const installed = app.getVersion();
      const newer = `${Number(installed.split('.')[0]) + 1}.0.0`;
      const assetName = `Violet-${process.platform}-${process.arch}-${newer}.zip`;
      const fetch = net.fetch.bind(net);
      let response = () => new Response(null, { status: 503 });
      net.fetch = (input, init) =>
        input === 'https://api.github.com/repos/4shub/violet/releases/latest'
          ? Promise.resolve(response())
          : fetch(input, init);
      return {
        installed,
        newer,
        assetName,
        setLatest() {
          response = () =>
            installed.split('+')[0]?.includes('-')
              ? new Response(null, { status: 404 })
              : Response.json({ tag_name: `v${installed}`, assets: [] });
        },
        setAvailable() {
          response = () =>
            Response.json({
              tag_name: `v${newer}`,
              assets: [{ name: assetName, state: 'uploaded' }],
            });
        },
      };
    });
    await window.getByRole('button', { name: 'Settings', exact: true }).click();
    const general = window.getByRole('tab', { name: 'General Settings' });
    await general.click();
    const panel = window.getByRole('tabpanel', { name: 'General Settings' });
    const card = panel.getByRole('region', { name: 'Violet updates' });
    await expect(card).toBeVisible();
    await expect(panel.locator(':scope > :first-child')).toHaveAttribute(
      'aria-label',
      'Violet updates',
    );
    await expect(card.getByRole('heading', { name: 'Couldn’t check for updates' })).toBeVisible();
    await release.evaluate((fixture) => fixture.setLatest());
    await card.getByRole('button', { name: 'Try Again' }).click();
    await expect(
      card.getByRole('heading', { name: 'You are on the latest version of Violet' }),
    ).toBeVisible();
    const versions = await release.evaluate(({ installed, newer, assetName }) => ({
      installed,
      newer,
      assetName,
    }));
    await expect(
      card.getByText(
        `You have the latest version of Violet (${versions.installed}). If there is a new version available, it will appear here.`,
      ),
    ).toBeVisible();
    await expect(card.getByRole('link', { name: 'Download Update' })).toHaveCount(0);

    await release.evaluate((fixture) => fixture.setAvailable());
    await window.getByRole('tab', { name: 'Models and Providers' }).click();
    await general.click();
    await expect(card.getByRole('heading', { name: 'Available Updates' })).toBeVisible();
    const releases = 'https://github.com/4shub/violet/releases';
    await expect(card.getByRole('link', { name: 'Download Update' })).toHaveAttribute(
      'href',
      `${releases}/download/v${versions.newer}/${versions.assetName}`,
    );
    await expect(card.getByRole('link', { name: 'View release notes' })).toHaveAttribute(
      'href',
      `${releases}/tag/v${versions.newer}`,
    );
  } finally {
    await desktop.close();
  }
});

test('switches between model and provider cards in Settings', async ({ profile }) => {
  const desktop = await launch(profile);
  try {
    const window = await desktop.firstWindow();
    await expect(window.getByText('No local agents yet')).toBeVisible({ timeout: 20_000 });
    // Exercise the packaged renderer and preload with deterministic provider data.
    await desktop.evaluate(
      ({ ipcMain }, { channels, ollamaHandle, compatibleHandle }) => {
        let compatible = true;
        const catalogReady = new Promise<void>((resolve) => {
          ipcMain.once('violet-test:release-model-catalog', () => resolve());
        });
        const providersReady = new Promise<void>((resolve) => {
          ipcMain.once('violet-test:release-providers', () => resolve());
        });
        const ollama = { providerId: 'ollama', providerName: 'ollama', name: 'Ollama' };
        const custom = {
          providerId: 'openai-compatible',
          providerName: 'openai-compatible',
          name: 'OpenAI Compatible',
        };
        ipcMain.removeHandler(channels.modelCatalog);
        ipcMain.handle(channels.modelCatalog, async () => {
          await catalogReady;
          const connectedHandles = compatible ? [ollamaHandle, compatibleHandle] : [ollamaHandle];
          return {
            connectedHandles,
            models: connectedHandles.map((handle) => ({ handle, label: handle })),
          };
        });
        ipcMain.removeHandler(channels.connectedProviders);
        ipcMain.handle(channels.connectedProviders, async () => {
          await providersReady;
          return compatible ? [ollama, custom] : [ollama];
        });
        ipcMain.removeHandler(channels.disconnectProvider);
        ipcMain.handle(channels.disconnectProvider, () => {
          compatible = false;
        });
      },
      {
        channels,
        ollamaHandle: `ollama/${model}`,
        compatibleHandle: `openai-compatible/${providerModel}`,
      },
    );

    await window.getByRole('button', { name: 'Settings', exact: true }).click();
    const sidebarTabs = window.getByRole('tablist', { name: 'Settings', exact: true });
    await expect(sidebarTabs.getByRole('tab').first()).toHaveText('General Settings');
    await expect(sidebarTabs).toHaveCSS('row-gap', '4px');
    const catalogTab = sidebarTabs.getByRole('tab', { name: 'Models and Providers', exact: true });
    await expect(catalogTab).toHaveAttribute('aria-selected', 'true');
    const catalog = window.getByRole('tabpanel', { name: 'Models and Providers', exact: true });
    const tablist = catalog.getByRole('tablist', { name: 'Models and Providers', exact: true });
    const modelsTab = tablist.getByRole('tab', { name: 'Models', exact: true });
    const providersTab = tablist.getByRole('tab', { name: 'Providers', exact: true });
    const modelsPanel = catalog.getByRole('tabpanel', { name: 'Models', exact: true });
    const loadingModels = modelsPanel.getByRole('status', { name: 'Loading models…' });
    await expect(loadingModels).toBeVisible();
    await expect(loadingModels.locator('.model-settings-card')).toHaveCount(4);
    await desktop.evaluate(({ ipcMain }) => ipcMain.emit('violet-test:release-model-catalog'));
    const providersPanel = catalog.getByRole('tabpanel', { name: 'Providers', exact: true });
    const models = modelsPanel.getByRole('list', { name: 'Connected models' });
    const providers = providersPanel.getByRole('list', { name: 'Connected providers' });
    await expect(providersTab).toHaveAttribute('aria-selected', 'false');
    await expect(modelsTab).toHaveAttribute('aria-selected', 'true');
    await expect(providersPanel).toBeHidden();
    await expect(models).toHaveCSS('display', 'grid');
    const modelCard = models.getByRole('listitem').filter({ hasText: `ollama/${model}` });
    const name = modelCard.getByText(model, { exact: true });
    const key = modelCard.getByText(`ollama/${model}`, { exact: true });
    await expect(name).toBeVisible();
    await expect(key).toBeVisible();
    const listBox = await models.boundingBox();
    const cardBox = await modelCard.boundingBox();
    expect(cardBox!.width).toBeCloseTo(listBox!.width);
    const iconBox = await modelCard.locator('img').boundingBox();
    const nameBox = await name.boundingBox();
    const keyBox = await key.boundingBox();
    expect(iconBox!.x).toBeLessThan(nameBox!.x);
    expect(nameBox!.x).toBeCloseTo(keyBox!.x);
    expect(nameBox!.y).toBeLessThan(keyBox!.y);
    await expect
      .poll(() =>
        modelCard.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth),
      )
      .toBeGreaterThan(0);
    const compatibleModel = models.getByText(`openai-compatible/${providerModel}`, { exact: true });
    await expect(compatibleModel).toBeVisible();

    const newProvider = catalog.getByRole('button', { name: '+ New provider', exact: true });
    await newProvider.click();
    const picker = window.getByRole('dialog', { name: 'Connect provider' });
    await expect(picker).toBeVisible();
    await picker.getByRole('button', { name: 'Cancel' }).click();
    await expect(picker).toBeHidden();

    await modelsTab.press('ArrowRight');
    await expect(providersTab).toBeFocused();
    await expect(providersTab).toHaveAttribute('aria-selected', 'true');
    await expect(newProvider).toBeVisible();
    await expect(modelsPanel).toBeHidden();
    const loadingProviders = providersPanel.getByRole('status', { name: 'Loading providers…' });
    await expect(loadingProviders).toBeVisible();
    const providerSkeletonCards = loadingProviders.locator('.model-settings-cards > li');
    await expect(providerSkeletonCards).toHaveCount(3);
    const skeletonBox = await providerSkeletonCards.first().boundingBox();
    await desktop.evaluate(({ ipcMain }) => ipcMain.emit('violet-test:release-providers'));
    await expect(loadingProviders).toBeHidden();
    await expect(providers).toHaveCSS('display', 'grid');
    const providerCard = providers.getByRole('listitem').filter({ hasText: 'Ollama' });
    const providerBox = await providerCard.boundingBox();
    const providersBox = await providers.boundingBox();
    expect(skeletonBox!.width).toBeCloseTo(providerBox!.width);
    expect(skeletonBox!.height).toBeCloseTo(providerBox!.height);
    expect(providerBox!.width).toBeCloseTo(providersBox!.width);
    await expect
      .poll(() =>
        providerCard.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth),
      )
      .toBeGreaterThan(0);
    const compatibleCard = providers.getByRole('listitem').filter({ hasText: 'OpenAI Compatible' });
    await expect(compatibleCard.locator('.provider-icon .model-symbol')).toBeVisible();

    await compatibleCard.getByRole('button', { name: 'Actions for openai-compatible' }).click();
    await window.getByRole('button', { name: 'Disconnect', exact: true }).click();
    const disconnect = window.getByRole('dialog', { name: 'Disconnect provider' });
    await disconnect.getByRole('button', { name: 'Disconnect', exact: true }).click();
    await expect(disconnect).toBeHidden();
    await expect(compatibleCard).toHaveCount(0);
    await modelsTab.click();
    await expect(modelCard).toBeVisible();
    await expect(compatibleModel).toHaveCount(0);
  } finally {
    await desktop.close();
  }
});

test('switches agents, creates a chat, and keeps the streamed reply in history', async ({
  profile,
}) => {
  test.setTimeout(120_000);
  const alternateModel = 'violet-alternate:latest';
  const providerKey = 'violet-test-key';
  let releaseReply: (() => void) | undefined;
  const replyGate = new Promise<void>((resolve) => {
    releaseReply = resolve;
  });
  let releaseQueueTurn: (() => void) | undefined;
  const queueTurnGate = new Promise<void>((resolve) => {
    releaseQueueTurn = resolve;
  });
  let markQueueTurnArrived: (() => void) | undefined;
  const queueTurnArrived = new Promise<void>((resolve) => {
    markQueueTurnArrived = resolve;
  });
  let downstreamRequest = '';
  const server = createServer((request, response) => {
    if (request.url === '/v1/chat/completions') {
      request.setEncoding('utf8');
      let requestBody = '';
      request.on('data', (chunk: string) => {
        requestBody += chunk;
        downstreamRequest += chunk;
      });
      request.on('end', () => {
        response.writeHead(200, { 'Content-Type': 'text/event-stream' });
        response.flushHeaders();
        const isFirstQueueTurn =
          requestBody.includes('Start local queue turn') &&
          !requestBody.includes('Keep this local item');
        const isSecondQueueTurn = requestBody.includes('Keep this local item');
        if (isFirstQueueTurn) markQueueTurnArrived?.();
        const gate = isFirstQueueTurn ? queueTurnGate : replyGate;
        const chunks = isSecondQueueTurn
          ? [
              [{ role: 'assistant', content: 'Second local queued ' }, null],
              [{ content: 'turn complete.' }, null],
              [{}, 'stop'],
            ]
          : isFirstQueueTurn
            ? [
                [{ role: 'assistant', content: 'First local turn ' }, null],
                [{ content: 'complete.' }, null],
                [{}, 'stop'],
              ]
            : [
                [{ role: 'assistant', content: 'Hello from ' }, null],
                [{ content: 'local Letta.' }, null],
                [{}, 'stop'],
              ];
        void gate.then(() => {
          if (response.destroyed) return;
          for (const [delta, finish_reason] of chunks) {
            const chunk = {
              id: 'violet-reply',
              object: 'chat.completion.chunk',
              created: 1,
              model,
              choices: [{ index: 0, delta, finish_reason }],
            };
            response.write(`data: ${JSON.stringify(chunk)}\n\n`);
          }
          response.end('data: [DONE]\n\n');
        });
      });
      return;
    }
    request.resume();
    if (request.url === '/v1/models') {
      const authorized = request.headers.authorization === `Bearer ${providerKey}`;
      response.writeHead(authorized ? 200 : 401, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(authorized ? { data: [{ id: providerModel }] } : {}));
      return;
    }

    const discovery = {
      '/api/tags': { models: [{ name: model }, { name: alternateModel }] },
      '/api/ps': {
        models: [model, alternateModel].map((name) => ({ name, context_length: 32768 })),
      },
      '/api/show': {
        capabilities: ['completion', 'tools'],
        model_info: { 'general.architecture': 'llama', 'llama.context_length': 32768 },
      },
    };
    const body = request.url ? discovery[request.url as keyof typeof discovery] : undefined;
    response.writeHead(body ? 200 : 404, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(body ?? { error: 'Unknown fixture endpoint' }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Fixture server has no port.');
    const env = {
      ...profileEnv(profile),
      OLLAMA_BASE_URL: `http://127.0.0.1:${address.port}/v1`,
      LETTA_OLLAMA_CONTEXT_LENGTH: '32768',
    };

    const desktop = await launch(profile, env);
    try {
      const contextMenu = await captureContextMenu(desktop);
      const window = await desktop.firstWindow();
      const rail = window.getByRole('navigation', { name: 'Agents' });
      const atlas = rail.getByRole('button', { name: 'Atlas' });
      const lyra = rail.getByRole('button', { name: 'Lyra' });
      const draftGate = await test.step('Set up the agents and their chat history', async () => {
        await expect(window.getByText('No local agents yet')).toBeVisible({ timeout: 20_000 });
        const draftGate = await desktop.evaluateHandle(({ app }, fixtureModel) => {
          const { createRequire } = process.getBuiltinModule('node:module');
          const load = createRequire(`${app.getAppPath()}/package.json`);
          const { LettaAgentClient } = load(
            '@letta-ai/letta-agent-sdk',
          ) as typeof import('@letta-ai/letta-agent-sdk');
          // eslint-disable-next-line @typescript-eslint/unbound-method -- The wrapper forwards the live client with call().
          const createAgent = LettaAgentClient.prototype.createAgent;
          let conversations: InstanceType<typeof LettaAgentClient>['conversations'] | undefined;
          // Seed the named chat through the same Letta server the app will use for the test.
          LettaAgentClient.prototype.createAgent = async function (options) {
            const id = await createAgent.call(this, { ...options, model: fixtureModel });
            if (options?.name === 'Atlas') {
              conversations = this.conversations;
              await this.conversations.create({ agentId: id, summary: 'Trip notes' });
            } else if (options?.name === 'Lyra') {
              LettaAgentClient.prototype.createAgent = createAgent;
            }
            return id;
          };
          let release = () => {};
          return {
            hold() {
              if (!conversations) throw new Error('The fixture client is missing.');
              const resource = conversations;
              const list = resource.list.bind(resource);
              const gate = new Promise<void>((resolve) => {
                release = resolve;
              });
              resource.list = async (...args) => {
                await gate;
                return list(...args);
              };
            },
            release: () => release(),
          };
        }, `ollama/${model}`);

        const addAgent = window.getByRole('button', { name: 'Create an agent' });
        const agentDialog = window.getByRole('dialog', { name: 'Create an agent' });
        for (const name of ['Atlas', 'Lyra']) {
          await addAgent.click();
          await agentDialog.getByLabel('Agent name', { exact: true }).fill(name);
          await agentDialog.getByRole('button', { name: 'Create', exact: true }).click();
          await expect(rail.getByRole('button', { name, exact: true })).toBeVisible({
            timeout: 20_000,
          });
        }
        return draftGate;
      });
      await lyra.click({ timeout: 20_000 });
      await expect(atlas.locator('.avatar-art svg')).toBeVisible();
      await expect(lyra).toHaveAttribute('aria-pressed', 'true');

      const schedulesButton = window.getByRole('button', { name: 'Schedules', exact: true });
      await schedulesButton.click();
      const schedules = window.getByRole('main', { name: 'Agent schedules' });
      await expect(schedules.getByText('No schedules yet.')).toBeVisible();
      await expect(schedules.getByRole('combobox', { name: 'Order by' })).toHaveValue('next');
      await schedules.getByRole('button', { name: 'New schedule' }).click();
      const newSchedule = window.getByRole('dialog', { name: 'New schedule' });
      await newSchedule.getByLabel('Name', { exact: true }).fill('Schedule fixture');
      await newSchedule.getByLabel('Details').fill('Briefing details');
      await newSchedule.getByLabel('Prompt').fill('Write a short briefing.');
      await newSchedule.getByRole('combobox', { name: 'Frequency' }).selectOption('once');
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      const localTomorrow = new Date(+tomorrow - tomorrow.getTimezoneOffset() * 60_000);
      await newSchedule.getByLabel('Run at').fill(localTomorrow.toISOString().slice(0, 16));
      await newSchedule.getByRole('button', { name: 'Save schedule' }).click();
      await expect(schedules.getByRole('heading', { name: 'Schedule fixture' })).toBeVisible();
      await atlas.click();
      await expect(schedules.getByText('No schedules yet.')).toBeVisible();
      await lyra.click();
      await expect(schedules.getByText('Never run')).toBeVisible();
      await expect(schedules.getByText('Write a short briefing.', { exact: true })).toHaveCount(0);
      await schedules.getByRole('button', { name: 'Schedule fixture', exact: true }).click();
      const scheduleDetail = schedules.getByRole('navigation', { name: 'Schedule breadcrumb' });
      await expect(scheduleDetail.getByRole('heading', { name: 'Schedule fixture' })).toBeVisible();
      await expect(schedules.getByText('Write a short briefing.', { exact: true })).toBeVisible();
      await expect(schedules.getByText('Briefing details', { exact: true })).toBeVisible();
      await scheduleDetail.getByRole('button', { name: 'Schedules' }).click();
      const fixtureActions = schedules.getByRole('button', {
        name: 'Actions for Schedule fixture',
      });
      await fixtureActions.click();
      await schedules.getByRole('button', { name: 'Pause', exact: true }).click();
      await expect(schedules.getByText('Never run · Paused')).toBeVisible();
      await fixtureActions.click();
      await schedules.getByRole('button', { name: 'Resume', exact: true }).click();
      await expect(schedules.getByText('Never run', { exact: true })).toBeVisible();
      await fixtureActions.click();
      await schedules.getByRole('button', { name: 'Run now', exact: true }).click();
      await expect(schedules.getByText('Run queued.')).toBeVisible();
      await expect(schedules.getByText(/^Last run/)).toBeVisible();
      await expect.poll(() => downstreamRequest).toContain('Write a short briefing.');
      await schedules.getByRole('button', { name: 'Actions for Schedule fixture' }).click();
      await schedules.getByRole('button', { name: 'Edit schedule' }).click();
      const editSchedule = window.getByRole('dialog', { name: 'Edit schedule' });
      await expect(editSchedule.getByLabel('Prompt')).toHaveValue('Write a short briefing.');
      await editSchedule.getByLabel('Name', { exact: true }).fill('Updated schedule');
      await editSchedule.getByRole('button', { name: 'Save schedule' }).click();
      await schedules.getByRole('button', { name: 'Actions for Updated schedule' }).click();
      await schedules.getByRole('button', { name: 'Delete schedule' }).click();
      await window
        .getByRole('dialog', { name: 'Delete schedule' })
        .getByRole('button', { name: 'Delete schedule' })
        .click();
      await expect(schedules.getByText('No schedules yet.')).toBeVisible();
      await atlas.click();
      await window
        .getByRole('navigation', { name: 'Conversations' })
        .getByRole('button', { name: 'Trip notes', exact: true })
        .click();
      await expect(schedules).toBeHidden();

      await window.getByRole('button', { name: 'Settings', exact: true }).click();
      const catalog = window.getByRole('tabpanel', { name: 'Models and Providers', exact: true });
      const settingsTabs = catalog.getByRole('tablist', {
        name: 'Models and Providers',
        exact: true,
      });
      const modelsTab = settingsTabs.getByRole('tab', { name: 'Models', exact: true });
      const providersTab = settingsTabs.getByRole('tab', { name: 'Providers', exact: true });
      const modelsPanel = window.getByRole('tabpanel', { name: 'Models', exact: true });
      const providersPanel = window.getByRole('tabpanel', { name: 'Providers', exact: true });
      const connected = modelsPanel.getByRole('list', { name: 'Connected models' });
      const connectedProviders = providersPanel.getByRole('list', { name: 'Connected providers' });
      const connectProvider = catalog.getByRole('button', { name: '+ New provider', exact: true });
      await expect(connected).toHaveCSS('display', 'grid');
      const ollamaCard = connected
        .getByRole('listitem')
        .filter({ hasText: `ollama/${alternateModel}` });
      await expect(ollamaCard.getByText(`ollama/${alternateModel}`, { exact: true })).toBeVisible();
      await expect
        .poll(() =>
          ollamaCard.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth),
        )
        .toBeGreaterThan(0);
      await expect(connected.getByText(providerModel)).toHaveCount(0);
      await providersTab.click();
      await connectProvider.click();
      const picker = window.getByRole('dialog', { name: 'Connect provider' });
      const providerSearch = picker.getByRole('searchbox', { name: 'Search providers' });
      await expect(providerSearch).toBeFocused();
      const providers = picker.getByRole('list', { name: 'Available providers' });
      const pickerHeight = (await picker.boundingBox())?.height ?? 0;
      const firstTile = await providers.getByRole('button').first().boundingBox();
      const searchBox = await providerSearch.boundingBox();
      expect(firstTile?.x).toBeCloseTo(searchBox?.x ?? Number.NaN);
      const visibleProviders = await providers.evaluate((element) => {
        const { top, bottom } = element.getBoundingClientRect();
        return [...element.querySelectorAll('button')].filter((button) => {
          const tile = button.getBoundingClientRect();
          return tile.top >= top && tile.bottom <= bottom;
        }).length;
      });
      expect(visibleProviders).toBe(9);
      const lastProvider = providers.getByRole('button').last();
      await expect(lastProvider).not.toBeInViewport();
      await lastProvider.scrollIntoViewIfNeeded();
      await expect(lastProvider).toBeInViewport();
      await providerSearch.fill('no matching provider');
      await expect(picker.getByRole('status')).toHaveText('No providers match your search.');
      await providerSearch.fill('CHATGPT');
      expect((await picker.boundingBox())?.height).toBeGreaterThanOrEqual(pickerHeight);
      const chatGpt = picker.getByRole('button', { name: 'ChatGPT (Codex subscription)' });
      await expect
        .poll(() =>
          chatGpt.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth),
        )
        .toBeGreaterThan(0);
      await chatGpt.click();
      const subscription = window.getByRole('dialog', { name: 'ChatGPT (Codex subscription)' });
      expect((await subscription.boundingBox())?.height).toBeGreaterThanOrEqual(pickerHeight);
      await expect(
        subscription.getByRole('button', { name: 'Sign in with ChatGPT' }),
      ).toBeVisible();
      await expect(subscription.getByRole('textbox', { name: 'Provider name' })).toHaveValue(
        'chatgpt-plus-pro',
      );
      await subscription.getByRole('button', { name: 'Back' }).click();
      await providerSearch.fill('openai-compatible');
      const compatible = providers.getByRole('button', { name: /OpenAI.*Compatible/i });
      await expect(compatible.locator('.model-symbol')).toBeVisible();
      await compatible.click();
      const providerDialog = window.getByRole('dialog');
      await expect(providerDialog.getByLabel('API Key')).toHaveAttribute('type', 'password');
      await providerDialog.getByLabel('API Key').fill(providerKey);
      await providerDialog
        .getByLabel('Base URL', { exact: true })
        .fill(`http://127.0.0.1:${address.port}/v1`);
      await providerDialog.getByRole('button', { name: 'Connect', exact: true }).click();
      await expect(providerDialog).toBeHidden();
      await expect(connectedProviders).toHaveCSS('display', 'grid');
      const compatibleCard = connectedProviders.getByRole('listitem').filter({
        has: window.getByRole('button', { name: 'Actions for openai-compatible' }),
      });
      await expect(compatibleCard.locator('.provider-icon .model-symbol')).toBeVisible();
      const providerActions = compatibleCard.getByRole('button', {
        name: 'Actions for openai-compatible',
      });
      await expect(providerActions).toBeVisible();
      await providerActions.click();
      await window.getByRole('button', { name: 'Disconnect', exact: true }).click();
      const disconnect = window.getByRole('dialog', { name: 'Disconnect provider' });
      await disconnect.getByRole('button', { name: 'Cancel' }).click();
      await expect(providerActions).toBeVisible();
      await modelsTab.click();
      await expect(
        connected.getByText(`openai-compatible/${providerModel}`, { exact: true }),
      ).toBeVisible();
      await providersTab.click();
      await connectProvider.click();
      await providerSearch.fill('openai-compatible');
      await expect(compatible).toHaveAccessibleDescription('Connected');
      await compatible.click();
      await expect(providerDialog.getByText('Connected as openai-compatible.')).toBeVisible();
      await providerDialog.getByRole('button', { name: 'Back' }).click();
      await picker.getByRole('button', { name: 'Cancel' }).click();
      await atlas.click();

      const conversations = window.getByRole('navigation', { name: 'Conversations' });
      await expect(window.getByRole('heading', { name: 'Recent', exact: true })).toBeVisible();
      const original = conversations.getByRole('button', { name: 'Trip notes', exact: true });
      await original.click();
      await expect(window.getByRole('heading', { name: 'Trip notes' })).toBeVisible();
      await expect(window.getByText('Send a message to start the conversation.')).toBeVisible();
      await draftGate.evaluate((gate) => gate.hold());
      const composer = window.getByRole('textbox', { name: 'Message Atlas' });
      await window.getByRole('button', { name: 'New Chat', exact: true }).click();
      await expect(window.getByRole('heading', { name: 'New chat', exact: true })).toBeVisible();
      await expect(composer).toBeFocused();
      await composer.fill('Typed before Letta responded');
      await expect(
        window.getByRole('button', { name: 'Send message', exact: true }),
      ).toBeDisabled();
      await test.info().attach('Typing before the draft is ready', {
        body: await window.screenshot(),
        contentType: 'image/png',
      });
      await draftGate.evaluate((gate) => gate.release());
      await expect(window.getByRole('button', { name: 'Send message', exact: true })).toBeEnabled();
      await expect(composer).toHaveValue('Typed before Letta responded');
      await window.getByRole('button', { name: 'Back', exact: true }).click();
      await expect(window.getByRole('heading', { name: 'Trip notes' })).toBeVisible();
      await window.getByRole('button', { name: 'Hide sidebars' }).click();
      await expect(rail).toBeHidden();
      await expect(window.getByRole('heading', { name: 'Trip notes' })).toBeVisible();
      await window.getByRole('button', { name: 'Forward', exact: true }).click();
      await expect(window.getByRole('heading', { name: 'New chat', exact: true })).toBeVisible();
      await window.getByRole('button', { name: 'Show sidebars' }).click();
      await expect(rail).toBeVisible();
      await expect(composer).toBeEnabled();
      await expect(composer).toHaveValue('Typed before Letta responded');
      await composer.fill('Unsent draft');
      const newChat = window.getByRole('button', { name: 'New Chat', exact: true });
      await newChat.click();
      await expect(newChat).toBeEnabled();
      await expect(composer).toHaveValue('Unsent draft');
      await expect(
        conversations.getByRole('button', { name: 'New chat', exact: true }),
      ).toHaveCount(0);
      const modelButton = window.getByRole('button', { name: 'Choose model' });
      await modelButton.hover();
      const initialModelTooltip = window.getByRole('tooltip', { name: /violet-fixture/ });
      await expect(initialModelTooltip).toBeVisible();
      const [modelButtonBox, modelTooltipBox, viewportWidth] = await Promise.all([
        modelButton.boundingBox(),
        initialModelTooltip.boundingBox(),
        window.evaluate(() => innerWidth),
      ]);
      expect(modelTooltipBox!.y + modelTooltipBox!.height).toBeLessThan(modelButtonBox!.y);
      expect(modelTooltipBox!.x + modelTooltipBox!.width).toBeLessThanOrEqual(viewportWidth);
      await modelButton.click();
      await expect(initialModelTooltip).toBeHidden();
      const models = window.getByRole('group', { name: 'Available models' });
      const modelSearch = models.getByRole('searchbox', { name: 'Search models' });
      const modelOptions = models.locator('.model-option');
      const providerOption = modelOptions.filter({ hasText: 'violet-provider-fixture' });
      await expect(models).toHaveCSS('height', '300px');
      await expect(modelSearch).toBeFocused();
      await expect(providerOption).toBeVisible();
      await expect(providerOption.locator('.provider-icon .model-symbol')).toBeVisible();
      await modelSearch.fill('no-such-fixture-model');
      await expect(models.getByRole('status')).toHaveText('No models match your search.');
      await modelSearch.fill('OLLAMA VIOLET-ALTERNATE');
      await expect(providerOption).toHaveCount(0);
      const ollamaOption = modelOptions.filter({ hasText: 'violet-alternate' });
      await expect
        .poll(() =>
          ollamaOption.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth),
        )
        .toBeGreaterThan(0);
      const defaultPin = models.getByRole('button', {
        name: /Default for new chats: .*violet-alternate/,
      });
      await expect(defaultPin).toHaveCSS('opacity', '0');
      await ollamaOption.hover();
      await expect(defaultPin).toHaveCSS('opacity', '1');
      await expect(defaultPin).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
      await defaultPin.hover();
      await expect(defaultPin).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
      const pinTooltip = window.getByRole('tooltip', { name: 'Make default model' });
      await expect(pinTooltip).toBeVisible();
      const pinScreenshot = test.info().outputPath('model-pin-tooltip.png');
      await window.screenshot({ path: pinScreenshot });
      await test.info().attach('Make default model tooltip', { path: pinScreenshot });
      await defaultPin.click();
      await expect(defaultPin).toHaveAttribute('aria-pressed', 'true');
      await expect(ollamaOption).toHaveAttribute('aria-pressed', 'false');
      await window.keyboard.press('Escape');
      await expect(models).toBeHidden();
      await original.click();
      await newChat.click();
      await expect(composer).toHaveValue('Unsent draft');
      await expect(window.getByRole('button', { name: 'Send message', exact: true })).toBeEnabled();
      await modelButton.click();
      await expect(modelSearch).toHaveValue('');
      await expect(modelOptions.first()).toContainText('violet-alternate');
      await expect(modelOptions.first()).toHaveAttribute('aria-pressed', 'true');
      await window.keyboard.press('Escape');
      await composer.click();
      await modelButton.hover();
      const selectedModelTooltip = window.getByRole('tooltip', { name: /violet-alternate/ });
      await expect(selectedModelTooltip).toBeVisible();
      await composer.hover();
      await expect(selectedModelTooltip).toBeHidden();
      const attachmentInput = window.locator('.composer input[type="file"]');
      await attachmentInput.setInputFiles({
        name: 'notes.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('Violet attachment fixture.'),
      });
      await expect(window.getByRole('button', { name: 'Remove notes.txt' })).toBeVisible();
      const imageBytes = [...(await readFile('assets/app-icon/violet.png'))];
      const dropData = await window.evaluateHandle((imageBytes) => {
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(
          new File([new Uint8Array(imageBytes)], 'preview.png', { type: 'image/png' }),
        );
        dataTransfer.items.add(
          new File(['Violet dropped file fixture.'], 'dropped.txt', { type: 'text/plain' }),
        );
        return dataTransfer;
      }, imageBytes);
      const dropTarget = window.locator('.transcript');
      const dropHint = window.getByRole('status').filter({ hasText: 'Drag an image to attach' });
      await window.emulateMedia({ reducedMotion: 'no-preference' });
      await dropTarget.dispatchEvent('dragenter', { dataTransfer: dropData });
      await expect(dropHint).toBeVisible();
      await expect(dropHint).toHaveCSS('animation-name', 'attachment-drop-fade-in');
      await dropTarget.dispatchEvent('dragleave', { dataTransfer: dropData });
      await expect(dropHint).toHaveCount(0);
      await window.emulateMedia({ reducedMotion: 'reduce' });
      await dropTarget.dispatchEvent('dragover', { dataTransfer: dropData });
      await expect(dropHint).toBeVisible();
      await expect(dropHint).toHaveCSS('animation-name', 'none');
      await dropTarget.dispatchEvent('drop', { dataTransfer: dropData });
      await dropData.dispose();
      await expect(dropHint).toHaveCount(0);
      const attachments = window.getByRole('list', { name: 'Attachments' });
      const imagePreview = attachments.getByRole('img', { name: 'preview.png' });
      await expect
        .poll(() => imagePreview.evaluate((image: HTMLImageElement) => image.naturalWidth))
        .toBeGreaterThan(0);
      const imageBox = (await imagePreview.boundingBox())!;
      const inputBox = (await composer.boundingBox())!;
      expect(imageBox.width).toBeCloseTo(imageBox.height);
      expect(imageBox.y + imageBox.height).toBeLessThan(inputBox.y);
      const previewButton = attachments.getByRole('button', { name: 'Preview preview.png' });
      await previewButton.click();
      const imageDialog = window.getByRole('dialog', { name: 'Image preview: preview.png' });
      await expect(imageDialog.getByRole('img', { name: 'preview.png' })).toBeVisible();
      const windowWidth = await window.evaluate(() => innerWidth);
      await expect(imageDialog).toHaveCSS('width', `${windowWidth}px`);
      await window.keyboard.press('Escape');
      await expect(imageDialog).toBeHidden();
      await expect(previewButton).toBeFocused();
      await previewButton.press('Enter');
      const closePreview = imageDialog.getByRole('button', { name: 'Close image preview' });
      const closeBox = (await closePreview.boundingBox())!;
      const iconBox = (await closePreview.locator('svg').boundingBox())!;
      expect(iconBox.x + iconBox.width / 2).toBeCloseTo(closeBox.x + closeBox.width / 2);
      expect(iconBox.y + iconBox.height / 2).toBeCloseTo(closeBox.y + closeBox.height / 2);
      await closePreview.click();
      await expect(imageDialog).toBeHidden();
      const removeImage = attachments.getByRole('button', { name: 'Remove preview.png' });
      await composer.focus();
      await composer.hover();
      await expect(removeImage).toHaveCSS('opacity', '0');
      await imagePreview.hover();
      await expect(removeImage).toHaveCSS('opacity', '1');
      await composer.hover();
      await removeImage.focus();
      await expect(removeImage).toHaveCSS('opacity', '1');
      await removeImage.press('Enter');
      await expect(imagePreview).toHaveCount(0);
      await expect(attachments.getByRole('button', { name: 'Remove notes.txt' })).toBeVisible();
      await composer.fill('Say hello.');
      const usedDefaultPaste = await composer.evaluate((textarea, bytes) => {
        const clipboardData = new DataTransfer();
        clipboardData.setData('text/plain', 'Clipboard text');
        const paste = () =>
          textarea.dispatchEvent(
            new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }),
          );
        const text = paste();
        clipboardData.items.add(new File([new Uint8Array(bytes)], 'image', { type: 'image/png' }));
        return { text, image: paste() };
      }, imageBytes);
      expect(usedDefaultPaste).toEqual({ text: true, image: false });
      const pastedImage = attachments.getByRole('img', { name: 'pasted-image.png' });
      await expect
        .poll(() => pastedImage.evaluate((image: HTMLImageElement) => image.naturalWidth))
        .toBeGreaterThan(0);
      await expect(composer).toHaveValue('Say hello.');
      await window.emulateMedia({ reducedMotion: 'no-preference' });
      const turn = await desktop.evaluateHandle(({ app }) => {
        const { createRequire } = process.getBuiltinModule('node:module');
        const load = createRequire(`${app.getAppPath()}/package.json`);
        const { LettaAgentClient } = load(
          '@letta-ai/letta-agent-sdk',
        ) as typeof import('@letta-ai/letta-agent-sdk');
        // eslint-disable-next-line @typescript-eslint/unbound-method -- The wrapper forwards the live client with call().
        const resumeSession = LettaAgentClient.prototype.resumeSession;
        const observed: {
          deadline?: number | null;
          sentIds: (string | undefined)[];
        } = { sentIds: [] };
        let release = () => {};
        const gate = new Promise<void>((resolve) => {
          release = resolve;
        });
        LettaAgentClient.prototype.resumeSession = function (...args) {
          const session = resumeSession.call(this, ...args);
          const { turns } = session as LettaCodeSession & {
            turns: { requestTimeoutMs?: number };
          };
          observed.deadline = turns.requestTimeoutMs ?? null;
          const send = session.send.bind(session);
          session.send = async (...input) => {
            await gate;
            await send(...input);
            observed.sentIds.push(input[1]?.otid);
          };
          return session;
        };
        return {
          observed,
          release: () => release(),
          stopObserving() {
            LettaAgentClient.prototype.resumeSession = resumeSession;
          },
        };
      });
      await composer.press('Enter');
      const sentImages = window.getByRole('group', { name: 'Attached images' });
      const sentPreview = sentImages.getByRole('button', { name: 'Preview pasted-image.png' });
      await expect(sentPreview).toBeVisible();
      const sentImageBox = (await sentPreview.boundingBox())!;
      const bubbleBox = (await window.locator('.message-user').last().boundingBox())!;
      expect(sentImageBox.y + sentImageBox.height).toBeLessThan(bubbleBox.y);
      await sentPreview.click();
      const sentDialog = window.getByRole('dialog', { name: 'Image preview: pasted-image.png' });
      await expect(sentDialog).toBeVisible();
      await window.keyboard.press('Escape');
      await expect(sentDialog).toBeHidden();
      await expect(sentPreview).toBeFocused();
      const recent = conversations.getByRole('list', { name: 'Recent' });
      const repliedChat = recent.getByRole('button', { name: 'Say hello.', exact: true });
      await expect(repliedChat).toBeVisible();
      await expect(repliedChat).toHaveAttribute('aria-pressed', 'true');
      await expect(recent.getByRole('listitem').first()).toContainText('Say hello.');
      const conversationSpinner = repliedChat.locator('.conversation-spinner');
      const conversationSpinnerIcon = conversationSpinner.locator('svg');
      await expect(conversationSpinner).toBeVisible();
      await expect(repliedChat).toHaveAccessibleDescription(/^Running · /);
      await expect(original.locator('.conversation-spinner')).toHaveCount(0);
      // Letta still sees the first chat as empty until the gated send reaches the app server.
      await newChat.click();
      await expect(newChat).toBeEnabled();
      await expect(window.getByRole('heading', { name: 'New chat', exact: true })).toBeVisible();
      await expect(composer).toHaveValue('');
      await expect(repliedChat).toHaveAttribute('aria-pressed', 'false');
      await expect(conversationSpinner).toBeVisible();
      await test.info().attach('New chat while the previous first message is sending', {
        body: await window.screenshot(),
        contentType: 'image/png',
      });
      await repliedChat.click();
      await turn.evaluate((probe) => probe.release());
      await expect(conversationSpinnerIcon).toHaveCSS('animation-name', 'conversation-spin');
      const thinking = window.getByRole('status').filter({ hasText: 'Thinking…' });
      await expect(thinking).toBeVisible();
      await expect(thinking).toHaveCSS('animation-name', 'thinking-shimmer');
      await window.emulateMedia({ reducedMotion: 'reduce' });
      await expect(thinking).toHaveCSS('animation-name', 'none');
      await expect(conversationSpinnerIcon).toHaveCSS('animation-name', 'none');
      await window.emulateMedia({ reducedMotion: 'no-preference' });
      await repliedChat.hover();
      const rowBounds = await repliedChat.boundingBox();
      const spinnerBounds = await conversationSpinner.boundingBox();
      const archiveBounds = await conversations
        .getByRole('button', { name: 'Archive Say hello.', exact: true })
        .boundingBox();
      expect(rowBounds && spinnerBounds && archiveBounds).toBeTruthy();
      if (rowBounds && spinnerBounds && archiveBounds) {
        expect(spinnerBounds.x).toBeGreaterThan(rowBounds.x + rowBounds.width / 2);
        expect(spinnerBounds.y).toBeGreaterThan(rowBounds.y + rowBounds.height / 2);
        expect(spinnerBounds.y).toBeGreaterThanOrEqual(archiveBounds.y + archiveBounds.height - 1);
      }
      await expect(atlas.locator('.agent-activity > span')).toHaveCount(4);
      const badge = atlas.locator('.agent-activity');
      await expect(badge).toBeVisible();
      const bounds = await badge.boundingBox();
      expect(bounds?.width).toBe(bounds?.height);
      await lyra.click();
      await expect(
        window
          .getByRole('complementary', { name: 'Conversation selector' })
          .getByRole('heading', { name: 'Lyra' }),
      ).toBeVisible();
      await expect(atlas).toHaveAccessibleDescription('Working on a conversation');
      await expect(lyra.locator('.agent-activity')).toHaveCount(0);
      await atlas.click();
      await original.click();
      await expect(conversationSpinner).toBeVisible();
      await repliedChat.click();
      await expect(thinking).toBeVisible();
      await lyra.click();
      expect(await turn.evaluate(({ observed }) => observed.deadline)).toBeNull();
      releaseReply?.();
      await expect(atlas.locator('.agent-activity')).toHaveCount(0, { timeout: 25_000 });
      await atlas.click();
      await expect(repliedChat.locator('.conversation-spinner')).toHaveCount(0);
      await expect(window.getByText('Hello from local Letta.', { exact: true })).toBeVisible({
        timeout: 25_000,
      });
      expect(downstreamRequest).toContain(`"model":"${alternateModel}"`);
      expect(downstreamRequest).toContain('Violet attachment fixture.');
      expect(downstreamRequest).toContain('Violet dropped file fixture.');
      expect(downstreamRequest).toContain('Attachment: pasted-image.png');
      const sentIds = await turn.evaluate((probe) => {
        probe.stopObserving();
        return probe.observed.sentIds;
      });
      expect(sentIds).toEqual([expect.any(String)]);
      expect(downstreamRequest.match(/Say hello\./g)).toHaveLength(1);
      await expect(window.getByRole('article').getByText('Say hello.')).toHaveCount(1);
      await expect(window.getByText('Timed out waiting for app-server turn')).toHaveCount(0);
      await expect(window.getByRole('button', { name: 'Stop response' })).toHaveCount(0);
      await expect(thinking).toHaveCount(0);
      await expect(window.getByRole('meter', { name: 'Subscription remaining' })).toHaveCount(0);
      await window.reload();
      await lyra.click();
      await expect(window.getByRole('textbox', { name: 'Message Lyra' })).toBeEnabled();
      await modelButton.click();
      await expect(defaultPin).toHaveAttribute('aria-pressed', 'false');
      await window.keyboard.press('Escape');
      await atlas.click();
      await newChat.click();
      await expect(window.getByRole('heading', { name: 'New chat', exact: true })).toBeVisible();
      await expect(window.getByRole('article').getByText('Say hello.')).toHaveCount(0);
      await modelButton.click();
      await expect(modelOptions.first()).toContainText('violet-alternate');
      await expect(modelOptions.first()).toHaveAttribute('aria-pressed', 'true');
      await expect(defaultPin).toHaveAttribute('aria-pressed', 'true');
      await defaultPin.click();
      await expect(defaultPin).toHaveAttribute('aria-pressed', 'false');
      await expect(modelOptions.first()).toHaveAttribute('aria-pressed', 'true');
      await window.keyboard.press('Escape');
      await original.click();
      await newChat.click();
      await expect(window.getByRole('heading', { name: 'New chat', exact: true })).toBeVisible();
      await modelButton.click();
      await expect(modelOptions.first()).toContainText('violet-fixture');
      await expect(modelOptions.first()).toHaveAttribute('aria-pressed', 'true');
      await window.keyboard.press('Escape');
      await original.click();
      await expect(repliedChat).toHaveCount(1);
      await expect(repliedChat.locator('time')).toHaveText('Just now');
      await repliedChat.click();
      await expect(window.getByRole('article').getByText('Say hello.')).toBeVisible();
      await expect(window.getByText('Hello from local Letta.', { exact: true })).toBeVisible();
      await expect(sentPreview).toBeVisible();
      await expect
        .poll(() =>
          sentPreview.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth),
        )
        .toBeGreaterThan(0);
      await test.info().attach('Sent image thumbnail', {
        body: await window.screenshot(),
        contentType: 'image/png',
      });
      await sentPreview.press('Enter');
      await expect(sentDialog).toBeVisible();
      await test.info().attach('Expanded sent image', {
        body: await window.screenshot(),
        contentType: 'image/png',
      });
      await sentDialog.getByRole('button', { name: 'Close image preview' }).click();
      await expect(sentDialog).toBeHidden();
      await original.hover();
      await conversations.getByRole('button', { name: 'Pin Trip notes', exact: true }).click();
      await expect(original).toHaveAccessibleDescription(/^Pinned/);
      await expect(conversations.getByRole('heading').first()).toHaveText('Pinned');
      await expect(
        conversations
          .getByRole('list', { name: 'Pinned' })
          .getByRole('button', { name: 'Trip notes', exact: true }),
      ).toBeVisible();
      await expect(
        conversations
          .getByRole('list', { name: 'Recent' })
          .getByRole('button', { name: 'Say hello.', exact: true }),
      ).toBeVisible();

      await window.getByRole('button', { name: 'Create an agent' }).click();
      const dialog = window.getByRole('dialog', { name: 'Create an agent' });
      const image = await window.evaluate(() => {
        const canvas = document.createElement('canvas');
        canvas.width = 12;
        canvas.height = 8;
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Canvas unavailable.');
        context.fillStyle = '#8e51d2';
        context.fillRect(0, 0, 12, 8);
        return canvas.toDataURL('image/png').slice('data:image/png;base64,'.length);
      });
      const [filePicker] = await Promise.all([
        window.waitForEvent('filechooser'),
        dialog.getByRole('button', { name: 'Choose profile picture' }).click(),
      ]);
      await filePicker.setFiles({
        name: 'agent.png',
        mimeType: 'image/png',
        buffer: Buffer.from(image, 'base64'),
      });
      await expect(dialog.getByRole('button', { name: 'Change profile picture' })).toBeVisible();
      await dialog.getByRole('textbox', { name: 'Agent name' }).fill('Cedar');
      await dialog.getByRole('button', { name: 'Create', exact: true }).click();
      await expect(dialog).toBeHidden({ timeout: 20_000 });
      const cedar = rail.getByRole('button', { name: 'Cedar', exact: true });
      const photo = cedar.locator('.avatar-art img');
      await expect(cedar).toHaveAttribute('aria-pressed', 'true');
      await expect(photo).toHaveJSProperty('naturalWidth', 128);
      await window.reload();
      await expect(photo).toHaveJSProperty('naturalWidth', 128, { timeout: 20_000 });
      await atlas.click();
      await expect(
        conversations.getByRole('button', { name: 'Say hello.', exact: true }),
      ).toBeVisible();
      await expect(original).toHaveAccessibleDescription(/^Pinned/);
      await original.click();
      await expect(window.getByRole('heading', { name: 'Trip notes', exact: true })).toBeVisible();
      await original.click({ button: 'right' });
      await contextMenu.choose('Rename conversation');
      const rename = window.getByRole('dialog', { name: 'Rename conversation' });
      const title = rename.getByRole('textbox', { name: 'Conversation title' });
      await expect(title).toHaveValue('Trip notes');
      await title.fill('   ');
      await expect(rename.getByRole('button', { name: 'Rename', exact: true })).toBeDisabled();
      await title.fill('  Travel plans  ');
      await rename.getByRole('button', { name: 'Rename', exact: true }).click();
      await expect(rename).toBeHidden();
      const renamed = conversations.getByRole('button', { name: 'Travel plans', exact: true });
      await expect(renamed).toHaveAccessibleDescription(/^Pinned/);
      await expect(
        window.getByRole('heading', { name: 'Travel plans', exact: true }),
      ).toBeVisible();
      await window.reload();
      await atlas.click();
      await expect(renamed).toBeVisible();
      await renamed.hover();
      const archive = conversations.getByRole('button', {
        name: 'Archive Travel plans',
        exact: true,
      });
      const cancelArchive = conversations.getByRole('button', {
        name: 'Cancel archive Travel plans',
        exact: true,
      });
      const confirmArchive = conversations.getByRole('button', {
        name: 'Confirm archive Travel plans',
        exact: true,
      });
      await archive.click();
      await expect(renamed).toBeVisible();
      await expect(confirmArchive).toBeVisible();
      await expect(cancelArchive).toBeFocused();
      await cancelArchive.click();
      await expect(confirmArchive).toHaveCount(0);
      await expect(renamed).toBeVisible();
      await archive.press('Enter');
      await cancelArchive.press('Shift+Tab');
      await expect(confirmArchive).toBeFocused();
      await confirmArchive.press('Escape');
      await expect(archive).toBeFocused();
      await expect(confirmArchive).toHaveCount(0);
      await archive.click();
      await renamed.click();
      await expect(confirmArchive).toHaveCount(0);
      await archive.click();
      await confirmArchive.click();
      await expect(renamed).toHaveCount(0);
      await expect(window.getByRole('heading', { name: 'Travel plans', exact: true })).toHaveCount(
        0,
      );
      await window.reload();
      await atlas.click();
      await expect(repliedChat).toBeVisible();
      await expect(renamed).toHaveCount(0);
      await expect(
        conversations.getByRole('button', { name: 'New chat', exact: true }),
      ).toHaveCount(0);
      await test.step('Queue and unqueue messages in local chat', async () => {
        const queueProbe = await desktop.evaluateHandle(({ app }) => {
          const { createRequire } = process.getBuiltinModule('node:module');
          const load = createRequire(`${app.getAppPath()}/package.json`);
          const { LettaAgentClient } = load(
            '@letta-ai/letta-agent-sdk',
          ) as typeof import('@letta-ai/letta-agent-sdk');
          // eslint-disable-next-line @typescript-eslint/unbound-method -- Forward the live client with call().
          const resumeSession = LettaAgentClient.prototype.resumeSession;
          const removed: Array<{ itemId: string; removed: boolean }> = [];
          LettaAgentClient.prototype.resumeSession = function (...args) {
            const session = resumeSession.call(this, ...args);
            const removeQueuedMessage = session.removeQueuedMessage.bind(session);
            session.removeQueuedMessage = async (itemId) => {
              const result = await removeQueuedMessage(itemId);
              removed.push(result);
              return result;
            };
            return session;
          };
          return {
            removed,
            restore() {
              LettaAgentClient.prototype.resumeSession = resumeSession;
            },
          };
        });
        try {
          await repliedChat.click();
          await composer.fill('Start local queue turn');
          await composer.press('Enter');
          await expect(window.getByRole('button', { name: 'Stop response' })).toBeVisible();
          await queueTurnArrived;
          await composer.fill('Drop this local item');
          await composer.press('Enter');
          await composer.fill('Keep this local item');
          await window.getByRole('button', { name: 'Queue message' }).click();
          const localQueue = window.getByRole('list', { name: 'Queued messages' });
          await expect(localQueue).toBeVisible();
          await expect(localQueue.getByRole('listitem')).toHaveCount(2);
          await expect(localQueue.getByText('Drop this local item', { exact: true })).toBeVisible();
          await expect(localQueue.getByText('Keep this local item', { exact: true })).toBeVisible();
          const [localQueueBox, localComposerBox] = await Promise.all([
            localQueue.boundingBox(),
            window.locator('.composer').boundingBox(),
          ]);
          expect(localQueueBox!.y + localQueueBox!.height).toBeLessThan(localComposerBox!.y);
          await localQueue
            .getByRole('button', { name: 'Remove queued message: Drop this local item' })
            .click();
          await expect(localQueue.getByRole('listitem')).toHaveCount(1);
          await expect(localQueue.getByText('Drop this local item')).toHaveCount(0);
          await expect
            .poll(() => queueProbe.evaluate(({ removed }) => removed))
            .toEqual([{ itemId: expect.any(String), removed: true }]);
          releaseQueueTurn?.();
          await expect(window.getByText('First local turn complete.', { exact: true })).toBeVisible(
            {
              timeout: 25_000,
            },
          );
          await expect(
            window.getByText('Second local queued turn complete.', { exact: true }),
          ).toBeVisible({ timeout: 25_000 });
          await expect(window.getByRole('button', { name: 'Stop response' })).toHaveCount(0, {
            timeout: 25_000,
          });
          await expect(localQueue).toHaveCount(0);
          await expect(
            window.getByRole('article').getByText('Start local queue turn', { exact: true }),
          ).toHaveCount(1);
          await expect(window.getByText('Keep this local item', { exact: true })).toBeVisible();
          expect(downstreamRequest).not.toContain('Drop this local item');
        } finally {
          await queueProbe.evaluate((probe) => probe.restore());
        }
      });
      await test.step('Send and reopen the agent’s Main Chat', async () => {
        const main = conversations.getByRole('button', { name: 'Main Chat', exact: true });
        await main.click();
        await expect(window.getByRole('heading', { name: 'Main Chat', exact: true })).toBeVisible();
        await composer.fill('Say hello in Main Chat.');
        await composer.press('Enter');
        await expect(window.getByText('Hello from local Letta.', { exact: true })).toBeVisible({
          timeout: 25_000,
        });
        await expect(window.getByRole('button', { name: 'Stop response' })).toHaveCount(0, {
          timeout: 25_000,
        });
        await expect(main.locator('time')).toHaveText('Just now');
        await repliedChat.click();
        await expect(window.getByText('Say hello in Main Chat.', { exact: true })).toHaveCount(0);
        await main.click();
        await expect(window.getByText('Say hello in Main Chat.', { exact: true })).toBeVisible();
        await main.click({ button: 'right' });
        await expect
          .poll(contextMenu.labels)
          .toEqual(['Hide Main Chat', 'Save conversation debug dump…']);
        await contextMenu.choose('Hide Main Chat');
        await expect(main).toHaveCount(0);
        await lyra.click();
        await expect(main).toBeVisible();
        await atlas.click();
        await expect(repliedChat).toBeVisible();
        await expect(main).toHaveCount(0);
      });
      await test.step('Create a sidebar project, run a project chat, pin/unpin, and switch sidebar display', async () => {
        const projectDir = join(profile, 'violet-project');
        await mkdir(projectDir, { recursive: true });
        const resolvedProjectDir = await realpath(projectDir);
        await desktop.evaluate(({ dialog }, directory) => {
          dialog.showOpenDialog = () =>
            Promise.resolve({ canceled: false, filePaths: [directory] });
        }, resolvedProjectDir);

        const projectsSection = conversations.locator('.sidebar-projects');
        await expect(projectsSection).toBeVisible();
        await projectsSection.locator('.sidebar-section-header').hover();
        await projectsSection.getByRole('button', { name: 'Create project', exact: true }).click();

        const createProject = window.getByRole('dialog', { name: 'Create project' });
        await expect(createProject.getByLabel('Device')).toBeDisabled();
        await expect(createProject.getByLabel('Device')).toHaveValue('current');
        await createProject.getByRole('button', { name: 'Repository' }).click();
        await expect(createProject.getByLabel('Name')).toHaveValue('violet-project');
        await createProject.getByLabel('Name').fill('Violet App');
        await createProject.getByRole('button', { name: 'Create', exact: true }).click();
        await expect(createProject).toBeHidden();

        const projectToggle = projectsSection.getByRole('button', {
          name: 'Violet App',
          exact: true,
        });
        await expect(projectToggle).toBeVisible();
        await expect(projectToggle).toHaveAttribute('aria-expanded', 'true');
        await projectToggle.hover();
        await projectsSection
          .getByRole('button', { name: 'New chat in Violet App', exact: true })
          .click();
        await expect(
          window.getByRole('button', { name: `Change working directory: ${resolvedProjectDir}` }),
        ).toBeVisible();

        await composer.fill('Hello from project chat.');
        await composer.press('Enter');
        await expect(window.getByText('Hello from local Letta.', { exact: true })).toBeVisible({
          timeout: 25_000,
        });
        await expect(window.getByRole('button', { name: 'Stop response' })).toHaveCount(0, {
          timeout: 25_000,
        });

        const projectChatList = conversations.getByRole('list', {
          name: 'Violet App conversations',
        });
        const recentChatList = conversations.getByRole('list', { name: 'Recent' });
        const pinnedChatList = conversations.getByRole('list', { name: 'Pinned' });
        const projectChatInProject = projectChatList.getByRole('button', {
          name: 'Hello from project chat.',
          exact: true,
        });
        const projectChatInRecent = recentChatList.getByRole('button', {
          name: 'Hello from project chat.',
          exact: true,
        });
        await expect(projectChatInProject).toBeVisible();
        await expect(projectChatInRecent).toBeVisible();

        await projectChatInProject.hover();
        await projectChatList
          .getByRole('button', { name: 'Pin Hello from project chat.', exact: true })
          .click();
        await expect(
          pinnedChatList.getByRole('button', { name: 'Hello from project chat.', exact: true }),
        ).toBeVisible();
        await expect(projectChatInProject).toHaveCount(0);
        await expect(projectChatInRecent).toHaveCount(0);

        await pinnedChatList
          .getByRole('button', { name: 'Hello from project chat.', exact: true })
          .hover();
        await pinnedChatList
          .getByRole('button', { name: 'Unpin Hello from project chat.', exact: true })
          .click();
        await expect(projectChatInProject).toBeVisible();
        await expect(projectChatInRecent).toBeVisible();

        await window.reload();
        await atlas.click();
        await expect(projectChatInProject).toBeVisible({ timeout: 20_000 });
        await expect(projectChatInRecent).toBeVisible();

        await projectToggle.click();
        await expect(projectToggle).toHaveAttribute('aria-expanded', 'false');
        await expect(projectChatInProject).toHaveCount(0);
        await expect(projectChatInRecent).toBeVisible();
        await projectToggle.click();
        await expect(projectChatInProject).toBeVisible();

        await projectsSection.locator('.sidebar-section-header').hover();
        await projectsSection
          .getByRole('button', { name: 'Projects options', exact: true })
          .click();
        await contextMenu.choose('Sidebar display', 'Single view');
        await expect(projectsSection).toHaveCount(0);
        await expect(projectChatInRecent).toBeVisible();

        await conversations.locator('.sidebar-recent-header').hover();
        await conversations
          .getByRole('button', { name: 'Sidebar display options', exact: true })
          .click();
        await contextMenu.choose('Sidebar display', 'Projects');
        await expect(projectsSection).toBeVisible();
        await expect(projectChatInProject).toBeVisible();

        await projectToggle.hover();
        await projectsSection
          .getByRole('button', { name: 'Project options for Violet App', exact: true })
          .click();
        await contextMenu.choose('Rename project');
        const renameProject = window.getByRole('dialog', { name: 'Rename project' });
        await renameProject.getByLabel('Project name').fill('Violet Desktop');
        await renameProject.getByRole('button', { name: 'Rename', exact: true }).click();
        await expect(renameProject).toBeHidden();
        const renamedProjectToggle = projectsSection.getByRole('button', {
          name: 'Violet Desktop',
          exact: true,
        });
        await expect(renamedProjectToggle).toBeVisible();

        await renamedProjectToggle.hover();
        await projectsSection
          .getByRole('button', { name: 'Project options for Violet Desktop', exact: true })
          .click();
        await contextMenu.choose('Delete project');
        await expect(renamedProjectToggle).toHaveCount(0);
        await expect(projectChatInRecent).toBeVisible();
      });
      await window.getByRole('button', { name: 'Settings', exact: true }).click();
      await providersTab.click();
      await providerActions.click();
      await window.getByRole('button', { name: 'Disconnect', exact: true }).click();
      await disconnect.getByRole('button', { name: 'Disconnect', exact: true }).click();
      await expect(disconnect).toBeHidden();
      await expect(providerActions).toHaveCount(0);
      await modelsTab.click();
      await expect(connected.getByText(`ollama/${alternateModel}`, { exact: true })).toBeVisible();
      await expect(connected.getByText(providerModel)).toHaveCount(0);
    } finally {
      await desktop.close();
    }
  } finally {
    releaseReply?.();
    releaseQueueTurn?.();
    server.closeAllConnections();
    server.close();
  }
});
