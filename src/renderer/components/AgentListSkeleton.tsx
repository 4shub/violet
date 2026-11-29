const placeholderRows = [0, 1, 2];

export function AgentListSkeleton() {
  return (
    <nav className="agent-list" aria-label="Agents" aria-busy="true">
      <ul className="selection-list" aria-hidden="true">
        {placeholderRows.map((row) => (
          <li className="agent-skeleton-row" key={row}>
            <span className="avatar skeleton" />
          </li>
        ))}
      </ul>
    </nav>
  );
}
