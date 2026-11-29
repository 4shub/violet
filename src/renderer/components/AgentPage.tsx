import type { ReactNode } from 'react';

export function AgentPage({
  label,
  title,
  actions,
  children,
}: {
  label: string;
  title: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <main className="agent-page" aria-label={label}>
      <div className="agent-page-content">
        <header className="agent-page-header">
          {typeof title === 'string' ? <h2>{title}</h2> : title}
          {actions}
        </header>
        {children}
      </div>
    </main>
  );
}
