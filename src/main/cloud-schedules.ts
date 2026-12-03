import type { AgentSchedule } from '../shared/schedules';
import { cloudJson } from './cloud-runtime';
import { readScheduleFields, type ScheduleUpdate } from './schedules';

type CloudTiming =
  { type: 'recurring'; cron_expression: string } | { type?: 'one-time'; scheduled_at: number };

interface CloudSchedule {
  id: string;
  name?: string | null;
  description?: string | null;
  status: 'active' | 'paused' | 'completed';
  schedule: CloudTiming;
  next_scheduled_time: string | null;
  message: { messages: { role: string; content: string | { type?: string; text?: string }[] }[] };
}

function endpoint(agentId: string, id?: string) {
  const path = `/v1/agents/${encodeURIComponent(agentId)}/schedule`;
  return id ? `${path}/${encodeURIComponent(id)}` : path;
}

function summary(task: CloudSchedule): AgentSchedule {
  const prompt = task.message.messages
    .map(({ content }) =>
      typeof content === 'string'
        ? content
        : content
            .filter((part) => part.type === 'text')
            .map((part) => part.text ?? '')
            .join(''),
    )
    .filter(Boolean)
    .join('\n');
  return {
    id: task.id,
    name: task.name?.trim() || prompt.slice(0, 100) || 'Untitled schedule',
    description: task.description ?? '',
    prompt,
    cron: task.schedule.type === 'recurring' ? task.schedule.cron_expression : '* * * * *',
    timezone: 'UTC',
    scheduledFor:
      task.schedule.type === 'recurring'
        ? null
        : new Date(task.schedule.scheduled_at).toISOString(),
    status: task.status === 'completed' ? 'fired' : task.status,
    nextScheduledAt: task.next_scheduled_time,
    expiresAt: null,
    lastRunAt: null,
  };
}

export async function listCloudSchedules(apiKey: string, agentId: string) {
  const items: AgentSchedule[] = [];
  let after: string | undefined;
  for (;;) {
    const query = new URLSearchParams({ limit: '100', include_completed: 'true' });
    if (after) query.set('after', after);
    const page = await cloudJson<{ scheduled_messages: CloudSchedule[]; has_next_page: boolean }>(
      apiKey,
      `${endpoint(agentId)}?${query}`,
      { label: 'load schedules' },
    );
    items.push(...page.scheduled_messages.map(summary));
    if (!page.has_next_page) return items;
    const next = page.scheduled_messages.at(-1)?.id;
    if (!next || next === after)
      throw new Error('Letta Cloud returned an invalid schedules cursor.');
    after = next;
  }
}

export async function saveCloudSchedule(
  apiKey: string,
  agentId: string,
  { input, id }: { input: unknown; id?: string },
) {
  const existing = id
    ? summary(
        await cloudJson<CloudSchedule>(apiKey, endpoint(agentId, id), {
          label: 'load the schedule',
        }),
      )
    : undefined;
  const fields = readScheduleFields(
    input,
    existing && {
      cron: existing.cron,
      scheduled_for: existing.scheduledFor,
      status: existing.status,
    },
  );
  if (fields.recurring && fields.timezone !== 'UTC') throw new Error('Cloud schedules use UTC.');
  const timingChanged =
    !existing ||
    fields.scheduled_for !== existing.scheduledFor ||
    (fields.recurring && fields.cron !== existing.cron);
  const schedule: CloudTiming = fields.recurring
    ? { type: 'recurring', cron_expression: fields.cron }
    : { type: 'one-time', scheduled_at: Date.parse(fields.scheduled_for ?? '') };
  const body = {
    name: fields.name,
    description: fields.description,
    ...(fields.prompt !== existing?.prompt && {
      messages: [{ role: 'user', content: fields.prompt }],
    }),
    ...(timingChanged && { schedule }),
  };
  const saved = await cloudJson<{ id: string }>(apiKey, endpoint(agentId, id), {
    label: 'save the schedule',
    method: id ? 'PATCH' : 'POST',
    body,
  });
  return summary(
    await cloudJson<CloudSchedule>(apiKey, endpoint(agentId, saved.id), {
      label: 'load the saved schedule',
    }),
  );
}

export async function deleteCloudSchedule(apiKey: string, agentId: string, id: string) {
  await cloudJson(apiKey, endpoint(agentId, id), {
    label: 'delete the schedule',
    method: 'DELETE',
  });
}

export async function changeCloudSchedule(
  apiKey: string,
  agentId: string,
  { id, action, scheduledFor }: ScheduleUpdate,
) {
  const path = endpoint(agentId, id);
  if (action === 'run') {
    await cloudJson(apiKey, `${path}/run`, { label: 'run the schedule', method: 'POST' });
    return;
  }
  const time = typeof scheduledFor === 'string' ? Date.parse(scheduledFor) : NaN;
  if (scheduledFor !== undefined && (action !== 'resume' || !(time > Date.now())))
    throw new Error('Choose a future run time.');
  await cloudJson(apiKey, path, {
    label: 'update the schedule',
    method: 'PATCH',
    body: {
      status: action === 'pause' ? 'paused' : 'active',
      ...(scheduledFor !== undefined && { schedule: { type: 'one-time', scheduled_at: time } }),
    },
  });
}
