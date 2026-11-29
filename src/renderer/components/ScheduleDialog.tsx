import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { schedulePresets, type AgentSchedule, type ScheduleInput } from '../../shared/schedules';
import { describeError } from '../use-resource';

function localDateTime(value: string | null | undefined) {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(+date)) return '';
  return new Date(+date - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function ScheduleDialog({
  schedule,
  defaultTimezone,
  deleting,
  onSave,
  onDelete,
  onResume,
  onClose,
}: {
  schedule?: AgentSchedule;
  defaultTimezone?: string;
  deleting: boolean;
  onSave: (input: ScheduleInput) => Promise<void>;
  onDelete: () => Promise<void>;
  onResume?: (scheduledFor: string) => Promise<void>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [timing, setTiming] = useState(
    schedule?.scheduledFor
      ? 'once'
      : schedule
        ? (schedulePresets.find(({ cron }) => cron === schedule.cron)?.cron ?? 'custom')
        : '0 9 * * *',
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const initialTime = localDateTime(schedule?.scheduledFor);
  const timezone =
    schedule?.timezone ?? defaultTimezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    const read = (field: string) => {
      const entry = form.get(field);
      return typeof entry === 'string' ? entry.trim() : '';
    };
    setPending(true);
    setError('');
    try {
      if (deleting) {
        await onDelete();
      } else if (onResume) {
        await onResume(new Date(read('run-at')).toISOString());
      } else {
        const time = read('run-at') || initialTime;
        const scheduledFor =
          timing === 'once'
            ? (time === initialTime && schedule?.scheduledFor) || new Date(time).toISOString()
            : null;
        await onSave({
          name: read('name'),
          description: read('description'),
          prompt: read('prompt'),
          cron:
            timing === 'once'
              ? (schedule?.cron ?? '* * * * *')
              : timing === 'custom'
                ? read('cron')
                : timing,
          timezone,
          scheduledFor,
        });
      }
      dialog.current?.close();
    } catch (failure) {
      setError(describeError(failure));
      setPending(false);
    }
  }

  return (
    <dialog
      className="app-dialog schedule-dialog"
      ref={dialog}
      aria-labelledby={title}
      onClose={onClose}
      onCancel={(event) => {
        if (pending) event.preventDefault();
      }}
    >
      <h2 id={title}>
        {deleting
          ? 'Delete schedule'
          : onResume
            ? 'Resume schedule'
            : schedule
              ? 'Edit schedule'
              : 'New schedule'}
      </h2>
      <form onSubmit={(event) => void submit(event)}>
        {deleting ? (
          <p>Delete “{schedule?.name}” and stop future runs?</p>
        ) : onResume ? (
          <fieldset disabled={pending}>
            <p>The original run time has passed. Choose a new time to resume this schedule.</p>
            <label>
              Run at
              <input name="run-at" type="datetime-local" required />
            </label>
          </fieldset>
        ) : (
          <fieldset disabled={pending}>
            <label>
              Name
              <input name="name" required maxLength={100} defaultValue={schedule?.name} />
            </label>
            <label>
              Details{' '}
              <input name="description" maxLength={500} defaultValue={schedule?.description} />
            </label>
            <label>
              Prompt
              <textarea
                name="prompt"
                required
                rows={3}
                maxLength={32_000}
                defaultValue={schedule?.prompt}
              />
            </label>
            <label>
              Frequency
              <select
                value={timing}
                onChange={(event) => setTiming(event.target.value)}
                disabled={Boolean(schedule?.scheduledFor)}
              >
                {(!schedule || schedule.scheduledFor) && <option value="once">One time</option>}
                {schedulePresets.map(({ cron, label }) => (
                  <option key={cron} value={cron}>
                    {label}
                  </option>
                ))}
                <option value="custom">Custom cron</option>
              </select>
            </label>
            {timing === 'once' ? (
              <label>
                Run at
                <input
                  name="run-at"
                  type="datetime-local"
                  required
                  defaultValue={initialTime}
                  disabled={Boolean(schedule && schedule.status !== 'active')}
                />
              </label>
            ) : (
              <>
                {timing === 'custom' && (
                  <label>
                    Cron expression
                    <input
                      name="cron"
                      required
                      maxLength={150}
                      placeholder="0 9 * * *"
                      defaultValue={schedule?.cron}
                    />
                  </label>
                )}
                <p className="model-settings-note">Time zone {timezone.replaceAll('_', ' ')}</p>
              </>
            )}
          </fieldset>
        )}
        {error && (
          <p className="inline-error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button
            type="button"
            className="settings-action"
            disabled={pending}
            onClick={() => dialog.current?.close()}
          >
            Cancel
          </button>
          <button
            type="submit"
            className={`settings-action ${deleting ? 'schedule-danger' : 'settings-action-primary'}`}
            disabled={pending}
          >
            {deleting
              ? pending
                ? 'Deleting…'
                : 'Delete schedule'
              : onResume
                ? pending
                  ? 'Resuming…'
                  : 'Resume schedule'
                : pending
                  ? 'Saving…'
                  : 'Save schedule'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
