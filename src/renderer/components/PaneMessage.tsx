import type { ReactNode } from 'react';

export function PaneMessage({
  title,
  children,
  onRetry,
}: {
  title: string;
  children?: ReactNode;
  onRetry?: () => void;
}) {
  return (
    <div className="pane-message">
      <p className="pane-message-title">{title}</p>
      {children && <div className="pane-message-detail">{children}</div>}
      {onRetry && (
        <button type="button" className="subtle-button" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}
