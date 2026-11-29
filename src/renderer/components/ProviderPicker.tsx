import { useEffect, useRef, useState } from 'react';
import type { ProviderOption } from '../../shared/chat';
import { ProviderLogo } from './ProviderLogo';

const placeholderTiles = [0, 1, 2, 3, 4, 5, 6, 7, 8];

export function ProviderPickerSkeleton() {
  return (
    <div role="group" aria-label="Available providers" aria-busy="true">
      <input type="search" aria-label="Search providers" placeholder="Search providers" disabled />
      <ul className="provider-grid" aria-hidden="true">
        {placeholderTiles.map((tile) => (
          <li key={tile} className="skeleton provider-skeleton-tile" />
        ))}
      </ul>
    </div>
  );
}

export function ProviderPicker({
  providers,
  onSelect,
}: {
  providers: ProviderOption[];
  onSelect: (provider: ProviderOption) => void;
}) {
  const [query, setQuery] = useState('');
  const search = useRef<HTMLInputElement>(null);
  const grid = useRef<HTMLUListElement>(null);
  const terms = query.trim().toLowerCase().split(/\s+/);
  const matches = providers.filter(({ id, name, baseName, connectedNames }) => {
    const label = [name, id, baseName, ...connectedNames].join(' ').toLowerCase();
    return terms.every((term) => label.includes(term));
  });

  useEffect(() => {
    search.current?.focus();
  }, []);

  return (
    <>
      <input
        type="search"
        ref={search}
        aria-label="Search providers"
        placeholder="Search providers"
        value={query}
        onChange={(event) => {
          setQuery(event.currentTarget.value);
          if (grid.current) grid.current.scrollTop = 0;
        }}
      />
      {matches.length ? (
        <ul className="provider-grid" aria-label="Available providers" ref={grid}>
          {matches.map((provider) => (
            <li key={provider.id}>
              <button
                type="button"
                aria-description={provider.connectedNames.length > 0 ? 'Connected' : undefined}
                onClick={() => onSelect(provider)}
              >
                <ProviderLogo id={provider.id} />
                <span className="provider-name">{provider.name}</span>
                {provider.connectedNames.length > 0 && (
                  <span className="provider-connected" title="Connected" aria-hidden="true" />
                )}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="provider-empty" role="status">
          No providers match your search.
        </p>
      )}
    </>
  );
}
