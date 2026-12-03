import type { AppServerClient } from '@letta-ai/letta-code/app-server-client';
import type { WsProtocolMessage } from '@letta-ai/letta-code/app-server-protocol';
import { cronNext, type AgentSchedule, type ScheduleAction } from '../shared/schedules';

type Task = Extract<WsProtocolMessage, { type: 'cron_list_response' }>['tasks'][number];

export type ScheduleUpdate = { id: string; action: ScheduleAction; scheduledFor: unknown };

function summary(task: Task): AgentSchedule {
  return {
    id: task.id,
    name: task.name,
    description: task.description,
    prompt: task.prompt,
    cron: task.cron,
    timezone: task.timezone,
    scheduledFor: task.scheduled_for,
    status: task.status,
    expiresAt: task.expires_at,
    lastRunAt: task.last_fired_at,
  };
}

export function readScheduleFields(
  raw: unknown,
  existing?: Pick<Task, 'cron' | 'scheduled_for' | 'status'>,
) {
  if (!raw || typeof raw !== 'object') throw new Error('Invalid schedule.');
  const { name, description, prompt, cron, timezone, scheduledFor } = raw as Record<
    string,
    unknown
  >;
  if (
    typeof name !== 'string' ||
    !name.trim() ||
    name.length > 100 ||
    typeof description !== 'string' ||
    description.length > 500 ||
    typeof prompt !== 'string' ||
    !prompt.trim() ||
    prompt.length > 32_000 ||
    typeof cron !== 'string' ||
    cron.length > 150 ||
    typeof timezone !== 'string' ||
    !timezone ||
    timezone.length > 100 ||
    (scheduledFor !== null && typeof scheduledFor !== 'string')
  )
    throw new Error('Enter a schedule name, prompt, and valid timing.');

  const now = new Date();
  new Intl.DateTimeFormat(undefined, { timeZone: timezone });
  if (!scheduledFor && cron !== existing?.cron) cronNext(cron, timezone, now);
  if (scheduledFor !== null && scheduledFor !== existing?.scheduled_for) {
    if (!(Date.parse(scheduledFor) > now.getTime())) throw new Error('Choose a future run time.');
    if (existing && existing.status !== 'active')
      throw new Error('Only active schedules can be rescheduled.');
  }
  return {
    name: name.trim(),
    description: description.trim(),
    prompt: prompt.trim(),
    cron: scheduledFor ? (existing?.cron ?? '* * * * *') : cron.trim(),
    timezone,
    recurring: scheduledFor === null,
    scheduled_for: scheduledFor === null ? null : new Date(scheduledFor).toISOString(),
  };
}

async function requireTask(client: AppServerClient, agentId: string, taskId: string) {
  const result = await client.request(
    'cron_get',
    { task_id: taskId },
    {
      predicate: (message) => message.type === 'cron_get_response',
    },
  );
  if (!result.success) throw new Error(result.error ?? 'Couldn’t load the schedule.');
  if (result.task?.agent_id !== agentId) throw new Error('Schedule not found for this agent.');
  return result.task;
}

export async function listSchedules(client: AppServerClient, agentId: string) {
  const result = await client.request(
    'cron_list',
    { agent_id: agentId },
    {
      predicate: (message) => message.type === 'cron_list_response',
    },
  );
  if (!result.success) throw new Error(result.error ?? 'Couldn’t load schedules.');
  return result.tasks.map(summary);
}

export async function saveSchedule(
  client: AppServerClient,
  agentId: string,
  { input, id }: { input: unknown; id?: string },
) {
  const existing = id ? await requireTask(client, agentId, id) : undefined;
  const fields = readScheduleFields(input, existing);
  const result = existing
    ? await client.request(
        'cron_update',
        { task_id: existing.id, ...fields },
        {
          predicate: (message) => message.type === 'cron_update_response',
        },
      )
    : await client.request(
        'cron_add',
        { agent_id: agentId, ...fields },
        {
          predicate: (message) => message.type === 'cron_add_response',
        },
      );
  if (!result.success || !result.task)
    throw new Error(result.error ?? 'Couldn’t save the schedule.');
  return summary(result.task);
}

export async function deleteSchedule(client: AppServerClient, agentId: string, id: string) {
  await requireTask(client, agentId, id);
  const result = await client.request(
    'cron_delete',
    { task_id: id },
    {
      predicate: (message) => message.type === 'cron_delete_response',
    },
  );
  if (!result.success) throw new Error(result.error ?? 'Couldn’t delete the schedule.');
}

export async function changeSchedule(
  client: AppServerClient,
  agentId: string,
  { id, action, scheduledFor }: ScheduleUpdate,
) {
  await requireTask(client, agentId, id);
  const task = { task_id: id };
  let resumeAt: string | undefined;
  if (scheduledFor !== undefined) {
    if (
      action !== 'resume' ||
      typeof scheduledFor !== 'string' ||
      !(Date.parse(scheduledFor) > Date.now())
    )
      throw new Error('Choose a future run time.');
    resumeAt = new Date(scheduledFor).toISOString();
  }
  const result =
    action === 'run'
      ? await client.request('cron_trigger', task, {
          predicate: (message) => message.type === 'cron_trigger_response',
        })
      : action === 'pause'
        ? await client.request('cron_pause', task, {
            predicate: (message) => message.type === 'cron_pause_response',
          })
        : await client.request(
            'cron_resume',
            { ...task, scheduled_for: resumeAt },
            {
              predicate: (message) => message.type === 'cron_resume_response',
            },
          );
  if (!result.success) throw new Error(result.error ?? 'Couldn’t update the schedule.');
}
