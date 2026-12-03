import type { AppServerClient } from '@letta-ai/letta-code/app-server-client';
import type { WsProtocolMessage } from '@letta-ai/letta-code/app-server-protocol';
import type { MemoryCommit, MemoryFile, MemoryIndex } from '../shared/memory';
import { cloudJson } from './cloud-runtime';

type MemoryChunk = Extract<WsProtocolMessage, { type: 'list_memory_response' }>;
const previewLimit = 24_000;

function memoryFile(entry: {
  relative_path: string;
  size?: number;
  content: string;
  kind?: string;
}): MemoryFile {
  const image = entry.kind === 'image';
  return {
    path: entry.relative_path.replaceAll('\\', '/'),
    bytes: entry.size ?? Buffer.byteLength(entry.content, 'utf8'),
    preview: image ? null : entry.content.slice(0, previewLimit),
    truncated: !image && entry.content.length > previewLimit,
  };
}

type MemoryHistoryEntry = {
  sha: string;
  message: string;
  timestamp: string;
  author_name: string | null;
};

function memoryCommit({ sha, message, timestamp, author_name }: MemoryHistoryEntry): MemoryCommit {
  return { sha, message, timestamp, author: author_name };
}

export async function listMemory(client: AppServerClient, agentId: string): Promise<MemoryIndex> {
  const files: MemoryFile[] = [];
  const result = await client.request(
    'list_memory',
    { agent_id: agentId },
    {
      timeoutMs: 20_000,
      predicate: (message): message is MemoryChunk => {
        if (message.type !== 'list_memory_response') return false;
        for (const entry of message.entries) {
          files.push(
            memoryFile({ ...entry, size: entry.kind === 'image' ? entry.size : undefined }),
          );
        }
        return message.done || !message.success;
      },
    },
  );
  if (!result.success) throw new Error(result.error ?? 'Letta couldn’t list memory files.');
  return { enabled: result.memfs_enabled !== false, files };
}

export async function listMemoryHistory(
  client: AppServerClient,
  agentId: string,
): Promise<MemoryCommit[]> {
  const result = await client.request(
    'memory_history',
    { agent_id: agentId, limit: 50 },
    {
      timeoutMs: 12_000,
      predicate: (message) => message.type === 'memory_history_response',
    },
  );
  if (!result.success) throw new Error(result.error ?? 'Letta couldn’t read memory history.');
  return result.commits.map(memoryCommit);
}

export async function listCloudMemory(apiKey: string, agentId: string): Promise<MemoryIndex> {
  const path = `/v1/agents/${encodeURIComponent(agentId)}/memory-files`;
  const result = await cloudJson<{
    memfs_enabled: boolean;
    entries: Parameters<typeof memoryFile>[0][];
  }>(apiKey, `${path}?include_content=true&include_references=false`, {
    label: 'load memory files',
  });
  return { enabled: result.memfs_enabled, files: result.entries.map(memoryFile) };
}

export async function listCloudMemoryHistory(
  apiKey: string,
  agentId: string,
): Promise<MemoryCommit[]> {
  const path = `/v1/agents/${encodeURIComponent(agentId)}/memory-files/history?limit=50`;
  const result = await cloudJson<{ commits: MemoryHistoryEntry[] }>(apiKey, path, {
    label: 'load memory history',
  });
  return result.commits.map(memoryCommit);
}
