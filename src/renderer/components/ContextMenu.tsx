import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import type { ContextMenuItemRequest } from '../../shared/context-menu';

export interface ContextMenuTarget {
  anchor: HTMLButtonElement;
  x: number;
  y: number;
}

export type ContextMenuAction =
  | {
      label: string;
      onSelect: () => void;
      disabled?: boolean;
      checked?: boolean;
      submenu?: never;
    }
  | {
      label: string;
      disabled?: boolean;
      submenu: ContextMenuAction[];
      onSelect?: never;
      checked?: never;
    };

function toMenuItems(actions: readonly ContextMenuAction[]): ContextMenuItemRequest[] {
  return actions.map((action) =>
    action.submenu
      ? {
          label: action.label,
          disabled: action.disabled,
          submenu: toMenuItems(action.submenu),
        }
      : {
          label: action.label,
          disabled: action.disabled,
          checked: action.checked,
        },
  );
}

function findAction(actions: readonly ContextMenuAction[], path: readonly number[]) {
  let list = actions;
  let current: ContextMenuAction | undefined;
  for (const index of path) {
    current = list[index];
    if (!current) return undefined;
    list = current.submenu ?? [];
  }
  return current;
}

export function ContextMenu({
  label,
  target,
  actions,
  onClose,
}: {
  label: string;
  target: ContextMenuTarget;
  actions: ContextMenuAction[];
  onClose: () => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const [openSubmenu, setOpenSubmenu] = useState<number>();
  const openDesktopMenu = window.violetContextMenu;

  const selectDesktopItem = useEffectEvent(
    async (
      open: NonNullable<typeof openDesktopMenu>,
      { anchor, x, y }: ContextMenuTarget,
      isCurrent: () => boolean,
    ) => {
      let path: number[] | undefined;
      try {
        path = await open({
          x,
          y,
          items: toMenuItems(actions),
        });
      } catch (error) {
        console.error('Could not open the context menu', error);
      }
      if (!isCurrent()) return;
      onClose();
      const action = path ? findAction(actions, path) : undefined;
      if (action && !action.disabled && action.onSelect) {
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

  function choose(action: Extract<ContextMenuAction, { onSelect: () => void }>) {
    menu.current?.hidePopover();
    target.anchor.focus();
    action.onSelect();
  }

  return (
    <div
      ref={menu}
      tabIndex={-1}
      popover="auto"
      role="menu"
      aria-label={label}
      className="context-menu"
      onToggle={(event) => {
        if (event.newState === 'closed') {
          setOpenSubmenu(undefined);
          onClose();
        }
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          menu.current?.hidePopover();
          target.anchor.focus();
          return;
        }
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          const activeMenu =
            (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[role="menu"]') ??
            event.currentTarget;
          const items = Array.from(
            activeMenu.querySelectorAll<HTMLButtonElement>(
              ':scope > button:not(:disabled), :scope > .context-submenu-item > button:not(:disabled)',
            ),
          );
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
      {actions.map((action, index) =>
        action.submenu ? (
          <div
            key={action.label}
            className="context-submenu-item"
            onPointerEnter={() => {
              if (!action.disabled) setOpenSubmenu(index);
            }}
            onPointerLeave={() => {
              setOpenSubmenu((current) => (current === index ? undefined : current));
            }}
          >
            <button
              type="button"
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={openSubmenu === index}
              disabled={action.disabled}
              onClick={() => setOpenSubmenu((current) => (current === index ? undefined : index))}
              onKeyDown={(event) => {
                if (event.key === 'ArrowRight' && !action.disabled) {
                  event.preventDefault();
                  setOpenSubmenu(index);
                  requestAnimationFrame(() => {
                    const sub = event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(
                      '.context-submenu button:not(:disabled)',
                    );
                    sub?.focus();
                  });
                }
              }}
            >
              <span>{action.label}</span>
              <span className="context-submenu-arrow" aria-hidden="true">
                ▸
              </span>
            </button>
            {openSubmenu === index && (
              <div
                role="menu"
                aria-label={action.label}
                className="context-menu context-submenu"
                onKeyDown={(event) => {
                  if (event.key === 'ArrowLeft') {
                    event.preventDefault();
                    event.stopPropagation();
                    const trigger =
                      event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(
                        ':scope > button',
                      );
                    setOpenSubmenu(undefined);
                    trigger?.focus();
                  }
                }}
              >
                {action.submenu.map((child) => (
                  <button
                    key={child.label}
                    type="button"
                    role={child.checked !== undefined ? 'menuitemcheckbox' : 'menuitem'}
                    aria-checked={child.checked}
                    disabled={child.disabled}
                    onClick={() => {
                      if (child.onSelect) choose(child);
                    }}
                  >
                    <span className="context-menu-check" aria-hidden="true">
                      {child.checked ? '✓' : ''}
                    </span>
                    <span>{child.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <button
            key={action.label}
            type="button"
            role={action.checked !== undefined ? 'menuitemcheckbox' : 'menuitem'}
            aria-checked={action.checked}
            disabled={action.disabled}
            onPointerEnter={() => setOpenSubmenu(undefined)}
            onClick={() => choose(action)}
          >
            {action.checked !== undefined && (
              <span className="context-menu-check" aria-hidden="true">
                {action.checked ? '✓' : ''}
              </span>
            )}
            <span>{action.label}</span>
          </button>
        ),
      )}
    </div>
  );
}
