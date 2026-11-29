import { useEffect, useId, useRef, useState } from 'react';
import type { ConnectedProvider } from '../../shared/chat';
import { describeError } from '../use-resource';

export function DisconnectProviderDialog({
  provider,
  onClose,
  onConfirm,
}: {
  provider: ConnectedProvider;
  onClose: (confirmed: boolean) => void;
  onConfirm: () => Promise<void>;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  async function disconnect() {
    if (pending) return;
    setPending(true);
    setError('');
    try {
      await onConfirm();
      dialog.current?.close('confirmed');
    } catch (failure) {
      setError(describeError(failure));
      setPending(false);
    }
  }

  return (
    <dialog
      className="app-dialog"
      ref={dialog}
      aria-labelledby={id}
      aria-describedby={`${id}-description`}
      onClose={(event) => onClose(event.currentTarget.returnValue === 'confirmed')}
      onCancel={(event) => {
        if (pending) event.preventDefault();
      }}
    >
      <h2 id={id}>Disconnect provider</h2>
      <p id={`${id}-description`}>
        Disconnect {provider.name} ({provider.providerName})? Its models will be unavailable until
        you reconnect it.
      </p>
      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-actions">
        <button
          className="settings-action"
          type="button"
          disabled={pending}
          onClick={() => dialog.current?.close()}
        >
          Cancel
        </button>
        <button
          className="settings-action destructive-action"
          type="button"
          disabled={pending}
          onClick={() => void disconnect()}
        >
          {pending ? 'Disconnecting…' : 'Disconnect'}
        </button>
      </div>
    </dialog>
  );
}
