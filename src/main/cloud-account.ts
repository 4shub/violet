import { app, safeStorage } from 'electron';
import { createHash, randomUUID } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  isConnectionType,
  type CloudAccountStatus,
  type ConnectionType,
  type Environment,
} from '../shared/chat';
import { validateCloudKey } from './cloud-runtime';

interface CloudAccount {
  connectionType: ConnectionType;
  preferredEnvironment: Environment;
  encryptedApiKey?: string;
  needsOnboarding?: true;
}

let writes: Promise<unknown> = Promise.resolve();

function accountPath() {
  return join(app.getPath('userData'), 'cloud-account.json');
}

async function readAccount(): Promise<CloudAccount> {
  try {
    const account = JSON.parse(await readFile(accountPath(), 'utf8')) as
      (Partial<CloudAccount> & { enabled?: boolean }) | null;
    // The old toggle allowed key management alongside the local connection.
    const connectionType =
      account?.connectionType ??
      (typeof account?.enabled === 'boolean' ? (account.enabled ? 'Both' : 'Local') : undefined);
    if (
      !account ||
      !isConnectionType(connectionType) ||
      (account.encryptedApiKey !== undefined && typeof account.encryptedApiKey !== 'string')
    ) {
      throw new Error('Invalid Cloud Account settings.');
    }
    return {
      connectionType,
      preferredEnvironment:
        connectionType === 'Cloud' ||
        (connectionType === 'Both' && account.preferredEnvironment === 'cloud')
          ? 'cloud'
          : 'local',
      encryptedApiKey: account.encryptedApiKey,
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { connectionType: 'Local', preferredEnvironment: 'local', needsOnboarding: true };
    }
    throw new Error('Couldn’t read general settings.', { cause: error });
  }
}

function status(account: CloudAccount): CloudAccountStatus {
  const { connectionType, preferredEnvironment, encryptedApiKey, needsOnboarding } = account;
  const workspaceId = encryptedApiKey && createHash('sha256').update(encryptedApiKey).digest('hex');
  return {
    connectionType,
    preferredEnvironment,
    hasApiKey: Boolean(encryptedApiKey),
    workspaceId,
    needsOnboarding,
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
  if (
    account.connectionType === 'Local' ||
    !account.encryptedApiKey ||
    status(account).workspaceId !== workspaceId
  ) {
    throw new Error('Open the Cloud workspace with a current Letta API key.');
  }
  try {
    return (await safeStorage.decryptStringAsync(Buffer.from(account.encryptedApiKey, 'base64')))
      .result;
  } catch {
    throw new Error('Couldn’t unlock the Letta API key. Update it in General Settings.');
  }
}

export async function getCloudAccount() {
  return status(await readAccount());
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
        account.encryptedApiKey = await encryptCloudKey(change.apiKey);
        account.preferredEnvironment = 'cloud';
      }
    } else if (change && typeof change === 'object' && 'apiKey' in change) {
      if (account.connectionType === 'Local') throw new Error('Choose Cloud or Both first.');
      if (change.apiKey === null) {
        delete account.encryptedApiKey;
        if (account.connectionType === 'Both') account.preferredEnvironment = 'local';
      } else {
        account.encryptedApiKey = await encryptCloudKey(change.apiKey);
        if ('selectCloud' in change && change.selectCloud === true) {
          account.preferredEnvironment = 'cloud';
        }
      }
    } else if (
      change &&
      typeof change === 'object' &&
      'preferredEnvironment' in change &&
      (change.preferredEnvironment === 'local' || change.preferredEnvironment === 'cloud')
    ) {
      if (account.connectionType !== 'Both') throw new Error('Choose Both to switch workspaces.');
      if (change.preferredEnvironment === 'cloud' && !account.encryptedApiKey) {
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
