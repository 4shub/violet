import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  attachmentLimits,
  attachmentMediaType,
  type Attachment,
  type ChatApi,
  type ChatInput,
} from '../../shared/chat';
import { describeError } from '../use-resource';
import { SubscriptionMeter } from './SubscriptionMeter';
import { ModelPicker } from './ModelPicker';

type DraftAttachment = Attachment & { id: string };

export function Composer({
  agentName,
  currentModel,
  getSubscriptionUsage,
  listModels,
  busy,
  disabled,
  onSend,
  onStop,
}: {
  agentName: string;
  currentModel?: string;
  getSubscriptionUsage: ChatApi['getSubscriptionUsage'];
  listModels: ChatApi['listModels'];
  busy: boolean;
  disabled: boolean;
  onSend: (input: ChatInput) => boolean;
  onStop: () => void;
}) {
  const [draft, setDraft] = useState('');
  const [attachments, setAttachments] = useState<DraftAttachment[]>([]);
  const [fileError, setFileError] = useState('');
  const [reading, setReading] = useState(false);
  const [model, setModel] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  const canSend = !busy && !disabled && !reading && Boolean(draft.trim() || attachments.length);

  async function addFiles(event: ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = '';
    if (!selected.length) return;
    setFileError('');
    setReading(true);
    try {
      if (selected.length + attachments.length > attachmentLimits.count) {
        throw new Error(`Attach at most ${attachmentLimits.count} files.`);
      }
      const total = attachments.reduce((size, item) => size + item.bytes.byteLength, 0);
      if (selected.reduce((size, file) => size + file.size, total) > attachmentLimits.totalBytes) {
        throw new Error('Attachments must total 6 MB or less.');
      }
      const added = await Promise.all(
        selected.map(async (file): Promise<DraftAttachment> => {
          if (!attachmentMediaType(file.name) && file.size > attachmentLimits.textBytes) {
            throw new Error(`${file.name} exceeds the 128 KB limit for text files.`);
          }
          return { id: crypto.randomUUID(), name: file.name, bytes: await file.arrayBuffer() };
        }),
      );
      setAttachments((current) => [...current, ...added]);
    } catch (error) {
      setFileError(describeError(error));
    } finally {
      setReading(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSend) return;
    const sent = onSend({
      text: draft.trim(),
      attachments: attachments.map(({ name, bytes }) => ({ name, bytes })),
      model: model && model !== currentModel ? model : undefined,
    });
    if (sent) {
      setDraft('');
      setAttachments([]);
      setFileError('');
    }
  }

  return (
    <form className="composer" onSubmit={submit}>
      <textarea
        aria-label={`Message ${agentName}`}
        placeholder={`Message ${agentName}…`}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        maxLength={32_000}
        rows={1}
        disabled={disabled}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }
        }}
      />
      {attachments.length > 0 && (
        <ul className="composer-attachments" aria-label="Attachments">
          {attachments.map(({ id, name }) => (
            <li key={id}>
              <span title={name}>{name}</span>
              <button
                type="button"
                aria-label={`Remove ${name}`}
                onClick={() => {
                  setAttachments((current) => current.filter((item) => item.id !== id));
                  setFileError('');
                }}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      {fileError && (
        <p className="inline-error" role="alert">
          {fileError}
        </p>
      )}
      <div className="composer-toolbar">
        <input
          type="file"
          ref={picker}
          hidden
          multiple
          onChange={(event) => void addFiles(event)}
        />
        <button
          className="attachment-button"
          type="button"
          aria-label="Add image or file"
          title="Add an image or UTF-8 text file"
          disabled={disabled || reading || attachments.length >= attachmentLimits.count}
          onClick={() => picker.current?.click()}
        >
          <span aria-hidden="true">+</span>
        </button>
        <div className="composer-model">
          <SubscriptionMeter
            model={model || currentModel}
            load={getSubscriptionUsage}
            busy={busy}
          />
          <ModelPicker
            currentModel={currentModel}
            model={model}
            listModels={listModels}
            disabled={disabled || busy}
            onChange={setModel}
          />
        </div>
        {busy ? (
          <button
            className="send-button"
            type="button"
            aria-label="Stop response"
            title="Stop response"
            onClick={onStop}
          >
            <span aria-hidden="true" className="stop-symbol" />
          </button>
        ) : (
          <button
            className="send-button"
            type="submit"
            aria-label="Send message"
            title="Send message"
            disabled={!canSend}
          >
            <span aria-hidden="true">↑</span>
          </button>
        )}
      </div>
    </form>
  );
}
