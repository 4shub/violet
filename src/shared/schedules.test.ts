import { describe, expect, test } from 'vitest';
import { cronNext, nextScheduleRun, type AgentSchedule } from './schedules';

describe('next schedule run', () => {
  const now = new Date('2026-11-29T15:00:00Z');
  const schedule: AgentSchedule = {
    id: 'weekly',
    name: 'Briefing',
    description: '',
    prompt: 'Write a briefing.',
    cron: '0 9 * * *',
    timezone: 'America/Los_Angeles',
    scheduledFor: null,
    expiresAt: null,
    lastRunAt: null,
    status: 'active',
  };

  test('uses the schedule’s time zone and only shows active, unexpired runs', () => {
    expect(nextScheduleRun(schedule, now)?.toISOString()).toBe('2026-11-29T17:00:00.000Z');
    expect(nextScheduleRun({ ...schedule, status: 'paused' }, now)).toBeUndefined();
    expect(
      nextScheduleRun({ ...schedule, expiresAt: '2026-11-29T16:00:00Z' }, now),
    ).toBeUndefined();
  });

  test('matches Letta’s wildcard step behavior for day and month fields', () => {
    expect(cronNext('0 0 */2 */2 *', 'UTC', new Date('2026-11-01T00:00:00Z')).toISOString()).toBe(
      '2026-12-02T00:00:00.000Z',
    );
    expect(() => cronNext('0 0 0 * * *', 'UTC', now)).toThrow('five-field cron');
  });
});
