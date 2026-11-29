import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { NewAgent } from '../../shared/chat';
import { describeError } from '../use-resource';

const imageTypes = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
const maxFileSize = 8 * 1024 * 1024;

async function toAvatar(file: File) {
  if (!imageTypes.includes(file.type) || file.size > maxFileSize) {
    throw new Error('Choose a PNG, JPEG, WebP, or GIF up to 8 MB.');
  }

  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('Violet couldn’t open that picture.');
  });
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Violet couldn’t prepare that picture.');
    const square = Math.min(bitmap.width, bitmap.height);
    const x = (bitmap.width - square) / 2;
    const y = (bitmap.height - square) / 2;
    context.drawImage(bitmap, x, y, square, square, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png');
  } finally {
    bitmap.close();
  }
}

export function CreateAgentDialog({
  onClose,
  onCreate,
}: {
  onClose: () => void;
  onCreate: (input: NewAgent) => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const nameField = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState<string>();
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  const [reading, setReading] = useState(false);

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    nameField.current?.focus();
  }, []);

  async function pickPhoto(file: File) {
    setReading(true);
    setError(undefined);
    try {
      setAvatar(await toAvatar(file));
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      setReading(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || reading || !name.trim()) return;
    setPending(true);
    setError(undefined);
    try {
      await onCreate({ name: name.trim(), avatar });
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
      aria-labelledby="create-agent-title"
      onClose={onClose}
      onCancel={(event) => {
        if (pending) event.preventDefault();
      }}
    >
      <header className="agent-dialog-header">
        <h2 id="create-agent-title">Create an agent</h2>
        <button
          type="button"
          className="dialog-close"
          aria-label="Close"
          disabled={pending}
          onClick={() => dialog.current?.close()}
        >
          ×
        </button>
      </header>
      <form onSubmit={(event) => void submit(event)}>
        <div className="agent-dialog-fields">
          <button
            type="button"
            className="agent-photo"
            aria-label={avatar ? 'Change profile picture' : 'Choose profile picture'}
            title={avatar ? 'Change profile picture' : 'Choose profile picture'}
            disabled={pending || reading}
            onClick={() => fileInput.current?.click()}
          >
            {avatar ? <img src={avatar} alt="" /> : <span aria-hidden="true">+</span>}
          </button>
          <input
            ref={fileInput}
            type="file"
            accept={imageTypes.join(',')}
            hidden
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file) void pickPhoto(file);
            }}
          />
          <input
            ref={nameField}
            type="text"
            aria-label="Agent name"
            placeholder="Agent name"
            required
            maxLength={80}
            disabled={pending}
            value={name}
            onChange={(event) => setName(event.currentTarget.value)}
          />
        </div>
        {error && (
          <p className="inline-error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button
            className="settings-action settings-action-primary"
            type="submit"
            disabled={pending || reading || !name.trim()}
          >
            {pending ? 'Creating…' : 'Create'}
          </button>
          <button
            className="settings-action"
            type="button"
            disabled={pending}
            onClick={() => dialog.current?.close()}
          >
            Cancel
          </button>
        </div>
      </form>
    </dialog>
  );
}
