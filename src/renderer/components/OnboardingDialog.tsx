import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import violetIcon from '../../../assets/app-icon/violet.png?inline';
import { lettaApiKeysUrl, type CloudAccountChange, type ConnectionType } from '../../shared/chat';
import { describeError } from '../use-resource';
import { ConnectionTypePicker } from './ConnectionTypePicker';

export function OnboardingDialog({
  onComplete,
}: {
  onComplete: (change: CloudAccountChange) => Promise<void>;
}) {
  const title = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [welcome, setWelcome] = useState(true);
  const [connectionType, setConnectionType] = useState<ConnectionType>('Local');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const showKey = connectionType !== 'Local';

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  useEffect(() => {
    dialog.current
      ?.querySelector<HTMLElement>(welcome ? 'button[type="submit"]' : 'input:checked')
      ?.focus();
  }, [welcome]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (welcome) {
      setWelcome(false);
      return;
    }

    const data = new FormData(event.currentTarget);
    const key = data.get('apiKey');
    const apiKey = typeof key === 'string' ? key.trim() : '';
    if (connectionType !== 'Local' && !apiKey) {
      setError('Enter your Letta API key to continue.');
      return;
    }
    setPending(true);
    setError('');
    try {
      await onComplete(
        connectionType === 'Local' ? { connectionType } : { connectionType, apiKey },
      );
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      setPending(false);
    }
  }

  return (
    <dialog
      className="app-dialog onboarding-dialog"
      ref={dialog}
      aria-labelledby={title}
      onCancel={(event) => event.preventDefault()}
    >
      {!welcome && (
        <button
          type="button"
          className="onboarding-back"
          aria-label="Back to welcome"
          disabled={pending}
          onClick={() => {
            setError('');
            setWelcome(true);
          }}
        >
          <span className="window-chevron" aria-hidden="true" />
        </button>
      )}
      <form onSubmit={(event) => void submit(event)}>
        <div className="onboarding-content">
          <img src={violetIcon} alt="" className="onboarding-icon" />
          <h2 id={title}>{welcome ? 'Welcome to Violet' : 'How do you use Letta?'}</h2>
          {welcome ? (
            <p>Violet is an open-source client for Letta.</p>
          ) : (
            <>
              <ConnectionTypePicker
                labelId={title}
                value={connectionType}
                disabled={pending}
                onChange={(type) => {
                  setConnectionType(type);
                  setError('');
                }}
              />
              <div className="onboarding-key" inert={!showKey}>
                <label className="cloud-api-key-field">
                  Letta API Key
                  <input
                    name="apiKey"
                    type="password"
                    autoComplete="off"
                    maxLength={4096}
                    required={showKey}
                    disabled={pending || !showKey}
                  />
                </label>
                <a href={lettaApiKeysUrl} target="_blank" rel="noopener noreferrer">
                  Get a Letta API key
                </a>
              </div>
            </>
          )}
          {error && (
            <p className="inline-error" role="alert">
              {error}
            </p>
          )}
        </div>
        <button
          type="submit"
          className="settings-action settings-action-primary"
          disabled={pending}
        >
          {pending ? (
            'Connecting…'
          ) : (
            <>
              Continue <span aria-hidden="true">→</span>
            </>
          )}
        </button>
      </form>
    </dialog>
  );
}
