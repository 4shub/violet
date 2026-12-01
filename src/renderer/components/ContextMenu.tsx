import { useEffect, useEffectEvent, useLayoutEffect, useRef } from 'react';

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
  const openDesktopMenu = window.violetContextMenu;

  const selectDesktopItem = useEffectEvent(
    async (
      open: NonNullable<typeof openDesktopMenu>,
      { anchor, x, y }: ContextMenuTarget,
      isCurrent: () => boolean,
    ) => {
      let index: number | undefined;
      try {
        index = await open({
          x,
          y,
          items: actions.map(({ label, disabled }) => ({ label, disabled })),
        });
      } catch (error) {
        console.error('Could not open the context menu', error);
      }
      if (!isCurrent()) return;
      onClose();
      const action = index === undefined ? undefined : actions[index];
      if (action && !action.disabled) {
        anchor.focus();
        action.onSelect();
      }
    },
  );

  useEffect(() => {
    if (!openDesktopMenu) return;
    let current = true;
    // Defer the popup so React's development effect replay opens it only once.
    queueMicrotask(() => {
      if (current) void selectDesktopItem(openDesktopMenu, target, () => current);
    });
    return () => {
      current = false;
    };
  }, [openDesktopMenu, target]);

  useLayoutEffect(() => {
    const element = menu.current;
    if (!element) return;
    element.showPopover();
    const edge = 8;
    element.style.left = `${Math.max(edge, Math.min(target.x, window.innerWidth - element.offsetWidth - edge))}px`;
    element.style.top = `${Math.max(edge, Math.min(target.y, window.innerHeight - element.offsetHeight - edge))}px`;
    (element.querySelector<HTMLButtonElement>('button:not(:disabled)') ?? element).focus();
  }, [target]);

  if (openDesktopMenu) return null;

  return (
    <div
      ref={menu}
      tabIndex={-1}
      popover="auto"
      role="menu"
      aria-label={label}
      className="context-menu"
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
          if (items.length) {
            const next =
              index < 0 && direction < 0
                ? items.length - 1
                : (index + direction + items.length) % items.length;
            items[next]?.focus();
          }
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
