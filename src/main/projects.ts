import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import type { NewProject, Project } from '../shared/projects';

function readProjectName(value: unknown) {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name || name.length > 80) {
    throw new Error('Enter a project name between 1 and 80 characters.');
  }
  return name;
}

async function readProjectDirectory(value: unknown) {
  if (typeof value !== 'string' || !isAbsolute(value)) {
    throw new Error('Choose an existing folder.');
  }
  const directory = await realpath(value).catch(() => {
    throw new Error('Choose an existing folder.');
  });
  if (!(await stat(directory).catch(() => null))?.isDirectory()) {
    throw new Error('Choose an existing folder.');
  }
  return directory;
}

function parseProject(value: unknown): Project | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  if (
    typeof record.id !== 'string' ||
    !record.id ||
    typeof record.name !== 'string' ||
    !record.name.trim() ||
    typeof record.directory !== 'string' ||
    !isAbsolute(record.directory)
  ) {
    return undefined;
  }
  const conversationIds = Array.isArray(record.conversationIds)
    ? [
        ...new Set(
          record.conversationIds.filter(
            (id): id is string => typeof id === 'string' && Boolean(id),
          ),
        ),
      ]
    : [];
  return {
    id: record.id,
    name: record.name.trim(),
    directory: record.directory,
    device: 'current',
    conversationIds,
    createdAt: typeof record.createdAt === 'string' ? record.createdAt : new Date(0).toISOString(),
  };
}

export function createProjectStore(rootDirectory: () => string) {
  const queues = new Map<string, Promise<unknown>>();

  function filePath(scopeKey: string) {
    const hash = createHash('sha256').update(scopeKey).digest('hex');
    return join(rootDirectory(), `${hash}.json`);
  }

  async function read(scopeKey: string): Promise<Project[]> {
    try {
      const raw = await readFile(filePath(scopeKey), 'utf8');
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.flatMap((entry) => {
        const project = parseProject(entry);
        return project ? [project] : [];
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      if (error instanceof SyntaxError) return [];
      throw error;
    }
  }

  async function write(scopeKey: string, projects: Project[]) {
    const dir = rootDirectory();
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const pending = join(dir, `${randomUUID()}.tmp`);
    try {
      await writeFile(pending, JSON.stringify(projects, null, 2), { flag: 'wx', mode: 0o600 });
      await rename(pending, filePath(scopeKey));
    } finally {
      await rm(pending, { force: true });
    }
  }

  function enqueue<T>(scopeKey: string, task: () => Promise<T>): Promise<T> {
    const previous = queues.get(scopeKey) ?? Promise.resolve();
    const next = previous.then(task);
    const tracked = next
      .then(
        () => undefined,
        () => undefined,
      )
      .finally(() => {
        if (queues.get(scopeKey) === tracked) queues.delete(scopeKey);
      });
    queues.set(scopeKey, tracked);
    return next;
  }

  return {
    listProjects(scopeKey: string) {
      return enqueue(scopeKey, () => read(scopeKey));
    },

    findProject(scopeKey: string, projectId: string) {
      return enqueue(scopeKey, async () => {
        const projects = await read(scopeKey);
        return projects.find(({ id }) => id === projectId);
      });
    },

    createProject(scopeKey: string, input: NewProject) {
      return enqueue(scopeKey, async () => {
        const name = readProjectName(input?.name);
        const directory = await readProjectDirectory(input?.directory);
        const projects = await read(scopeKey);
        const project: Project = {
          id: randomUUID(),
          name,
          directory,
          device: 'current',
          conversationIds: [],
          createdAt: new Date().toISOString(),
        };
        await write(scopeKey, [...projects, project]);
        return project;
      });
    },

    renameProject(scopeKey: string, projectId: string, rawName: string) {
      return enqueue(scopeKey, async () => {
        const name = readProjectName(rawName);
        const projects = await read(scopeKey);
        const existing = projects.find(({ id }) => id === projectId);
        if (!existing) throw new Error('Project not found.');
        const updated: Project = { ...existing, name };
        await write(
          scopeKey,
          projects.map((project) => (project.id === projectId ? updated : project)),
        );
        return updated;
      });
    },

    deleteProject(scopeKey: string, projectId: string) {
      return enqueue(scopeKey, async () => {
        const projects = await read(scopeKey);
        const next = projects.filter(({ id }) => id !== projectId);
        if (next.length !== projects.length) await write(scopeKey, next);
      });
    },

    setConversationProject(scopeKey: string, conversationId: string, projectId: string | null) {
      return enqueue(scopeKey, async () => {
        const projects = await read(scopeKey);
        if (projectId !== null && !projects.some(({ id }) => id === projectId)) {
          throw new Error('Project not found.');
        }
        const next = projects.map((project) => {
          const without = project.conversationIds.filter((id) => id !== conversationId);
          if (project.id !== projectId) {
            return without.length === project.conversationIds.length
              ? project
              : { ...project, conversationIds: without };
          }
          return { ...project, conversationIds: [...without, conversationId] };
        });
        await write(scopeKey, next);
        return next;
      });
    },
  };
}
