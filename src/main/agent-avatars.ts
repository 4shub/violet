import { app, nativeImage } from 'electron';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const dataPrefix = 'data:image/png;base64,';
const maxDataLength = 256 * 1024;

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
  const pngHeader = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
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
