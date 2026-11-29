const placeholderRows = [0, 1, 2];

export function ScheduleSkeleton({ detail }: { detail: boolean }) {
  return (
    <div role="status" aria-label={detail ? 'Loading schedule' : 'Loading schedules'}>
      {detail ? (
        <div className="schedule-detail schedule-skeleton-lines" aria-hidden="true">
          <span className="skeleton" />
          <span className="skeleton" />
          <span className="skeleton" />
        </div>
      ) : (
        <ul className="schedule-list" aria-hidden="true">
          {placeholderRows.map((row) => (
            <li key={row} className="schedule-card">
              <div className="schedule-card-details schedule-skeleton-lines">
                <span className="skeleton" />
                <span className="skeleton" />
                <span className="skeleton" />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
