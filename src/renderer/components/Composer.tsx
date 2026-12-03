import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ClipboardEvent,
  type FormEvent,
} from 'react';
import {
  attachmentLimits,
  attachmentMediaType,
  type Attachment,
  type ChatApi,
  type ChatComputer,
  type ChatInput,
} from '../../shared/chat';
import { readChatDraft, writeChatDraft } from '../chat-drafts';
import { describeError, useResource } from '../use-resource';
import { ComputerPicker, WorkingDirectoryPicker } from './ComputerPicker';
import { SubscriptionMeter } from './SubscriptionMeter';
import { ModelPicker } from './ModelPicker';

type DraftAttachment = Attachment & { id: string };
const noDirectory = () => Promise.resolve(undefined);

function AttachmentDismissIcon({ size }: { size: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
    >
      <path d="m5 5 10 10M15 5 5 15" />
    </svg>
  );
}

function AttachmentDropOverlay({ onFiles }: { onFiles: (files: File[]) => void }) {
  const [dragging, setDragging] = useState(false);
  const addFiles = useEffectEvent(onFiles);

  useEffect(() => {
    let entered = 0;

    function allowDrop(event: DragEvent) {
      if (!event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault();
      setDragging(true);
    }

    function enter(event: DragEvent) {
      if (!event.dataTransfer?.types.includes('Files')) return;
      entered++;
      allowDrop(event);
    }

    function reset() {
      entered = 0;
      setDragging(false);
    }

    function leave() {
      if (--entered <= 0) reset();
    }

    function drop(event: DragEvent) {
      const files = event.dataTransfer?.files;
      reset();
      if (!files?.length) return;
      event.preventDefault();
      addFiles(Array.from(files));
    }

    window.addEventListener('dragenter', enter);
    window.addEventListener('dragover', allowDrop);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragend', reset);
    window.addEventListener('blur', reset);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragover', allowDrop);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('dragend', reset);
      window.removeEventListener('blur', reset);
      window.removeEventListener('drop', drop);
    };
  }, []);

  if (!dragging) return null;
  return (
    <div className="attachment-drop-overlay" role="status">
      <svg
        aria-hidden="true"
        width="40"
        height="40"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x="3" y="3" width="18" height="18" rx="3" />
        <circle cx="8.5" cy="8.5" r="1.5" />
        <path d="m3 17 5-5 3 3 4-5 6 6" />
      </svg>
      <span>Drag an image to attach</span>
    </div>
  );
}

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
          <AttachmentDismissIcon size={20} />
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
  pinnedModel,
  onPinModel,
  conversationId,
  draftKey,
  acceptFileDrop,
  cloud,
  computer,
  onSelectComputer,
  deviceDirectories,
  busy,
  disabled,
  preparing,
  onSend,
  onQueue,
  onStop,
}: {
  agentName: string;
  currentModel?: string;
  getSubscriptionUsage: ChatApi['getSubscriptionUsage'];
  listModels?: ChatApi['listModels'];
  pinnedModel?: string;
  onPinModel?: (model?: string) => void;
  conversationId: string;
  draftKey: string;
  acceptFileDrop: boolean;
  cloud: boolean;
  computer: ChatComputer['kind'];
  onSelectComputer: (computer: ChatComputer['kind']) => void;
  deviceDirectories?: ChatApi['deviceDirectories'];
  busy: boolean;
  disabled: boolean;
  preparing: boolean;
  onSend: (input: ChatInput) => boolean;
  onQueue?: (input: ChatInput) => boolean;
  onStop: () => void;
}) {
  const [draftState, setDraft] = useState(() => ({
    key: draftKey,
    text: readChatDraft(draftKey) ?? '',
  }));
  const draft = draftState.text;
  // The pane stays mounted when a pending chat resolves to a real conversation.
  if (draftState.key !== draftKey) {
    setDraft({ key: draftKey, text: draft || (readChatDraft(draftKey) ?? '') });
  }
  const [attachments, setAttachments] = useState<DraftAttachment[]>([]);
  const [composerError, setComposerError] = useState('');
  const [reading, setReading] = useState(false);
  const readingFiles = useRef(false);
  const [model, setModel] = useState('');
  const [chosenDirectory, setChosenDirectory] = useState<string>();
  const initialDirectory = useResource(
    deviceDirectories?.get ?? noDirectory,
    deviceDirectories && !preparing ? conversationId : undefined,
  );
  const directory =
    chosenDirectory ??
    (initialDirectory.result.status === 'ready' ? initialDirectory.result.data : undefined);
  const picker = useRef<HTMLInputElement>(null);
  const hasContent = Boolean(draft.trim() || attachments.length);
  const canSubmit =
    !disabled &&
    !preparing &&
    !reading &&
    (!deviceDirectories || computer === 'cloud' || Boolean(directory)) &&
    hasContent;
  const canSend = !busy && canSubmit;
  const canQueue = busy && Boolean(onQueue) && canSubmit;

  function updateDraft(text: string) {
    setDraft({ key: draftKey, text });
    writeChatDraft(draftKey, text);
  }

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

  function pasteImages(event: ClipboardEvent<HTMLTextAreaElement>) {
    const images = Array.from(event.clipboardData.files).flatMap((file) => {
      const name = `pasted-image.${file.type.slice('image/'.length)}`;
      if (!file.type.startsWith('image/') || attachmentMediaType(name) !== file.type) return [];
      return attachmentMediaType(file.name) === file.type
        ? [file]
        : [new File([file], name, { type: file.type })];
    });
    if (!images.length) return;
    event.preventDefault();
    void addFiles(images);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSend && !canQueue) return;
    const input: ChatInput = {
      text: draft.trim(),
      attachments: attachments.map(({ name, bytes }) => ({ name, bytes })),
      model: model && model !== currentModel ? model : undefined,
      computer: cloud ? { kind: computer } : undefined,
      cwd: computer === 'device' ? directory : undefined,
    };
    const accepted = busy ? Boolean(onQueue?.(input)) : onSend(input);
    if (accepted) {
      updateDraft('');
      setAttachments([]);
      setComposerError('');
    }
  }

  return (
    <form className="composer" onSubmit={submit}>
      {acceptFileDrop && !disabled && (
        <AttachmentDropOverlay onFiles={(files) => void addFiles(files)} />
      )}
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
                  <AttachmentDismissIcon size={14} />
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
        onChange={(event) => updateDraft(event.target.value)}
        maxLength={32_000}
        rows={1}
        autoFocus={preparing}
        disabled={disabled}
        onPaste={pasteImages}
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
                disabled={disabled || busy || preparing}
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
            pinnedModel={pinnedModel}
            onPinModel={onPinModel}
            listModels={listModels}
            disabled={disabled || busy}
            onChange={setModel}
          />
        </div>
        {busy ? (
          <div className="composer-actions">
            <button
              className={canQueue ? 'stop-button' : 'send-button'}
              type="button"
              aria-label="Stop response"
              title="Stop response"
              onClick={onStop}
            >
              <span aria-hidden="true" className="stop-symbol" />
            </button>
            {canQueue && (
              <button
                className="send-button"
                type="submit"
                aria-label="Queue message"
                title="Queue message"
              >
                <span aria-hidden="true">↑</span>
              </button>
            )}
          </div>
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
