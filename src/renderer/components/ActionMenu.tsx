import { useId, useRef } from 'react';

export function ActionMenu({
  label,
  actions,
  disabled,
}: {
  label: string;
  actions: { label: string; onSelect: () => void; destructive?: boolean }[];
  disabled?: boolean;
}) {
  const id = useId();
  const popover = useRef<HTMLDivElement>(null);
  return (
    <>
      <button
        className="action-menu-trigger"
        type="button"
        aria-label={label}
        popoverTarget={id}
        disabled={disabled}
      >
        <span aria-hidden="true">⋯</span>
      </button>
      <div ref={popover} popover="auto" id={id} className="action-menu">
        {actions.map(({ label, onSelect, destructive }) => (
          <button
            key={label}
            type="button"
            className={destructive ? 'destructive-action' : undefined}
            onClick={() => {
              popover.current?.hidePopover();
              onSelect();
            }}
          >
            {label}
          </button>
        ))}
      </div>
    </>
  );
}
