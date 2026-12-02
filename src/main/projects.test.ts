import { mkdtemp, mkdir, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { defaultProjectName } from '../shared/projects';
import { createProjectStore } from './projects';

const tempDirs: string[] = [];

async function makeTempDir() {
  const dir = await mkdtemp(join(tmpdir(), 'violet-projects-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length) {
    const dir = tempDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

describe('projects store', () => {
  it('creates, persists, renames, assigns conversations, and deletes projects per scope', async () => {
    const root = await makeTempDir();
    const repoA = join(root, 'repo-a');
    const repoB = join(root, 'repo-b');
    await mkdir(repoA);
    await mkdir(repoB);
    const store = createProjectStore(() => join(root, 'store'));

    expect(await store.listProjects('agent-1')).toEqual([]);

    const createdA = await store.createProject('agent-1', { name: '  Violet  ', directory: repoA });
    const createdB = await store.createProject('agent-1', { name: 'Docs', directory: repoB });

    expect(createdA.name).toBe('Violet');
    expect(createdA.device).toBe('current');
    expect(createdA.directory).toBe(await realpath(repoA));
    expect(await store.listProjects('agent-2')).toEqual([]);

    await store.setConversationProject('agent-1', 'conv-1', createdA.id);
    await store.setConversationProject('agent-1', 'conv-2', createdA.id);
    await store.setConversationProject('agent-1', 'conv-2', createdB.id);

    const renamed = await store.renameProject('agent-1', createdA.id, 'Violet App');
    expect(renamed.name).toBe('Violet App');

    // Reload with a fresh store instance to verify on-device persistence.
    const reloaded = createProjectStore(() => join(root, 'store'));
    const listed = await reloaded.listProjects('agent-1');
    expect(listed.map(({ name, conversationIds }) => ({ name, conversationIds }))).toEqual([
      { name: 'Violet App', conversationIds: ['conv-1'] },
      { name: 'Docs', conversationIds: ['conv-2'] },
    ]);

    await reloaded.setConversationProject('agent-1', 'conv-1', null);
    await reloaded.deleteProject('agent-1', createdB.id);
    expect(
      (await reloaded.listProjects('agent-1')).map(({ name, conversationIds }) => ({
        name,
        conversationIds,
      })),
    ).toEqual([{ name: 'Violet App', conversationIds: [] }]);
  });

  it('rejects empty names and missing folders', async () => {
    const root = await makeTempDir();
    const repo = join(root, 'repo');
    await mkdir(repo);
    const store = createProjectStore(() => join(root, 'store'));

    await expect(store.createProject('agent-1', { name: '   ', directory: repo })).rejects.toThrow(
      'Enter a project name between 1 and 80 characters.',
    );
    await expect(
      store.createProject('agent-1', { name: 'Missing', directory: join(root, 'does-not-exist') }),
    ).rejects.toThrow('Choose an existing folder.');
  });

  it('extracts a default project name from POSIX and Windows paths', () => {
    expect(defaultProjectName('/Users/demo/Developer/violet')).toBe('violet');
    expect(defaultProjectName('/Users/demo/Developer/violet/')).toBe('violet');
    expect(defaultProjectName('C:\\Users\\demo\\violet\\')).toBe('violet');
  });
});
