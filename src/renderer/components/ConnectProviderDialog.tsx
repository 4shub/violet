import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ChatApi, ProviderOption } from '../../shared/chat';
import { describeError, useResource } from '../use-resource';
import { PaneMessage } from './PaneMessage';
import { ProviderPicker, ProviderPickerSkeleton } from './ProviderPicker';

function ProviderForm({
  provider,
  connect,
  cancelSignIn,
  onConnected,
  onBack,
  pending,
  setPending,
}: {
  provider: ProviderOption;
  connect: ChatApi['connectProvider'];
  cancelSignIn: ChatApi['cancelProviderSignIn'];
  onConnected: (name: string) => void;
  onBack: () => void;
  pending: boolean;
  setPending: (pending: boolean) => void;
}) {
  const [authId, setAuthId] = useState(provider.authMethods[0]?.id ?? '');
  const [error, setError] = useState('');
  const method = provider.authMethods.find(({ id }) => id === authId);
  const fields = method?.fields ?? provider.fields;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget);
    setPending(true);
    setError('');
    try {
      await connect({
        providerId: provider.id,
        authMethodId: method?.id,
        fields: Object.fromEntries(
          fields.map(({ key }) => {
            const value = data.get(key);
            return [key, typeof value === 'string' ? value.trim() : ''];
          }),
        ),
      });
    } catch (error) {
      setError(describeError(error));
      setPending(false);
      return;
    }
    onConnected(provider.name);
  }

  return (
    <form onSubmit={(event) => void submit(event)}>
      <fieldset disabled={pending}>
        <p className="model-settings-note">{provider.description}</p>
        <label>
          Provider name
          <input value={provider.baseName} readOnly />
        </label>
        {provider.authMethods.length > 0 && (
          <label>
            Authentication method
            <select
              value={authId}
              onChange={({ target }) => {
                setAuthId(target.value);
                setError('');
              }}
            >
              {provider.authMethods.map(({ id, label }) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
        {fields.map(({ key, label, secret, required, placeholder }) => (
          <label key={`${authId}:${key}`}>
            <span>
              {label}
              {required === false && <small> (optional)</small>}
            </span>
            <input
              name={key}
              type={secret ? 'password' : 'text'}
              autoComplete="off"
              spellCheck={false}
              required={required !== false}
              placeholder={placeholder}
            />
          </label>
        ))}
      </fieldset>
      {pending && provider.browserSignIn && (
        <p className="provider-empty" role="status">
          Waiting for browser sign-in…
        </p>
      )}
      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-actions">
        {pending && provider.browserSignIn ? (
          <button
            className="settings-action"
            type="button"
            onClick={() => {
              void cancelSignIn().catch((failure: unknown) => setError(describeError(failure)));
            }}
          >
            Cancel sign-in
          </button>
        ) : (
          <button className="settings-action" type="button" disabled={pending} onClick={onBack}>
            Back
          </button>
        )}
        <button
          className="settings-action settings-action-primary"
          type="submit"
          disabled={pending}
        >
          {pending ? 'Connecting…' : provider.browserSignIn ? 'Sign in with ChatGPT' : 'Connect'}
        </button>
      </div>
    </form>
  );
}

export function ConnectProviderDialog({
  api,
  onClose,
  onConnected,
}: {
  api: Pick<ChatApi, 'listProviders' | 'connectProvider' | 'cancelProviderSignIn'>;
  onClose: () => void;
  onConnected: (name: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [provider, setProvider] = useState<ProviderOption>();
  const [pending, setPending] = useState(false);
  const { result, refresh } = useResource(api.listProviders, 'providers');
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  const hasProviders = result.status === 'ready' && result.data.length > 0;
  function close() {
    dialog.current?.close();
  }

  return (
    <dialog
      ref={dialog}
      className="app-dialog provider-dialog"
      aria-labelledby="connect-provider-title"
      onClose={onClose}
      onCancel={(event) => {
        if (pending) event.preventDefault();
      }}
    >
      <h2 id="connect-provider-title">{provider?.name ?? 'Connect provider'}</h2>
      {result.status === 'loading' && <ProviderPickerSkeleton />}
      {result.status === 'error' && (
        <PaneMessage title="Couldn’t load providers" onRetry={refresh}>
          {result.message}
        </PaneMessage>
      )}
      {result.status === 'ready' && !hasProviders && (
        <p>No more providers available for local setup.</p>
      )}
      {provider && provider.connectedNames.length > 0 && (
        <>
          <p>
            {provider.browserSignIn
              ? 'You are already connected to this subscription.'
              : `Connected as ${provider.connectedNames.join(', ')}.`}
          </p>
          <div className="dialog-actions">
            <button
              className="settings-action"
              type="button"
              onClick={() => setProvider(undefined)}
            >
              Back
            </button>
          </div>
        </>
      )}
      {provider && provider.connectedNames.length === 0 && (
        <ProviderForm
          provider={provider}
          connect={api.connectProvider}
          cancelSignIn={api.cancelProviderSignIn}
          onBack={() => setProvider(undefined)}
          pending={pending}
          setPending={setPending}
          onConnected={(name) => {
            onConnected(name);
            close();
          }}
        />
      )}
      {!provider && result.status === 'ready' && hasProviders && (
        <ProviderPicker providers={result.data} onSelect={setProvider} />
      )}
      {!provider && (
        <div className="dialog-actions">
          <button className="settings-action" type="button" onClick={close}>
            Cancel
          </button>
        </div>
      )}
    </dialog>
  );
}
