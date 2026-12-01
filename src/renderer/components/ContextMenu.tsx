import { useLayoutEffect, useRef } from 'react';

export interface ContextMenuTarget {
  anchor: HTMLButtonElement;
  x: number;
  y: number;
}

export function ContextMenu({
  label,
  target,
  actions,
  onClose,
}: {
  label: string;
  target: ContextMenuTarget;
  actions: { label: string; onSelect: () => void; disabled?: boolean }[];
  onClose: () => void;
}) {
  const menu = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = menu.current;
    if (!element) return;
    element.showPopover();
    const edge = 8;
    element.style.left = `${Math.max(edge, Math.min(target.x, window.innerWidth - element.offsetWidth - edge))}px`;
    element.style.top = `${Math.max(edge, Math.min(target.y, window.innerHeight - element.offsetHeight - edge))}px`;
    (element.querySelector<HTMLButtonElement>('button:not(:disabled)') ?? element).focus();
  }, [target]);

  return (
    <div
      ref={menu}
      tabIndex={-1}
      popover="auto"
      role="menu"
      aria-label={label}
      className="action-menu context-menu"
      onToggle={(event) => {
        if (event.newState === 'closed') onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          menu.current?.hidePopover();
          target.anchor.focus();
        }
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          const items = [
            ...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'),
          ];
          const index = items.findIndex((item) => item === document.activeElement);
          const direction = event.key === 'ArrowDown' ? 1 : -1;
          event.preventDefault();
          items[(index + direction + items.length) % items.length]?.focus();
        }
      }}
    >
      {actions.map((action) => (
        <button
          key={action.label}
          type="button"
          role="menuitem"
          disabled={action.disabled}
          onClick={() => {
            menu.current?.hidePopover();
            target.anchor.focus();
            action.onSelect();
          }}
        >
          {action.label}
        </button>
      ))}
    </div>
  );
}
