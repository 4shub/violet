import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { _electron as electron, expect, test as base } from '@playwright/test';

const runFile = promisify(execFile);
const model = 'violet-fixture:latest';

const test = base.extend<{ profile: string }>({
  // eslint-disable-next-line no-empty-pattern -- Playwright requires destructured fixture dependencies.
  profile: async ({}, use) => {
    const profile = await mkdtemp(join(tmpdir(), 'violet-e2e-'));
    try {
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

test('starts bundled Letta with an isolated renderer and a fresh profile', async ({ profile }) => {
  const desktop = await launch(profile);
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
  } finally {
    await desktop.close();
  }
});

test('switches agents, creates a chat, and keeps the streamed reply in history', async ({
  profile,
}) => {
  test.setTimeout(120_000);
  const alternateModel = 'violet-alternate:latest';
  const providerModel = 'violet-provider-fixture';
  const providerKey = 'violet-test-key';
  let releaseReply: (() => void) | undefined;
  const replyGate = new Promise<void>((resolve) => {
    releaseReply = resolve;
  });
  let downstreamRequest = '';
  const server = createServer((request, response) => {
    if (request.url === '/v1/chat/completions') {
      request.setEncoding('utf8');
      request.on('data', (chunk: string) => {
        downstreamRequest += chunk;
      });
      response.writeHead(200, { 'Content-Type': 'text/event-stream' });
      response.flushHeaders();
      void replyGate.then(() => {
        if (response.destroyed) return;
        for (const [delta, finish_reason] of [
          [{ role: 'assistant', content: 'Hello from ' }, null],
          [{ content: 'local Letta.' }, null],
          [{}, 'stop'],
        ]) {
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

    await runFile(
      process.execPath,
      [
        '--input-type=module',
        '--eval',
        `
        import { LettaAgentClient } from '@letta-ai/letta-agent-sdk';
        await using client = new LettaAgentClient({ backend: 'local', appServer: { pinGlobalAgent: false } });
        const agentId = await client.createAgent({ name: 'Atlas', model: 'ollama/${model}' });
        await client.conversations.create({ agentId, summary: 'Trip notes' });
        await client.createAgent({ name: 'Lyra', model: 'ollama/${model}' });
      `,
      ],
      { env, timeout: 60_000 },
    );

    const desktop = await launch(profile, env);
    try {
      const window = await desktop.firstWindow();
      const rail = window.getByRole('navigation', { name: 'Agents' });
      const atlas = rail.getByRole('button', { name: 'Atlas' });
      const lyra = rail.getByRole('button', { name: 'Lyra' });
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
        .getByRole('button', { name: 'Trip notes' })
        .click();
      await expect(schedules).toBeHidden();

      await window.getByRole('button', { name: 'Settings', exact: true }).click();
      const modelTabs = window.getByRole('tablist', { name: 'Model settings' });
      const modelsTab = modelTabs.getByRole('tab', { name: 'Models', exact: true });
      const providersTab = modelTabs.getByRole('tab', { name: 'Providers', exact: true });
      const connected = window.getByRole('list', { name: 'Connected models' });
      await expect(modelsTab).toHaveAttribute('aria-selected', 'true');
      await expect(window.getByRole('button', { name: 'Connect provider' })).toBeVisible();
      await expect(connected.getByText(`ollama/${alternateModel}`, { exact: true })).toBeVisible();
      await expect(connected.getByText(providerModel)).toHaveCount(0);
      await modelsTab.press('ArrowRight');
      await expect(providersTab).toBeFocused();
      await window.getByRole('button', { name: 'Connect provider' }).click();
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
      const connectedProviders = window.getByRole('list', { name: 'Connected providers' });
      const providerActions = connectedProviders.getByRole('button', {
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
      await window.getByRole('button', { name: 'Connect provider' }).click();
      await providerSearch.fill('openai-compatible');
      await expect(compatible).toHaveAccessibleDescription('Connected');
      await compatible.click();
      await expect(providerDialog.getByText('Connected as openai-compatible.')).toBeVisible();
      await providerDialog.getByRole('button', { name: 'Back' }).click();
      await picker.getByRole('button', { name: 'Cancel' }).click();
      await atlas.click();

      const conversations = window.getByRole('navigation', { name: 'Conversations' });
      await expect(window.getByRole('heading', { name: 'Recent', exact: true })).toBeVisible();
      const original = conversations.getByRole('button', { name: 'Trip notes' });
      await expect(original.getByText('Never', { exact: true })).toBeVisible();
      await original.click();
      await expect(window.getByRole('heading', { name: 'Trip notes' })).toBeVisible();
      await window.getByRole('button', { name: 'New Chat', exact: true }).click();
      await expect(window.getByRole('heading', { name: 'New chat', exact: true })).toBeVisible();
      await window.getByRole('button', { name: 'Back', exact: true }).click();
      await expect(window.getByRole('heading', { name: 'Trip notes' })).toBeVisible();
      await window.getByRole('button', { name: 'Hide sidebars' }).click();
      await expect(rail).toBeHidden();
      await expect(window.getByRole('heading', { name: 'Trip notes' })).toBeVisible();
      await window.getByRole('button', { name: 'Forward', exact: true }).click();
      await expect(window.getByRole('heading', { name: 'New chat', exact: true })).toBeVisible();
      await window.getByRole('button', { name: 'Show sidebars' }).click();
      await expect(rail).toBeVisible();
      const composer = window.getByRole('textbox', { name: 'Message Atlas' });
      await expect(composer).toBeEnabled();
      await composer.fill('Unsent draft');
      const newChat = window.getByRole('button', { name: 'New Chat', exact: true });
      await newChat.click();
      await expect(newChat).toBeEnabled();
      await expect(composer).toHaveValue('Unsent draft');
      await expect(
        conversations.getByRole('button', { name: 'New chat', exact: true }),
      ).toHaveCount(0);
      await window.getByRole('button', { name: 'Choose model' }).click();
      const models = window.getByRole('group', { name: 'Available models' });
      await expect(models.getByRole('button', { name: /violet-provider-fixture/ })).toBeVisible();
      await models.getByRole('button', { name: /violet-alternate/ }).click({ timeout: 20_000 });
      await window.locator('.composer input[type="file"]').setInputFiles({
        name: 'notes.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('Violet attachment fixture.'),
      });
      await expect(window.getByRole('button', { name: 'Remove notes.txt' })).toBeVisible();
      await composer.fill('Say hello.');
      await composer.press('Enter');
      await expect(atlas.locator('.agent-activity > span')).toHaveCount(4);
      const badge = atlas.locator('.agent-activity');
      await expect(badge).toBeVisible();
      await expect(
        conversations.getByRole('button', { name: /^(New chat|Say hello\.)$/ }),
      ).toHaveCount(0);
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
      releaseReply?.();
      await expect(atlas.locator('.agent-activity')).toHaveCount(0, { timeout: 25_000 });
      await atlas.click();
      await expect(window.getByText('Hello from local Letta.', { exact: true })).toBeVisible({
        timeout: 25_000,
      });
      expect(downstreamRequest).toContain(`"model":"${alternateModel}"`);
      expect(downstreamRequest).toContain('Violet attachment fixture.');
      await expect(window.getByRole('button', { name: 'Stop response' })).toHaveCount(0);
      await expect(window.getByRole('meter', { name: 'Subscription remaining' })).toHaveCount(0);
      await newChat.click();
      await expect(window.getByRole('heading', { name: 'New chat', exact: true })).toBeVisible();
      await expect(window.getByRole('article').getByText('Say hello.')).toHaveCount(0);
      await original.click();
      const repliedChat = conversations.getByRole('button', { name: 'Say hello.', exact: true });
      await expect(repliedChat.locator('time')).toHaveText('Just now');
      await repliedChat.click();
      await expect(window.getByRole('article').getByText('Say hello.')).toBeVisible();
      await expect(window.getByText('Hello from local Letta.', { exact: true })).toBeVisible();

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
      await expect(
        conversations.getByRole('button', { name: 'New chat', exact: true }),
      ).toHaveCount(0);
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
    server.closeAllConnections();
    server.close();
  }
});
