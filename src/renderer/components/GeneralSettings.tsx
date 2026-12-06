import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import {
  cloudApiKeyNameLimit,
  cloudApiKeyProfileLimit,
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
            <strong>{account.multipleApiKeys ? 'Letta API Keys' : 'Letta API Key'}</strong>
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
            {account.multipleApiKeys ? 'Update API Keys' : 'Update API Key'}
          </button>
        </div>
      )}
      {isEditing ? (
        <CloudApiKeyDialog
          account={account}
          onSave={onUpdate}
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
  account,
  prompt = false,
  onSave,
  onClose,
}: {
  account?: CloudAccountStatus;
  prompt?: boolean;
  onSave: (change: CloudAccountChange) => Promise<void>;
  onClose: () => void;
}) {
  const id = useId();
  const optionsId = useId();
  const savedMode = Boolean(account?.multipleApiKeys);
  const [multiple, setMultiple] = useState(savedMode);
  const [rows, setRows] = useState<Array<{ id: number; name: string; workspaceId?: string }>>(
    () => {
      const saved = account?.apiKeys ?? [];
      return saved.length
        ? saved.map((key, id) => ({ ...key, id }))
        : [{ id: 0, name: '', workspaceId: undefined }];
    },
  );
  const nextRow = useRef(rows.length);
  const focusRow = useRef<number>(-1);
  const optionsButton = useRef<HTMLButtonElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  async function save(change: CloudAccountChange) {
    if (pending) return;
    setPending(true);
    setError('');
    try {
      await onSave(change);
      dialog.current?.close();
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      setPending(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const field = (name: string) => {
      const value = data.get(name);
      return typeof value === 'string' ? value.trim() : '';
    };
    if (multiple) {
      void save({
        multipleApiKeys: true,
        selectCloud: prompt ? true : undefined,
        apiKeys: rows.map(({ id, workspaceId }) => ({
          workspaceId,
          name: field(`name-${id}`),
          apiKey: field(`key-${id}`) || undefined,
        })),
      });
    } else {
      const apiKey = field('apiKey');
      void save(
        savedMode
          ? { multipleApiKeys: false, apiKey: apiKey || undefined }
          : { apiKey, selectCloud: prompt ? true : undefined },
      );
    }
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
      <div className="cloud-key-header">
        <h2 id={id}>
          {prompt ? 'Add Letta API Key' : multiple ? 'Update API Keys' : 'Update API Key'}
        </h2>
        {!prompt && (
          <>
            <button
              ref={optionsButton}
              type="button"
              className="cloud-key-icon-action"
              aria-label="API key options"
              title="API key options"
              popoverTarget={optionsId}
              disabled={pending}
            >
              <span aria-hidden="true">…</span>
            </button>
            <div id={optionsId} popover="auto" className="environment-popover cloud-key-options">
              <button
                type="button"
                className="environment-option"
                popoverTarget={optionsId}
                popoverTargetAction="hide"
                onClick={() => {
                  setMultiple(!multiple);
                  setError('');
                  optionsButton.current?.focus();
                }}
              >
                {multiple ? 'Disable' : 'Enable'} multiple API key mode
              </button>
            </div>
          </>
        )}
      </div>
      <form onSubmit={submit}>
        {prompt && (
          <p className="cloud-key-help">
            Enter your Letta API key to open Cloud agents.{' '}
            <a href={lettaApiKeysUrl} target="_blank" rel="noopener noreferrer">
              Manage your API Keys
            </a>
          </p>
        )}
        {multiple ? (
          <div className="cloud-key-profiles">
            {rows.map(({ id, name, workspaceId }, index) => (
              <div className="cloud-key-profile" key={id}>
                <label className="cloud-api-key-field">
                  {index === 0 && <span aria-hidden="true">Name</span>}
                  <input
                    ref={(input) => {
                      if (input && focusRow.current === id) {
                        focusRow.current = -1;
                        input.focus();
                      }
                    }}
                    name={`name-${id}`}
                    aria-label={`API key ${index + 1} name`}
                    placeholder="Name"
                    defaultValue={name}
                    maxLength={cloudApiKeyNameLimit}
                    disabled={pending}
                    required
                  />
                </label>
                <label className="cloud-api-key-field">
                  {index === 0 && <span aria-hidden="true">Letta API Key</span>}
                  <input
                    name={`key-${id}`}
                    aria-label={`API key ${index + 1} value`}
                    type="password"
                    autoComplete="off"
                    placeholder={workspaceId ? 'Saved key' : 'API key'}
                    maxLength={4096}
                    disabled={pending}
                    required={!workspaceId}
                  />
                </label>
                <button
                  type="button"
                  className="cloud-key-icon-action"
                  aria-label={`Remove API key ${index + 1}`}
                  disabled={pending || (prompt && rows.length === 1)}
                  onClick={() => setRows((rows) => rows.filter((row) => row.id !== id))}
                >
                  <span aria-hidden="true">×</span>
                </button>
              </div>
            ))}
            <button
              type="button"
              className="settings-action cloud-key-add"
              aria-label="Add API key"
              title="Add API key"
              disabled={pending || rows.length >= cloudApiKeyProfileLimit}
              onClick={() => {
                const id = nextRow.current++;
                focusRow.current = id;
                setRows((rows) => [...rows, { id, name: '', workspaceId: undefined }]);
              }}
            >
              <span aria-hidden="true">+</span>
            </button>
          </div>
        ) : (
          <>
            {savedMode && (
              <p className="cloud-key-help">
                The active key stays in use. Other saved keys will be available when you re-enable
                multiple API key mode.
              </p>
            )}
            <label className="cloud-api-key-field">
              Letta API Key
              <input
                name="apiKey"
                type="password"
                autoComplete="off"
                maxLength={4096}
                placeholder={savedMode && account?.hasApiKey ? 'Saved key' : undefined}
                disabled={pending}
                required={!savedMode}
                autoFocus
              />
            </label>
          </>
        )}
        {error && (
          <p className="inline-error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          {!savedMode && !multiple && account?.hasApiKey && (
            <button
              type="button"
              className="settings-action destructive-action"
              disabled={pending}
              onClick={() => void save({ apiKey: null })}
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
