import { useLayoutEffect, useRef } from 'react';

export interface ContextMenuTarget {
  anchor: HTMLButtonElement;
  x: number;
  y: number;
}

export function ContextMenu({
  label,
  target,
  action,
  onClose,
}: {
  label: string;
  target: ContextMenuTarget;
  action: { label: string; onSelect: () => void; disabled?: boolean };
  onClose: () => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const item = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const element = menu.current;
    if (!element) return;
    element.showPopover();
    const edge = 8;
    element.style.left = `${Math.max(edge, Math.min(target.x, window.innerWidth - element.offsetWidth - edge))}px`;
    element.style.top = `${Math.max(edge, Math.min(target.y, window.innerHeight - element.offsetHeight - edge))}px`;
    (item.current?.disabled ? element : item.current)?.focus();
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
        if (event.key !== 'Escape') return;
        event.preventDefault();
        menu.current?.hidePopover();
        target.anchor.focus();
      }}
    >
      <button
        ref={item}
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
    </div>
  );
}
