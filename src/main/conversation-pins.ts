import { app } from 'electron';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

function hash(id: string) {
  return createHash('sha256').update(id).digest('hex');
}

function directory(agentId: string) {
  return join(app.getPath('userData'), 'conversation-pins', hash(agentId));
}

export async function listConversationPins(agentId: string) {
  const dir = directory(agentId);
  const files = await readdir(dir).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  const entries = await Promise.all(
    files
      .filter((name) => /^[a-f0-9]{64}$/.test(name))
      .map(async (name) => {
        const id = await readFile(join(dir, name), 'utf8').catch((error: NodeJS.ErrnoException) => {
          if (error.code === 'ENOENT') return '';
          throw error;
        });
        return id && hash(id) === name ? [id] : [];
      }),
  );
  return new Set(entries.flat());
}

export async function setConversationPin(agentId: string, id: string, pinned: boolean) {
  const dir = directory(agentId);
  const file = join(dir, hash(id));
  if (!pinned) return rm(file, { force: true });
  await mkdir(dir, { recursive: true });
  const pending = join(dir, `${randomUUID()}.tmp`);
  try {
    await writeFile(pending, id, { flag: 'wx', mode: 0o600 });
    await rename(pending, file);
  } finally {
    await rm(pending, { force: true });
  }
}
