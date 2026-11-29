const placeholderRows = [0, 1, 2];

export function ConversationListSkeleton() {
  return (
    <nav className="conversation-list" aria-label="Conversations" aria-busy="true">
      <h3 className="sidebar-list-heading">Recent</h3>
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
