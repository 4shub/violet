import type { Agent } from '../../shared/chat';
import { Avatar } from './Avatar';

export function WindowBar({
  agent,
  title,
  canGoBack,
  canGoForward,
  sidebarsOpen,
  sidebarsLocked = false,
  onBack,
  onForward,
  onToggleSidebars,
}: {
  agent?: Agent;
  title?: string;
  canGoBack: boolean;
  canGoForward: boolean;
  sidebarsOpen: boolean;
  sidebarsLocked?: boolean;
  onBack: () => void;
  onForward: () => void;
  onToggleSidebars: () => void;
}) {
  const platform = typeof window === 'undefined' ? 'preview' : (window.violetPlatform ?? 'preview');
  const sidebarAction = sidebarsOpen ? 'Hide sidebars' : 'Show sidebars';

  return (
    <header className="window-bar" data-platform={platform} aria-label="Window toolbar">
      {platform === 'preview' && (
        <div className="window-lights" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      )}
      <div className="window-actions">
        <button type="button" aria-label="Back" title="Back" disabled={!canGoBack} onClick={onBack}>
          <span className="window-chevron" aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Forward"
          title="Forward"
          disabled={!canGoForward}
          onClick={onForward}
        >
          <span className="window-chevron window-chevron-forward" aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label={sidebarAction}
          title={sidebarAction}
          aria-expanded={sidebarsOpen}
          aria-controls="agent-sidebar conversation-sidebar"
          disabled={sidebarsLocked}
          onClick={onToggleSidebars}
        >
          <span className="window-sidebar-icon" aria-hidden="true" />
        </button>
      </div>
      <div className="window-context">
        {agent && (
          <span title={agent.name}>
            <Avatar agent={agent} small />
          </span>
        )}
        <h1 title={title ?? agent?.name}>{title ?? agent?.name ?? 'Violet'}</h1>
      </div>
    </header>
  );
}
