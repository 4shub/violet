import { app } from 'electron';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';

function storageDirectory() {
  return join(app.getPath('userData'), 'conversation-directories');
}

function filename(key: string) {
  return createHash('sha256').update(key).digest('hex');
}

export async function getConversationDirectory(key: string) {
  try {
    const directory = await readFile(join(storageDirectory(), filename(key)), 'utf8');
    if (isAbsolute(directory)) return directory;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  return app.getPath('home');
}

export async function setConversationDirectory(key: string, directory: string) {
  const storage = storageDirectory();
  await mkdir(storage, { recursive: true, mode: 0o700 });
  const pending = join(storage, `${randomUUID()}.tmp`);
  try {
    await writeFile(pending, directory, { flag: 'wx', mode: 0o600 });
    await rename(pending, join(storage, filename(key)));
  } finally {
    await rm(pending, { force: true });
  }
}
