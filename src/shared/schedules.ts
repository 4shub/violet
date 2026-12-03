import { CronExpressionParser } from 'cron-parser';

export interface ScheduleInput {
  name: string;
  description: string;
  prompt: string;
  cron: string;
  timezone: string;
  scheduledFor: string | null;
}

export interface AgentSchedule extends ScheduleInput {
  id: string;
  status: 'active' | 'paused' | 'fired' | 'missed' | 'cancelled';
  expiresAt: string | null;
  lastRunAt: string | null;
  nextScheduledAt?: string | null;
}

export type ScheduleAction = 'run' | 'pause' | 'resume';

export type ScheduleChange = { action: ScheduleAction; scheduledFor?: string };

export const schedulePresets = [
  { cron: '*/15 * * * *', label: 'Every 15 minutes' },
  { cron: '0 * * * *', label: 'Every hour' },
  { cron: '0 9 * * *', label: 'Daily at 9:00 AM' },
];

export function cronNext(cron: string, timezone: string, now: Date) {
  const fields = cron.trim().split(/\s+/);
  if (
    fields.length !== 5 ||
    fields.some((field) => !/^[\d*,/-]+$/.test(field) || /(?:^|,)\d+\//.test(field))
  ) {
    throw new Error('Enter a five-field cron expression, for example 0 9 * * *.');
  }
  // Letta matches multiples of a wildcard step in one-based day and month fields.
  const normalized = fields.map((field, index) => {
    if (index !== 2 && index !== 3) return field;
    const max = index === 2 ? 31 : 12;
    return field.replace(/(^|,)\*\/(\d+)(?=,|$)/g, (_, prefix: string, stepText: string) => {
      const step = Number(stepText);
      if (step < 1 || step > max) throw new Error('Invalid cron step.');
      return `${prefix}${step}-${max}/${step}`;
    });
  });
  return CronExpressionParser.parse(normalized.join(' '), { tz: timezone, currentDate: now })
    .next()
    .toDate();
}

export function nextScheduleRun(schedule: AgentSchedule, now: Date): Date | undefined {
  if (schedule.status !== 'active') return;
  if (schedule.nextScheduledAt !== undefined) {
    if (!schedule.nextScheduledAt) return;
    const next = new Date(schedule.nextScheduledAt);
    return Number.isFinite(+next) ? next : undefined;
  }
  try {
    const next = schedule.scheduledFor
      ? new Date(schedule.scheduledFor)
      : cronNext(schedule.cron, schedule.timezone, now);
    if (!Number.isFinite(next.getTime())) return;
    if (schedule.expiresAt && Date.parse(schedule.expiresAt) <= Math.max(+next, +now)) return;
    return next;
  } catch {
    return;
  }
}
