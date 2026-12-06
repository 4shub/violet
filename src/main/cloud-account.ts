import { app, safeStorage } from 'electron';
import { createHash, randomUUID } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  cloudApiKeyNameLimit,
  cloudApiKeyProfileLimit,
  isConnectionType,
  type CloudAccountStatus,
  type ConnectionType,
  type Environment,
} from '../shared/chat';
import { validateCloudKey } from './cloud-runtime';

interface StoredKey {
  name: string;
  encryptedApiKey: string;
}

interface CloudAccount {
  connectionType: ConnectionType;
  preferredEnvironment: Environment;
  apiKeys: StoredKey[];
  workspaceId?: string;
  multipleApiKeys?: boolean;
  needsOnboarding?: true;
}

let writes: Promise<unknown> = Promise.resolve();

function accountPath() {
  return join(app.getPath('userData'), 'cloud-account.json');
}

function keyWorkspaceId(key: StoredKey) {
  return createHash('sha256').update(key.encryptedApiKey).digest('hex');
}

async function readAccount(): Promise<CloudAccount> {
  try {
    const account = JSON.parse(await readFile(accountPath(), 'utf8')) as
      (Partial<CloudAccount> & { enabled?: boolean; encryptedApiKey?: string }) | null;
    // The old toggle allowed key management alongside the local connection.
    const connectionType =
      account?.connectionType ??
      (typeof account?.enabled === 'boolean' ? (account.enabled ? 'Both' : 'Local') : undefined);
    if (
      !account ||
      !isConnectionType(connectionType) ||
      (account.encryptedApiKey !== undefined && typeof account.encryptedApiKey !== 'string') ||
      (account.apiKeys !== undefined &&
        (!Array.isArray(account.apiKeys) ||
          account.apiKeys.length > cloudApiKeyProfileLimit ||
          account.apiKeys.some(
            (key) =>
              !key || typeof key.name !== 'string' || typeof key.encryptedApiKey !== 'string',
          )))
    ) {
      throw new Error('Invalid Cloud Account settings.');
    }
    const legacyKey = account.encryptedApiKey
      ? { name: 'Cloud', encryptedApiKey: account.encryptedApiKey }
      : undefined;
    return {
      connectionType,
      preferredEnvironment:
        connectionType === 'Cloud' ||
        (connectionType === 'Both' && account.preferredEnvironment === 'cloud')
          ? 'cloud'
          : 'local',
      apiKeys: account.apiKeys ?? (legacyKey ? [legacyKey] : []),
      workspaceId: account.apiKeys ? account.workspaceId : legacyKey && keyWorkspaceId(legacyKey),
      multipleApiKeys: account.multipleApiKeys === true,
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return {
        connectionType: 'Local',
        preferredEnvironment: 'local',
        apiKeys: [],
        needsOnboarding: true,
      };
    }
    throw new Error('Couldn’t read general settings.', { cause: error });
  }
}

function status(account: CloudAccount): CloudAccountStatus {
  const { connectionType, preferredEnvironment, needsOnboarding, workspaceId, multipleApiKeys } =
    account;
  return {
    connectionType,
    preferredEnvironment,
    hasApiKey: Boolean(workspaceId),
    workspaceId,
    needsOnboarding,
    multipleApiKeys,
    apiKeys: account.apiKeys.map((key) => ({ workspaceId: keyWorkspaceId(key), name: key.name })),
  };
}

async function encryptCloudKey(value: unknown) {
  const key = typeof value === 'string' ? value.trim() : '';
  if (!key || key.length > 4096) throw new Error('Enter a valid API key.');
  await validateCloudKey(key);
  try {
    if (!(await safeStorage.isAsyncEncryptionAvailable())) throw new Error();
    return (await safeStorage.encryptStringAsync(key)).toString('base64');
  } catch {
    throw new Error('Secure storage is unavailable. The API key was not saved.');
  }
}

export async function getCloudCredential(workspaceId: unknown) {
  const account = await readAccount();
  const key =
    account.workspaceId === workspaceId &&
    account.apiKeys.find((key) => keyWorkspaceId(key) === workspaceId);
  if (account.connectionType === 'Local' || !key) {
    throw new Error('Open the Cloud workspace with a current Letta API key.');
  }
  try {
    return (await safeStorage.decryptStringAsync(Buffer.from(key.encryptedApiKey, 'base64')))
      .result;
  } catch {
    throw new Error('Couldn’t unlock the Letta API key. Update it in General Settings.');
  }
}

export async function getCloudAccount() {
  return status(await readAccount());
}

async function replaceActiveKey(account: CloudAccount, value: unknown) {
  const previous = account.apiKeys.find((key) => keyWorkspaceId(key) === account.workspaceId);
  if (value === null) {
    account.apiKeys = account.apiKeys.filter((key) => key !== previous);
    delete account.workspaceId;
    if (account.connectionType === 'Both') account.preferredEnvironment = 'local';
    return;
  }
  const key = {
    name: previous?.name ?? 'Cloud',
    encryptedApiKey: await encryptCloudKey(value),
  };
  const workspaceId = keyWorkspaceId(key);
  if (account.apiKeys.some((key) => key !== previous && keyWorkspaceId(key) === workspaceId)) {
    throw new Error('This API key is already saved under another name.');
  }
  account.apiKeys = previous
    ? account.apiKeys.map((entry) => (entry === previous ? key : entry))
    : [...account.apiKeys, key];
  account.workspaceId = workspaceId;
}

async function updateProfiles(account: CloudAccount, input: unknown) {
  if (!Array.isArray(input) || input.length > cloudApiKeyProfileLimit) {
    throw new Error('Invalid API key list.');
  }
  const saved = new Map(account.apiKeys.map((key) => [keyWorkspaceId(key), key]));
  const names = new Set<string>();
  const usedIds = new Set<string>();
  const rows = (input as unknown[]).map((row) => {
    if (!row || typeof row !== 'object' || !('name' in row) || typeof row.name !== 'string') {
      throw new Error('Enter a name for each API key.');
    }
    const name = row.name.trim();
    if (!name || name.length > cloudApiKeyNameLimit) {
      throw new Error('Enter a valid name for each API key.');
    }
    const normalizedName = name.toLowerCase();
    if (names.has(normalizedName)) throw new Error('Give each API key a different name.');
    names.add(normalizedName);
    let previous: StoredKey | undefined;
    if ('workspaceId' in row && row.workspaceId !== undefined) {
      if (typeof row.workspaceId !== 'string' || usedIds.has(row.workspaceId)) {
        throw new Error('Invalid saved API key.');
      }
      previous = saved.get(row.workspaceId);
      if (!previous) throw new Error('The saved API keys changed. Reopen this dialog.');
      usedIds.add(row.workspaceId);
    }
    return { name, previous, apiKey: 'apiKey' in row ? row.apiKey : undefined };
  });

  let activeKey: StoredKey | undefined;
  const keys: StoredKey[] = [];
  for (const { name, previous, apiKey } of rows) {
    const key = {
      name,
      encryptedApiKey:
        apiKey === undefined && previous ? previous.encryptedApiKey : await encryptCloudKey(apiKey),
    };
    if (previous && keyWorkspaceId(previous) === account.workspaceId) activeKey = key;
    keys.push(key);
  }
  if (new Set(keys.map(keyWorkspaceId)).size !== keys.length) {
    throw new Error('This API key is already saved under another name.');
  }
  account.apiKeys = keys;
  activeKey ??= keys[0];
  account.workspaceId = activeKey && keyWorkspaceId(activeKey);
  if (!activeKey && account.connectionType === 'Both') account.preferredEnvironment = 'local';
}

export function updateCloudAccount(change: unknown) {
  const result = writes.then(async () => {
    const account = await readAccount();
    if (
      change &&
      typeof change === 'object' &&
      'connectionType' in change &&
      isConnectionType(change.connectionType)
    ) {
      account.connectionType = change.connectionType;
      if (change.connectionType !== 'Both') {
        account.preferredEnvironment = change.connectionType === 'Cloud' ? 'cloud' : 'local';
      }
      if ('apiKey' in change) {
        if (change.connectionType === 'Local') throw new Error('Choose Cloud or Both first.');
        await replaceActiveKey(account, change.apiKey);
        account.preferredEnvironment = 'cloud';
      }
    } else if (change && typeof change === 'object' && 'multipleApiKeys' in change) {
      if (account.connectionType === 'Local') throw new Error('Choose Cloud or Both first.');
      if (change.multipleApiKeys === true && 'apiKeys' in change) {
        await updateProfiles(account, change.apiKeys);
        account.multipleApiKeys = true;
        if (account.workspaceId && 'selectCloud' in change && change.selectCloud === true) {
          account.preferredEnvironment = 'cloud';
        }
      } else if (change.multipleApiKeys === false) {
        if ('apiKey' in change && change.apiKey !== undefined) {
          if (typeof change.apiKey !== 'string') throw new Error('Enter a valid API key.');
          await replaceActiveKey(account, change.apiKey);
        }
        account.multipleApiKeys = false;
      } else {
        throw new Error('Invalid API key mode.');
      }
    } else if (change && typeof change === 'object' && 'selectWorkspaceId' in change) {
      const workspaceId = change.selectWorkspaceId;
      if (
        account.connectionType === 'Local' ||
        !account.multipleApiKeys ||
        typeof workspaceId !== 'string' ||
        !account.apiKeys.some((key) => keyWorkspaceId(key) === workspaceId)
      ) {
        throw new Error('Choose a saved Cloud workspace.');
      }
      account.workspaceId = workspaceId;
      account.preferredEnvironment = 'cloud';
    } else if (change && typeof change === 'object' && 'apiKey' in change) {
      if (account.connectionType === 'Local') throw new Error('Choose Cloud or Both first.');
      await replaceActiveKey(account, change.apiKey);
      if (account.workspaceId && 'selectCloud' in change && change.selectCloud === true) {
        account.preferredEnvironment = 'cloud';
      }
    } else if (
      change &&
      typeof change === 'object' &&
      'preferredEnvironment' in change &&
      (change.preferredEnvironment === 'local' || change.preferredEnvironment === 'cloud')
    ) {
      if (account.connectionType !== 'Both') throw new Error('Choose Both to switch workspaces.');
      if (change.preferredEnvironment === 'cloud' && !account.workspaceId) {
        throw new Error('Add a Letta API key to open the Cloud workspace.');
      }
      account.preferredEnvironment = change.preferredEnvironment;
    } else {
      throw new Error('Invalid Cloud Account update.');
    }

    delete account.needsOnboarding;
    const pending = `${accountPath()}.${randomUUID()}.tmp`;
    try {
      await writeFile(pending, JSON.stringify(account), { flag: 'wx', mode: 0o600 });
      await rename(pending, accountPath());
    } finally {
      await rm(pending, { force: true });
    }
    return status(account);
  });
  writes = result.catch(() => undefined);
  return result;
}
