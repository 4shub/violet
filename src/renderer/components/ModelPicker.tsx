import { useId, useRef } from 'react';
import type { ChatApi } from '../../shared/chat';
import { useResource } from '../use-resource';

export function ModelPicker({
  currentModel,
  model,
  listModels,
  disabled,
  onChange,
}: {
  currentModel?: string;
  model: string;
  listModels: ChatApi['listModels'];
  disabled: boolean;
  onChange: (model: string) => void;
}) {
  const id = useId();
  const popover = useRef<HTMLDivElement>(null);
  const { result: catalog, refresh } = useResource(listModels, 'available');
  const models = catalog.status === 'ready' ? catalog.data : [];
  const selected = model || currentModel || '';
  const currentLabel = models.find(({ handle }) => handle === selected)?.label || selected;

  function choose(handle: string) {
    onChange(handle);
    popover.current?.hidePopover();
  }

  return (
    <>
      <button
        className="model-button"
        type="button"
        aria-label="Choose model"
        title={currentLabel || 'Choose model'}
        popoverTarget={id}
        disabled={disabled}
      >
        <span className="model-symbol" aria-hidden="true" />
      </button>
      <div
        id={id}
        ref={popover}
        popover="auto"
        role="group"
        aria-label="Available models"
        className="model-popover"
        onToggle={(event) => {
          if (event.newState === 'open') refresh();
        }}
      >
        <p className="model-popover-title">Models</p>
        {catalog.status === 'loading' && <p role="status">Loading models…</p>}
        {catalog.status === 'error' && <p role="status">Couldn’t load models.</p>}
        {catalog.status === 'ready' && models.length === 0 && (
          <p role="status">No models available.</p>
        )}
        {models.length > 0 && (
          <ul>
            {!models.some(({ handle }) => handle === currentModel) && (
              <li>
                <button type="button" aria-pressed={!model} onClick={() => choose('')}>
                  {currentModel || 'Current model'}
                </button>
              </li>
            )}
            {models.map(({ handle, label }) => (
              <li key={handle}>
                <button
                  type="button"
                  aria-pressed={selected === handle}
                  onClick={() => choose(handle)}
                >
                  <span>{label || handle}</span>
                  {label && label !== handle && <small>{handle}</small>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
