import type { LettaConversation } from '@letta-ai/letta-agent-sdk';
import type { Agent } from '../shared/chat';

export const cloudApiUrl = 'https://api.letta.com';

type CloudRequestOptions = { method?: string; body?: unknown };

async function cloudRequest(
  apiKey: string,
  path: string,
  { method = 'GET', body }: CloudRequestOptions,
) {
  return fetch(new URL(path, cloudApiUrl), {
    method,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: 'application/json',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  });
}

export async function cloudJson<T>(
  apiKey: string,
  path: string,
  { label, ...options }: CloudRequestOptions & { label: string },
): Promise<T> {
  const response = await cloudRequest(apiKey, path, options);
  if (!response.ok) throw new Error(`Letta Cloud couldn’t ${label} (${response.status}).`);
  return response.json() as Promise<T>;
}

export async function createCloudClient(apiKey: string) {
  const { LettaAgentClient } = await import('@letta-ai/letta-agent-sdk');
  return new LettaAgentClient({
    backend: 'cloud',
    apiKey,
    apiBaseUrl: cloudApiUrl,
    fetch: (input, init) => fetch(input, init),
  });
}

export async function listCloudFavorites(apiKey: string): Promise<Agent[]> {
  const url = new URL('/v1/agents/favorites', cloudApiUrl);
  url.search = new URLSearchParams({
    limit: '200',
    order_by: 'last_run_completion',
    order: 'desc',
  }).toString();
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(`Letta Cloud couldn’t list favorites (${response.status}).`);
  const data: unknown = await response.json();
  if (!Array.isArray(data)) throw new Error('Letta Cloud returned an invalid favorites list.');
  return data.flatMap((value: unknown) => {
    if (!value || typeof value !== 'object') return [];
    const { id, name, model, is_favorited } = value as Record<string, unknown>;
    if (typeof id !== 'string' || typeof name !== 'string' || is_favorited === false) return [];
    return [{ id, name, model: typeof model === 'string' ? model : undefined, favorite: true }];
  });
}

export async function setCloudAgentFavorite(apiKey: string, agentId: string, favorite: boolean) {
  const url = new URL(`/v1/agents/${encodeURIComponent(agentId)}/favorite`, cloudApiUrl);
  const response = await fetch(url, {
    method: favorite ? 'PUT' : 'DELETE',
    headers: { Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok)
    throw new Error(`Letta Cloud couldn’t update the favorite (${response.status}).`);
}

export async function getCloudAgentAvatar(apiKey: string, agentId: string) {
  const url = new URL(`/v1/agents/${encodeURIComponent(agentId)}/profile-picture`, cloudApiUrl);
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    return undefined;
  }
  const payload: unknown = await response.json();
  if (!payload || typeof payload !== 'object' || !('data_url' in payload)) return undefined;
  const picture = payload.data_url;
  if (typeof picture !== 'string' || picture.length > 7 * 1024 * 1024) return undefined;
  const base64 =
    /^data:(?:image\/png|application\/octet-stream);base64,(iVBORw0KGgo[A-Za-z0-9+/]+={0,2})$/.exec(
      picture,
    )?.[1];
  return base64 ? `data:image/png;base64,${base64}` : undefined;
}

export async function listCloudConversationPins(apiKey: string, agentId: string) {
  const pageSize = 100;
  const query = new URLSearchParams({
    agent_id: agentId,
    archive_status: 'unarchived',
    is_pinned: 'true',
    limit: String(pageSize),
  });
  const pinned: LettaConversation[] = [];
  for (;;) {
    const page = await cloudJson<(LettaConversation & { is_pinned?: boolean })[]>(
      apiKey,
      `/v1/conversations?${query}`,
      { label: 'load pinned chats' },
    );
    pinned.push(...page.filter((item) => item.agent_id === agentId && item.is_pinned === true));
    if (page.length < pageSize) return pinned;
    const after = page.at(-1)?.id;
    if (!after || after === query.get('after'))
      throw new Error('Letta Cloud returned an invalid pinned chat cursor.');
    query.set('after', after);
  }
}

export async function setCloudConversationPin(apiKey: string, id: string, pinned: boolean) {
  await cloudJson(apiKey, `/v1/conversations/${encodeURIComponent(id)}`, {
    label: 'update the chat pin',
    method: 'PATCH',
    body: { is_pinned: pinned },
  });
}

export async function validateCloudKey(apiKey: string) {
  const client = await createCloudClient(apiKey);
  try {
    await client.agents.list({ limit: 1 });
  } catch (error) {
    const status = (error as { status?: number } | undefined)?.status;
    if (status === 401 || status === 403) {
      throw new Error('Letta Cloud rejected this API key. Check the key and try again.', {
        cause: error,
      });
    }
    throw new Error('Couldn’t verify the API key with Letta Cloud. Try again.', { cause: error });
  } finally {
    await client.close();
  }
}
