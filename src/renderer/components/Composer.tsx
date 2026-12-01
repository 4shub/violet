import { useCallback, useEffect, useEffectEvent, useRef, useState, type FormEvent } from 'react';
import {
  attachmentLimits,
  attachmentMediaType,
  type Attachment,
  type ChatApi,
  type ChatComputer,
  type ChatInput,
} from '../../shared/chat';
import { describeError, useResource } from '../use-resource';
import { ComputerPicker, WorkingDirectoryPicker } from './ComputerPicker';
import { SubscriptionMeter } from './SubscriptionMeter';
import { ModelPicker } from './ModelPicker';

type DraftAttachment = Attachment & { id: string };
const noDirectory = () => Promise.resolve(undefined);

function ImagePreview({ name, bytes, mediaType }: Attachment & { mediaType: string }) {
  const [failed, setFailed] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const expandedImage = useRef<HTMLImageElement>(null);
  const imageUrl = useRef('');
  const attachImage = useCallback(
    (image: HTMLImageElement) => {
      const url = URL.createObjectURL(new Blob([bytes], { type: mediaType }));
      imageUrl.current = url;
      image.src = url;
      return () => URL.revokeObjectURL(url);
    },
    [bytes, mediaType],
  );

  if (failed) return <span title={name}>{name}</span>;
  return (
    <>
      <button
        className="composer-image-open"
        type="button"
        aria-label={`Preview ${name}`}
        aria-haspopup="dialog"
        title={name}
        onClick={() => {
          if (!expandedImage.current) return;
          expandedImage.current.src = imageUrl.current;
          dialog.current?.showModal();
        }}
      >
        <img ref={attachImage} alt={name} onError={() => setFailed(true)} />
      </button>
      <dialog
        className="composer-image-dialog"
        ref={dialog}
        aria-label={`Image preview: ${name}`}
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
      >
        <img ref={expandedImage} alt={name} />
        <button
          type="button"
          aria-label="Close image preview"
          onClick={() => dialog.current?.close()}
        >
          <span aria-hidden="true">×</span>
        </button>
      </dialog>
    </>
  );
}

export function Composer({
  agentName,
  currentModel,
  getSubscriptionUsage,
  listModels,
  conversationId,
  acceptFileDrop,
  cloud,
  computer,
  onSelectComputer,
  deviceDirectories,
  busy,
  disabled,
  onSend,
  onStop,
}: {
  agentName: string;
  currentModel?: string;
  getSubscriptionUsage: ChatApi['getSubscriptionUsage'];
  listModels?: ChatApi['listModels'];
  conversationId: string;
  acceptFileDrop: boolean;
  cloud: boolean;
  computer: ChatComputer['kind'];
  onSelectComputer: (computer: ChatComputer['kind']) => void;
  deviceDirectories?: ChatApi['deviceDirectories'];
  busy: boolean;
  disabled: boolean;
  onSend: (input: ChatInput) => boolean;
  onStop: () => void;
}) {
  const [draft, setDraft] = useState('');
  const [attachments, setAttachments] = useState<DraftAttachment[]>([]);
  const [composerError, setComposerError] = useState('');
  const [reading, setReading] = useState(false);
  const readingFiles = useRef(false);
  const [model, setModel] = useState('');
  const [chosenDirectory, setChosenDirectory] = useState<string>();
  const initialDirectory = useResource(
    deviceDirectories?.get ?? noDirectory,
    deviceDirectories ? conversationId : undefined,
  );
  const directory =
    chosenDirectory ??
    (initialDirectory.result.status === 'ready' ? initialDirectory.result.data : undefined);
  const picker = useRef<HTMLInputElement>(null);
  const canSend =
    !busy &&
    !disabled &&
    !reading &&
    (!deviceDirectories || computer === 'cloud' || Boolean(directory)) &&
    Boolean(draft.trim() || attachments.length);

  async function addFiles(selected: File[]) {
    if (!selected.length || disabled || readingFiles.current) return;
    readingFiles.current = true;
    setComposerError('');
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
      setComposerError(describeError(error));
    } finally {
      readingFiles.current = false;
      setReading(false);
    }
  }

  const addDroppedFiles = useEffectEvent((files: File[]) => void addFiles(files));
  useEffect(() => {
    if (!acceptFileDrop) return;

    function allowFileDrop(event: DragEvent) {
      if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
    }

    function attachDroppedFiles(event: DragEvent) {
      const files = event.dataTransfer?.files;
      if (!files?.length) return;
      event.preventDefault();
      addDroppedFiles(Array.from(files));
    }

    window.addEventListener('dragover', allowFileDrop);
    window.addEventListener('drop', attachDroppedFiles);
    return () => {
      window.removeEventListener('dragover', allowFileDrop);
      window.removeEventListener('drop', attachDroppedFiles);
    };
  }, [acceptFileDrop]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSend) return;
    const sent = onSend({
      text: draft.trim(),
      attachments: attachments.map(({ name, bytes }) => ({ name, bytes })),
      model: model && model !== currentModel ? model : undefined,
      computer: cloud ? { kind: computer } : undefined,
      cwd: computer === 'device' ? directory : undefined,
    });
    if (sent) {
      setDraft('');
      setAttachments([]);
      setComposerError('');
    }
  }

  return (
    <form className="composer" onSubmit={submit}>
      {attachments.length > 0 && (
        <ul className="composer-attachments" aria-label="Attachments">
          {attachments.map(({ id, name, bytes }) => {
            const mediaType = attachmentMediaType(name);
            return (
              <li key={id} className={mediaType ? 'composer-image-attachment' : 'composer-file'}>
                {mediaType ? (
                  <ImagePreview name={name} bytes={bytes} mediaType={mediaType} />
                ) : (
                  <span title={name}>{name}</span>
                )}
                <button
                  className="attachment-remove"
                  type="button"
                  aria-label={`Remove ${name}`}
                  onClick={() => {
                    setAttachments((current) => current.filter((item) => item.id !== id));
                    setComposerError('');
                  }}
                >
                  <span aria-hidden="true">×</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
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
      {composerError && (
        <p className="inline-error" role="alert">
          {composerError}
        </p>
      )}
      <div className="composer-toolbar">
        <input
          type="file"
          ref={picker}
          hidden
          multiple
          onChange={(event) => {
            const files = Array.from(event.currentTarget.files ?? []);
            event.currentTarget.value = '';
            void addFiles(files);
          }}
        />
        <button
          className="attachment-button"
          type="button"
          aria-label="Add image or file"
          title="Add an image or UTF-8 text file"
          disabled={disabled || reading || attachments.length >= attachmentLimits.count}
          onClick={() => picker.current?.click()}
        >
          <svg
            className="environment-icon"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M10 4v12M4 10h12" />
          </svg>
        </button>
        {deviceDirectories && (
          <>
            {cloud && (
              <ComputerPicker
                computer={computer}
                disabled={disabled || busy}
                onChange={onSelectComputer}
              />
            )}
            {computer === 'device' && (
              <WorkingDirectoryPicker
                conversationId={conversationId}
                directories={deviceDirectories}
                directory={directory}
                disabled={disabled || busy}
                onChange={setChosenDirectory}
                onError={setComposerError}
              />
            )}
          </>
        )}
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
