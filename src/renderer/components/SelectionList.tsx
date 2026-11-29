import type { ReactNode } from 'react';

interface SelectionListProps<T> {
  items: readonly T[];
  selectedId?: string;
  onSelect: (id: string) => void;
  label: string;
  id?: string;
  className: string;
  getName: (item: T) => string;
  getDescription?: (item: T) => string | undefined;
  renderItem: (item: T) => ReactNode;
  children?: ReactNode;
}

export function SelectionList<T extends { id: string }>({
  items,
  selectedId,
  onSelect,
  label,
  id,
  className,
  getName,
  getDescription,
  renderItem,
  children,
}: SelectionListProps<T>) {
  return (
    <nav id={id} aria-label={label} className={className}>
      <ul className="selection-list">
        {items.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              aria-label={getName(item)}
              aria-description={getDescription?.(item)}
              title={getName(item)}
              aria-pressed={item.id === selectedId}
              onClick={() => onSelect(item.id)}
            >
              {renderItem(item)}
            </button>
          </li>
        ))}
      </ul>
      {children}
    </nav>
  );
}
