import { useEffect, useState } from 'react';
import type { Agent, ChatApi } from '../../shared/chat';
import { nextScheduleRun, type AgentSchedule, type ScheduleAction } from '../../shared/schedules';
import { describeError, useResource } from '../use-resource';
import { ActionMenu } from './ActionMenu';
import { PaneMessage } from './PaneMessage';
import { ScheduleDialog } from './ScheduleDialog';
import { ScheduleSkeleton } from './ScheduleSkeleton';

const runFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function needsNewRunTime(schedule: AgentSchedule) {
  return schedule.scheduledFor !== null && !(Date.parse(schedule.scheduledFor) > Date.now());
}

function LastRun({ schedule }: { schedule: AgentSchedule }) {
  const date = schedule.lastRunAt ? new Date(schedule.lastRunAt) : undefined;
  return (
    <small className="schedule-last-run">
      {date && Number.isFinite(+date) ? (
        <>
          Last run <time dateTime={schedule.lastRunAt ?? undefined}>{runFormat.format(date)}</time>
        </>
      ) : (
        'Never run'
      )}
      {schedule.status === 'paused' && ' · Paused'}
    </small>
  );
}

export function SchedulesView({
  agent,
  api,
  scheduleId,
  onSelectSchedule,
}: {
  agent: Agent;
  api: ChatApi;
  scheduleId?: string;
  onSelectSchedule: (id?: string) => void;
}) {
  const { result, refresh } = useResource(api.listSchedules, agent.id, 30_000);
  const [now, setNow] = useState(() => new Date());
  const [order, setOrder] = useState('next');
  const [dialog, setDialog] = useState<{
    schedule?: AgentSchedule;
    mode: 'edit' | 'delete' | 'resume';
  }>();
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; error?: boolean }>();

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(timer);
  }, []);

  const schedules = result.status === 'ready' ? result.data : [];
  const selected = schedules.find(({ id }) => id === scheduleId);
  const cards = schedules.map((schedule) => ({ schedule, run: nextScheduleRun(schedule, now) }));
  cards.sort((a, b) => {
    const name = () => a.schedule.name.localeCompare(b.schedule.name);
    if (order === 'name') return name();
    const nextA = a.run?.getTime() ?? Infinity;
    const nextB = b.run?.getTime() ?? Infinity;
    return nextA === nextB ? name() : nextA - nextB;
  });

  function reload() {
    setNow(new Date());
    refresh();
  }

  async function change(schedule: AgentSchedule, action: ScheduleAction, scheduledFor?: string) {
    await api.changeSchedule(agent.id, schedule.id, action, scheduledFor);
    reload();
  }

  async function act(schedule: AgentSchedule, action: ScheduleAction) {
    if (pending) return;
    setFeedback(undefined);
    if (action === 'resume' && needsNewRunTime(schedule)) {
      setDialog({ schedule, mode: 'resume' });
      return;
    }
    setPending(true);
    try {
      await change(schedule, action);
      if (action === 'run') setFeedback({ message: 'Run queued.' });
    } catch (error) {
      setFeedback({ message: describeError(error), error: true });
    } finally {
      setPending(false);
    }
  }

  function renderActions(schedule: AgentSchedule) {
    const active = schedule.status === 'active';
    const paused = schedule.status === 'paused';
    return (
      <ActionMenu
        label={`Actions for ${schedule.name}`}
        disabled={pending}
        actions={[
          ...(active || paused
            ? [
                { label: 'Run now', onSelect: () => void act(schedule, 'run') },
                {
                  label: paused ? 'Resume' : 'Pause',
                  onSelect: () => void act(schedule, paused ? 'resume' : 'pause'),
                },
              ]
            : []),
          { label: 'Edit schedule', onSelect: () => setDialog({ schedule, mode: 'edit' }) },
          {
            label: 'Delete schedule',
            onSelect: () => setDialog({ schedule, mode: 'delete' }),
            destructive: true,
          },
        ]}
      />
    );
  }

  return (
    <main className="schedules-pane" aria-label="Agent schedules">
      <section className="schedules-content" aria-labelledby="schedules-heading">
        <header className="schedules-header">
          {scheduleId ? (
            <nav className="schedule-breadcrumb" aria-label="Schedule breadcrumb">
              <button type="button" onClick={() => onSelectSchedule()}>
                Schedules
              </button>
              <span aria-hidden="true">/</span>
              <h2 id="schedules-heading">{selected?.name ?? 'Schedule'}</h2>
            </nav>
          ) : (
            <h2 id="schedules-heading">Schedules</h2>
          )}
          {scheduleId ? (
            selected && renderActions(selected)
          ) : (
            <div className="schedules-actions">
              <select
                className="settings-action"
                aria-label="Order by"
                value={order}
                onChange={(event) => setOrder(event.target.value)}
              >
                <option value="next">Next run</option>
                <option value="name">Name</option>
              </select>
              <button
                type="button"
                className="settings-action settings-action-primary"
                onClick={() => setDialog({ mode: 'edit' })}
              >
                <span aria-hidden="true">+ </span>New schedule
              </button>
            </div>
          )}
        </header>
        {feedback && (
          <p
            className={feedback.error ? 'inline-error' : 'model-settings-note'}
            role={feedback.error ? 'alert' : 'status'}
          >
            {feedback.message}
          </p>
        )}
        {result.status === 'loading' && <ScheduleSkeleton detail={Boolean(scheduleId)} />}
        {result.status === 'error' && (
          <PaneMessage title="Couldn’t load schedules" onRetry={reload}>
            {result.message}
          </PaneMessage>
        )}
        {result.status === 'ready' &&
          (scheduleId ? (
            selected ? (
              <article className="schedule-detail">
                <h3>Prompt</h3>
                <p>{selected.prompt}</p>
                {selected.description && (
                  <>
                    <h3>Details</h3>
                    <p>{selected.description}</p>
                  </>
                )}
              </article>
            ) : (
              <p className="model-settings-note">Schedule not found.</p>
            )
          ) : cards.length ? (
            <ul className="schedule-list">
              {cards.map(({ schedule }) => (
                <li key={schedule.id} className="schedule-card">
                  <div className="schedule-card-details">
                    <h3>
                      <button
                        type="button"
                        className="schedule-title"
                        onClick={() => onSelectSchedule(schedule.id)}
                      >
                        {schedule.name}
                      </button>
                    </h3>
                    {schedule.description && <p>{schedule.description}</p>}
                    <LastRun schedule={schedule} />
                  </div>
                  {renderActions(schedule)}
                </li>
              ))}
            </ul>
          ) : (
            <p className="model-settings-note">No schedules yet.</p>
          ))}
      </section>
      {dialog && (
        <ScheduleDialog
          schedule={dialog.schedule}
          deleting={dialog.mode === 'delete'}
          onClose={() => setDialog(undefined)}
          onSave={async (input) => {
            await api.saveSchedule(agent.id, input, dialog.schedule?.id);
            reload();
          }}
          onDelete={async () => {
            if (!dialog.schedule) return;
            await api.deleteSchedule(agent.id, dialog.schedule.id);
            if (scheduleId === dialog.schedule.id) onSelectSchedule();
            reload();
          }}
          onResume={
            dialog.mode === 'resume'
              ? async (scheduledFor) => {
                  if (dialog.schedule) await change(dialog.schedule, 'resume', scheduledFor);
                }
              : undefined
          }
        />
      )}
    </main>
  );
}
