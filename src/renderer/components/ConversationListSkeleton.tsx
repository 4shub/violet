import type { SidebarDisplay } from '../../shared/projects';

const placeholderRows = [0, 1, 2];

export function ConversationListSkeleton({
  sidebarDisplay = 'projects',
}: {
  sidebarDisplay?: SidebarDisplay;
}) {
  return (
    <nav className="conversation-list" aria-label="Conversations" aria-busy="true">
      {sidebarDisplay === 'projects' && <h3 className="sidebar-list-heading">Projects</h3>}
      <h3 className="sidebar-list-heading sidebar-recent-heading">Recent</h3>
      <ul className="selection-list" aria-hidden="true">
        {placeholderRows.map((row) => (
          <li className="conversation-skeleton-row" key={row}>
            <span className="skeleton conversation-skeleton-title" />
            <span className="skeleton conversation-skeleton-date conversation-date" />
          </li>
        ))}
      </ul>
    </nav>
  );
}
