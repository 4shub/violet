import type { Agent, CloudApiKeyProfile, ConnectionType, Environment } from '../../shared/chat';
import { Avatar } from './Avatar';
import { EnvironmentPicker } from './EnvironmentPicker';

export function WindowBar({
  agent,
  loading,
  title,
  canGoBack,
  canGoForward,
  sidebarsOpen,
  sidebarsLocked = false,
  connectionType,
  environment,
  cloudProfiles,
  cloudWorkspaceId,
  onSelectEnvironment,
  onConfigureLetta,
  onBack,
  onForward,
  onToggleSidebars,
}: {
  agent?: Agent;
  loading: boolean;
  title?: string;
  canGoBack: boolean;
  canGoForward: boolean;
  sidebarsOpen: boolean;
  sidebarsLocked?: boolean;
  connectionType: ConnectionType;
  environment: Environment;
  cloudProfiles?: CloudApiKeyProfile[];
  cloudWorkspaceId?: string;
  onSelectEnvironment: (environment: Environment, workspaceId?: string) => void;
  onConfigureLetta: () => void;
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
        {(agent || loading) && (
          <span className="window-avatar" title={agent?.name}>
            {agent ? (
              <Avatar agent={agent} small />
            ) : (
              <span className="avatar skeleton" aria-hidden="true" />
            )}
          </span>
        )}
        <h1 title={title ?? agent?.name} aria-label={loading ? 'Violet' : undefined}>
          {loading ? (
            <span className="window-title-skeleton skeleton" aria-hidden="true" />
          ) : (
            (title ?? agent?.name ?? 'Violet')
          )}
        </h1>
      </div>
      <EnvironmentPicker
        connectionType={connectionType}
        environment={environment}
        cloudProfiles={cloudProfiles}
        cloudWorkspaceId={cloudWorkspaceId}
        onSelect={onSelectEnvironment}
        onConfigure={onConfigureLetta}
      />
    </header>
  );
}
