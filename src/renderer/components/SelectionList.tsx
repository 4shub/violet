import { Fragment, useRef, type ReactNode } from 'react';
import type { ContextMenuTarget } from './ContextMenu';

type SelectionListProps<T> = {
  selectedId?: string;
  onSelect: (id: string) => void;
  label: string;
  id?: string;
  className: string;
  getName: (item: T) => string;
  getDescription?: (item: T) => string | undefined;
  renderItem: (item: T) => ReactNode;
  showNameTooltip?: boolean;
  onItemContextMenu?: (item: T, target: ContextMenuTarget) => void;
  renderActions?: (item: T) => ReactNode;
  children?: ReactNode;
} & (
  | { items: readonly T[]; sections?: never }
  | {
      items?: never;
      sections: readonly {
        label?: string;
        items: readonly T[];
        heading?: ReactNode;
        listId?: string;
        collapsed?: boolean;
      }[];
    }
);

export function SelectionList<T extends { id: string }>({
  items,
  sections,
  selectedId,
  onSelect,
  label,
  id,
  className,
  getName,
  getDescription,
  renderItem,
  showNameTooltip = false,
  onItemContextMenu,
  renderActions,
  children,
}: SelectionListProps<T>) {
  const tooltip = useRef<HTMLSpanElement>(null);
  function showTooltip(anchor: HTMLButtonElement, name: string) {
    const element = tooltip.current;
    if (!element) return;
    const row = anchor.getBoundingClientRect();
    element.textContent = name;
    element.showPopover();
    const gap = 8;
    const left = Math.min(row.right + gap, window.innerWidth - element.offsetWidth - gap);
    const top = row.top + (row.height - element.offsetHeight) / 2;
    element.style.left = `${Math.max(gap, left)}px`;
    element.style.top = `${Math.max(gap, Math.min(top, window.innerHeight - element.offsetHeight - gap))}px`;
  }

  function hideTooltip() {
    tooltip.current?.hidePopover();
  }

  return (
    <nav
      id={id}
      aria-label={label}
      className={className}
      onScroll={showNameTooltip ? hideTooltip : undefined}
    >
      {(sections ?? [{ items }]).map(({ label, items, heading, listId, collapsed }) => (
        <Fragment key={label ?? 'items'}>
          {heading === undefined && label ? (
            <h3 className="sidebar-list-heading">{label}</h3>
          ) : (
            heading
          )}
          <ul id={listId} className="selection-list" aria-label={label} hidden={collapsed}>
            {!collapsed &&
              items?.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className="selection-row-button"
                    aria-label={getName(item)}
                    aria-description={getDescription?.(item)}
                    title={showNameTooltip ? undefined : getName(item)}
                    aria-pressed={item.id === selectedId}
                    aria-haspopup={onItemContextMenu ? 'menu' : undefined}
                    onPointerEnter={
                      showNameTooltip
                        ? (event) => {
                            if (event.pointerType !== 'touch')
                              showTooltip(event.currentTarget, getName(item));
                          }
                        : undefined
                    }
                    onPointerLeave={showNameTooltip ? hideTooltip : undefined}
                    onFocus={
                      showNameTooltip
                        ? (event) => {
                            if (event.currentTarget.matches(':focus-visible'))
                              showTooltip(event.currentTarget, getName(item));
                          }
                        : undefined
                    }
                    onBlur={showNameTooltip ? hideTooltip : undefined}
                    onClick={() => {
                      hideTooltip();
                      onSelect(item.id);
                    }}
                    onContextMenu={
                      onItemContextMenu &&
                      ((event) => {
                        event.preventDefault();
                        hideTooltip();
                        onItemContextMenu(item, {
                          anchor: event.currentTarget,
                          x: event.clientX,
                          y: event.clientY,
                        });
                      })
                    }
                    onKeyDown={
                      showNameTooltip || onItemContextMenu
                        ? (event) => {
                            if (event.key === 'Escape') hideTooltip();
                            if (
                              !onItemContextMenu ||
                              (event.key !== 'ContextMenu' &&
                                !(event.shiftKey && event.key === 'F10'))
                            )
                              return;
                            event.preventDefault();
                            hideTooltip();
                            const anchor = event.currentTarget;
                            const { right, top } = anchor.getBoundingClientRect();
                            onItemContextMenu(item, { anchor, x: right, y: top });
                          }
                        : undefined
                    }
                  >
                    {renderItem(item)}
                  </button>
                  {renderActions?.(item)}
                </li>
              ))}
          </ul>
        </Fragment>
      ))}
      {children}
      {showNameTooltip && (
        <span ref={tooltip} popover="manual" role="tooltip" className="selection-name-tooltip" />
      )}
    </nav>
  );
}
