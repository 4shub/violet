import { useCallback, useId, useRef, useState } from 'react';
import { modelProviderId, type ChatApi } from '../../shared/chat';
import { useResource } from '../use-resource';
import { ProviderLogo } from './ProviderLogo';

const modelCacheMs = 30_000;

export function ModelPicker({
  currentModel,
  model,
  listModels,
  disabled,
  onChange,
}: {
  currentModel?: string;
  model: string;
  listModels?: ChatApi['listModels'];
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
  const fallbackLabel = currentModel || 'Current model';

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

  const matches = models.filter(({ label, handle }) => matchesSearch(`${label} ${handle}`));
  const showFallback =
    models.length > 0 &&
    !models.some(({ handle }) => handle === currentModel) &&
    matchesSearch(fallbackLabel);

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
          {catalog.status === 'ready' && models.length === 0 && (
            <p role="status">No models available.</p>
          )}
          {models.length > 0 && !showFallback && matches.length === 0 && (
            <p role="status">No models match your search.</p>
          )}
          {(showFallback || matches.length > 0) && (
            <ul>
              {showFallback && (
                <li>
                  <button type="button" aria-pressed={!model} onClick={() => choose('')}>
                    <ProviderLogo id={modelProviderId(currentModel)} />
                    <span>{fallbackLabel}</span>
                  </button>
                </li>
              )}
              {matches.map(({ handle, label, providerId }) => (
                <li key={handle}>
                  <button
                    type="button"
                    aria-pressed={selected === handle}
                    onClick={() => choose(handle)}
                  >
                    <ProviderLogo id={providerId ?? modelProviderId(handle)} />
                    <span>
                      {label || handle}
                      {label && label !== handle && <small>{handle}</small>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </>
  );
}
