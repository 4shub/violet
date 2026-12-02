import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { describeError } from '../use-resource';

export function RenameProjectDialog({
  name: initialName,
  onRename,
  onClose,
}: {
  name: string;
  onRename: (name: string) => Promise<void>;
  onClose: () => void;
}) {
  const headingId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(initialName);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const nextName = name.trim();

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    input.current?.focus();
    input.current?.select();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !nextName || nextName === initialName) return;
    setPending(true);
    setError('');
    try {
      await onRename(nextName);
      dialog.current?.close();
    } catch (failure) {
      setError(describeError(failure));
      setPending(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      className="app-dialog"
      aria-labelledby={headingId}
      onClose={onClose}
      onCancel={(event) => {
        if (pending) event.preventDefault();
      }}
    >
      <h2 id={headingId}>Rename project</h2>
      <form onSubmit={(event) => void submit(event)}>
        <label className="conversation-title-field">
          Project name
          <input
            ref={input}
            value={name}
            maxLength={80}
            onChange={(event) => setName(event.currentTarget.value)}
            required
            disabled={pending}
          />
        </label>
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
            className="settings-action settings-action-primary"
            disabled={pending || !nextName || nextName === initialName}
          >
            Rename
          </button>
        </div>
      </form>
    </dialog>
  );
}
