import { useCallback, useId, useRef, useState } from 'react';
import { modelProviderId, type ChatApi, type ChatModel } from '../../shared/chat';
import { useResource } from '../use-resource';
import { ProviderLogo } from './ProviderLogo';

const modelCacheMs = 30_000;
type ModelOption = ChatModel & { choice?: string };

export function ModelPicker({
  currentModel,
  model,
  listModels,
  pinnedModel,
  onPinModel,
  disabled,
  onChange,
}: {
  currentModel?: string;
  model: string;
  listModels?: ChatApi['listModels'];
  pinnedModel?: string;
  onPinModel?: (model?: string) => void;
  disabled: boolean;
  onChange: (model: string) => void;
}) {
  const id = useId();
  const popover = useRef<HTMLDivElement>(null);
  const hint = useRef<HTMLSpanElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const lastRequest = useRef(0);
  const loadModels = useCallback(() => {
    lastRequest.current = Date.now();
    return listModels?.() ?? Promise.resolve([]);
  }, [listModels]);
  const { result: catalog, refresh } = useResource(
    loadModels,
    listModels ? 'available' : undefined,
    undefined,
    { keepReady: true },
  );
  const models = catalog.status === 'ready' ? catalog.data : [];
  const selected = model || currentModel || '';
  const currentLabel = models.find(({ handle }) => handle === selected)?.label || selected;
  const tooltip = currentLabel || 'Choose model';
  const terms = query.trim().toLowerCase().split(/\s+/);

  function showHint() {
    if (!popover.current?.matches(':popover-open')) hint.current?.showPopover();
  }

  function hideHint() {
    hint.current?.hidePopover();
  }

  function matchesSearch(label: string) {
    const text = label.toLowerCase();
    return terms.every((term) => text.includes(term));
  }

  const handles = new Set(models.map(({ handle }) => handle));
  const options: ModelOption[] = models.map((item) => ({ ...item, choice: item.handle }));
  if (
    !handles.has(currentModel ?? '') &&
    (models.length || (pinnedModel === currentModel && pinnedModel))
  ) {
    options.unshift({
      handle: currentModel ?? '',
      label: currentModel || 'Current model',
      choice: '',
    });
  }
  for (const handle of new Set([model, pinnedModel])) {
    if (handle && handle !== currentModel && !handles.has(handle)) {
      options.push({ handle, label: handle, choice: handle === model ? model : undefined });
    }
  }
  const matches = options
    .filter(({ handle, label }) => matchesSearch(`${label} ${handle}`))
    .sort((a, b) => Number(b.handle === selected) - Number(a.handle === selected));

  function choose(handle: string) {
    onChange(handle);
    popover.current?.hidePopover();
  }

  return (
    <>
      <div
        className="model-control"
        onPointerEnter={(event) => {
          if (event.pointerType !== 'touch') showHint();
        }}
        onPointerLeave={(event) => {
          if (!event.currentTarget.querySelector(':focus-visible')) hideHint();
        }}
      >
        <button
          className="model-button"
          type="button"
          aria-label="Choose model"
          popoverTarget={id}
          disabled={disabled}
          onFocus={(event) => {
            if (event.currentTarget.matches(':focus-visible')) showHint();
          }}
          onBlur={(event) => {
            if (!event.currentTarget.parentElement?.matches(':hover')) hideHint();
          }}
          onClick={hideHint}
        >
          <span className="model-symbol" aria-hidden="true" />
        </button>
        <span ref={hint} popover="hint" role="tooltip" className="model-tooltip">
          {tooltip}
        </span>
      </div>
      <div
        id={id}
        ref={popover}
        popover="auto"
        role="group"
        aria-label="Available models"
        className="model-popover"
        onToggle={(event) => {
          if (event.newState === 'open') {
            hideHint();
            setQuery('');
            if (results.current) results.current.scrollTop = 0;
            const now = Date.now();
            if (
              catalog.status === 'error' ||
              (catalog.status === 'ready' && now - lastRequest.current >= modelCacheMs)
            ) {
              lastRequest.current = now;
              refresh();
            }
            search.current?.focus();
          }
        }}
      >
        <input
          type="search"
          ref={search}
          aria-label="Search models"
          placeholder="Search models"
          value={query}
          onChange={(event) => {
            setQuery(event.currentTarget.value);
            if (results.current) results.current.scrollTop = 0;
          }}
        />
        <div className="model-popover-results" ref={results}>
          {catalog.status === 'loading' && <p role="status">Loading models…</p>}
          {catalog.status === 'error' && <p role="status">Couldn’t load models.</p>}
          {catalog.status === 'ready' && options.length === 0 && (
            <p role="status">No models available.</p>
          )}
          {catalog.status === 'ready' && options.length > 0 && !matches.length && (
            <p role="status">No models match your search.</p>
          )}
          {matches.length > 0 && (
            <ul>
              {matches.map(({ handle, label, choice, providerId }) => {
                const pinned = pinnedModel === handle;
                const showPin = onPinModel && (handles.has(handle) || pinned);
                const pinLabel = pinned ? 'Remove default model' : 'Make default model';
                return (
                  <li key={handle} className={showPin ? 'model-row-pinnable' : undefined}>
                    <button
                      className="model-option"
                      type="button"
                      aria-pressed={selected === handle}
                      disabled={choice === undefined}
                      onClick={() => choice !== undefined && choose(choice)}
                    >
                      <ProviderLogo id={providerId ?? modelProviderId(handle)} />
                      <span>
                        {label || handle}
                        {label && handle && label !== handle && <small>{handle}</small>}
                      </span>
                    </button>
                    {showPin && (
                      <>
                        <button
                          className="model-pin"
                          type="button"
                          aria-label={`Default for new chats: ${label || handle}`}
                          aria-description={pinLabel}
                          aria-pressed={pinned}
                          onClick={() => onPinModel(pinned ? undefined : handle)}
                        >
                          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16">
                            <path
                              d="m9.5 2 4.5 4.5-2.3.8-2 2 .3 2.7L4 6l2.7.3 2-2 .8-2.3ZM7 9l-4 4"
                              fill={pinned ? 'currentColor' : 'none'}
                              stroke="currentColor"
                              strokeWidth="1.25"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                        </button>
                        <span role="tooltip" className="model-pin-tooltip">
                          {pinLabel}
                        </span>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </>
  );
}
