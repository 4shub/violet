import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { defaultProjectName, type NewProject } from '../../shared/projects';
import { describeError } from '../use-resource';

export function CreateProjectDialog({
  onChooseDirectory,
  onCreate,
  onClose,
}: {
  onChooseDirectory: () => Promise<string | undefined>;
  onCreate: (input: NewProject) => Promise<void>;
  onClose: () => void;
}) {
  const headingId = useId();
  const deviceId = useId();
  const repositoryLabelId = useId();
  const nameId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const repositoryButton = useRef<HTMLButtonElement>(null);
  const [directory, setDirectory] = useState('');
  const [name, setName] = useState('');
  const [nameEdited, setNameEdited] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const trimmedName = name.trim();

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    repositoryButton.current?.focus();
  }, []);

  async function chooseRepository() {
    if (pending || choosing) return;
    setChoosing(true);
    setError('');
    try {
      const selected = await onChooseDirectory();
      if (selected) {
        setDirectory(selected);
        if (!nameEdited || !name.trim()) {
          const suggested = defaultProjectName(selected);
          if (suggested) setName(suggested);
        }
      }
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      setChoosing(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || choosing || !directory || !trimmedName) return;
    setPending(true);
    setError('');
    try {
      await onCreate({ name: trimmedName, directory });
      dialog.current?.close();
    } catch (failure) {
      setError(describeError(failure));
      setPending(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      className="app-dialog project-dialog"
      aria-labelledby={headingId}
      onClose={onClose}
      onCancel={(event) => {
        if (pending) event.preventDefault();
      }}
    >
      <h2 id={headingId}>Create project</h2>
      <form onSubmit={(event) => void submit(event)}>
        <fieldset disabled={pending}>
          <label htmlFor={deviceId}>
            Device
            <select id={deviceId} value="current" disabled>
              <option value="current">Current device</option>
            </select>
          </label>
          <div className="project-field">
            <span id={repositoryLabelId} className="project-field-label">
              Repository
            </span>
            <button
              ref={repositoryButton}
              type="button"
              className="project-repository-input"
              aria-labelledby={repositoryLabelId}
              aria-describedby={directory ? undefined : `${repositoryLabelId}-empty`}
              disabled={pending || choosing}
              title={directory || 'Choose folder'}
              onClick={() => void chooseRepository()}
            >
              <span className="project-repository-button">Choose Folder</span>
              <span
                id={directory ? undefined : `${repositoryLabelId}-empty`}
                className={directory ? 'project-repository-path' : 'project-repository-placeholder'}
              >
                {directory || 'No folder chosen'}
              </span>
            </button>
          </div>
          <label htmlFor={nameId}>
            Name
            <input
              id={nameId}
              type="text"
              value={name}
              placeholder="Project name"
              maxLength={80}
              required
              onChange={(event) => {
                setName(event.currentTarget.value);
                setNameEdited(true);
              }}
            />
          </label>
        </fieldset>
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
            disabled={pending || choosing || !directory || !trimmedName}
          >
            {pending ? 'Creating…' : 'Create'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
