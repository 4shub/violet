import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import {
  lettaApiKeysUrl,
  type CloudAccountChange,
  type CloudAccountStatus,
} from '../../shared/chat';
import { describeError, type Resource } from '../use-resource';
import { ConnectionTypePicker } from './ConnectionTypePicker';
import { PaneMessage } from './PaneMessage';

export function GeneralSettings({
  result,
  onRetry,
  onUpdate,
}: {
  result: Resource<CloudAccountStatus>;
  onRetry: () => void;
  onUpdate: (change: CloudAccountChange) => Promise<void>;
}) {
  const id = useId();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [isEditing, setIsEditing] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);
  const account = result.status === 'ready' ? result.data : undefined;

  async function update(change: CloudAccountChange) {
    setPending(true);
    setError('');
    try {
      await onUpdate(change);
      return true;
    } catch (failure) {
      setError(describeError(failure));
      return false;
    } finally {
      setPending(false);
    }
  }

  if (result.status === 'error') {
    return (
      <PaneMessage title="Couldn’t load General Settings" onRetry={onRetry}>
        {result.message}
      </PaneMessage>
    );
  }

  return (
    <>
      <div className="general-settings-row">
        <strong id={id}>Connection Type</strong>
        <ConnectionTypePicker
          labelId={id}
          value={account?.connectionType ?? 'Local'}
          disabled={!account}
          onChange={(connectionType) => {
            if (!pending) void update({ connectionType });
          }}
        />
      </div>
      {account && account.connectionType !== 'Local' && (
        <div className="general-settings-row general-settings-api-key">
          <div>
            <strong>Letta API Key</strong>
            <a href={lettaApiKeysUrl} target="_blank" rel="noopener noreferrer">
              Manage your API Keys
            </a>
          </div>
          <button
            ref={editButton}
            type="button"
            className="settings-action"
            disabled={pending}
            onClick={() => {
              setError('');
              setIsEditing(true);
            }}
          >
            Update API Key
          </button>
        </div>
      )}
      {isEditing ? (
        <CloudApiKeyDialog
          hasApiKey={account?.hasApiKey ?? false}
          onSave={(apiKey) => onUpdate({ apiKey })}
          onClose={() => {
            setError('');
            setIsEditing(false);
            editButton.current?.focus();
          }}
        />
      ) : (
        error && (
          <p className="inline-error" role="alert">
            {error}
          </p>
        )
      )}
    </>
  );
}

export function CloudApiKeyDialog({
  hasApiKey,
  prompt = false,
  onSave,
  onClose,
}: {
  hasApiKey: boolean;
  prompt?: boolean;
  onSave: (key: string | null) => Promise<void>;
  onClose: () => void;
}) {
  const id = useId();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  async function save(key: string | null) {
    if (pending) return;
    setPending(true);
    setError('');
    try {
      await onSave(key);
      dialog.current?.close();
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      setPending(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const key = new FormData(event.currentTarget).get('apiKey');
    if (typeof key === 'string') void save(key);
  }

  return (
    <dialog
      ref={dialog}
      className="app-dialog"
      aria-labelledby={id}
      onClose={onClose}
      onCancel={(event) => {
        if (pending) event.preventDefault();
      }}
    >
      <h2 id={id}>{prompt ? 'Add Letta API Key' : 'Update API Key'}</h2>
      <form onSubmit={submit}>
        {prompt && (
          <p className="cloud-key-help">
            Enter your Letta API key to open Cloud agents.{' '}
            <a href={lettaApiKeysUrl} target="_blank" rel="noopener noreferrer">
              Manage your API Keys
            </a>
          </p>
        )}
        <label className="cloud-api-key-field">
          Letta API Key
          <input name="apiKey" type="password" autoComplete="off" maxLength={4096} required />
        </label>
        {error && (
          <p className="inline-error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          {hasApiKey && (
            <button
              type="button"
              className="settings-action destructive-action"
              disabled={pending}
              onClick={() => void save(null)}
            >
              Remove key
            </button>
          )}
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
            disabled={pending}
          >
            {pending ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
