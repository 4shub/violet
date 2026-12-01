import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { describeError } from '../use-resource';

export function RenameConversationDialog({
  title,
  onRename,
  onClose,
}: {
  title: string;
  onRename: (title: string) => Promise<void>;
  onClose: () => void;
}) {
  const headingId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(title);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const nextTitle = name.trim();

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    input.current?.focus();
    input.current?.select();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !nextTitle || nextTitle === title) return;
    setPending(true);
    setError('');
    try {
      await onRename(nextTitle);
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
      <h2 id={headingId}>Rename conversation</h2>
      <form onSubmit={(event) => void submit(event)}>
        <label className="conversation-title-field">
          Conversation title
          <input
            ref={input}
            value={name}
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
            disabled={pending || !nextTitle || nextTitle === title}
          >
            Rename
          </button>
        </div>
      </form>
    </dialog>
  );
}
