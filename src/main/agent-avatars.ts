import { app, nativeImage } from 'electron';
import type { AppServerClient } from '@letta-ai/letta-code/app-server-client';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const dataPrefix = 'data:image/png;base64,';
const maxDataLength = 256 * 1024;
const maxMemoryPictureLength = 2 * 1024 * 1024;
const pngHeader = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function directory() {
  return join(app.getPath('userData'), 'agent-avatars');
}

function avatarPath(id: string) {
  return join(directory(), createHash('sha256').update(id).digest('hex') + '.png');
}

function dataUrl(buffer: Buffer) {
  return dataPrefix + buffer.toString('base64');
}

export async function loadAgentAvatar(id: string) {
  try {
    return dataUrl(await readFile(avatarPath(id)));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
      console.error('Could not read agent picture', error);
    return undefined;
  }
}

export async function loadMemoryAvatar(client: AppServerClient, id: string) {
  const result = await client.request(
    'read_memory_file',
    { agent_id: id, path: 'profile.png', encoding: 'base64' },
    { timeoutMs: 2500, predicate: (message) => message.type === 'read_memory_file_response' },
  );
  if (
    !result.success ||
    result.encoding !== 'base64' ||
    !result.content ||
    result.content.length > maxMemoryPictureLength
  ) {
    return undefined;
  }
  const bytes = Buffer.from(result.content, 'base64');
  return bytes.subarray(0, 8).equals(pngHeader) ? dataUrl(bytes) : undefined;
}

export async function prepareAgentAvatar(value: unknown) {
  if (value === undefined) return undefined;
  if (
    typeof value !== 'string' ||
    value.length > maxDataLength ||
    !/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)
  ) {
    throw new Error('Choose a valid profile picture.');
  }

  const bytes = Buffer.from(value.slice(dataPrefix.length), 'base64');
  // Validate the PNG and its dimensions before passing it to the image decoder.
  if (
    bytes.length < 24 ||
    !bytes.subarray(0, 8).equals(pngHeader) ||
    bytes.toString('ascii', 12, 16) !== 'IHDR' ||
    bytes.readUInt32BE(16) !== 128 ||
    bytes.readUInt32BE(20) !== 128 ||
    nativeImage.createFromBuffer(bytes).isEmpty()
  ) {
    throw new Error('Choose a valid profile picture.');
  }

  await mkdir(directory(), { recursive: true });
  const pending = join(directory(), `${randomUUID()}.partial`);
  await writeFile(pending, bytes, { flag: 'wx', mode: 0o600 });
  return {
    async save(id: string) {
      await rename(pending, avatarPath(id));
      return dataUrl(bytes);
    },
    async cleanup() {
      await rm(pending, { force: true }).catch((error: unknown) =>
        console.error('Could not clean up pending agent picture', error),
      );
    },
  };
}
