import violetIcon from '../../../assets/app-icon/violet.png?inline';
import type { AppUpdate } from '../../shared/app-update';
import { useResource } from '../use-resource';

declare global {
  interface Window {
    violetCheckForUpdate?: () => Promise<AppUpdate>;
  }
}

async function checkForUpdate() {
  return window.violetCheckForUpdate?.();
}

export function AppUpdateCard() {
  const { result, refresh } = useResource(checkForUpdate, 'app-update');
  const update = result.status === 'ready' ? result.data : undefined;
  let title = 'Checking for Violet updates…';
  let subtitle: string | undefined;

  if (update?.status === 'latest') {
    title = 'You are on the latest version of Violet';
    subtitle = `You have the latest version of Violet (${update.currentVersion}). If there is a new version available, it will appear here.`;
  } else if (update?.status === 'available') {
    title = 'Available Updates';
    subtitle = `Violet ${update.version} is available. You’re currently on ${update.currentVersion}.`;
  } else if (result.status !== 'loading') {
    title = 'Couldn’t check for updates';
    if (update) subtitle = `You have Violet ${update.currentVersion}.`;
  }

  return (
    <section className="app-update-card" aria-label="Violet updates">
      <img src={violetIcon} width="40" height="40" alt="" />
      <div className="app-update-copy" aria-live="polite" aria-atomic="true">
        <h2>{title}</h2>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {update?.status === 'available' && (
        <div className="app-update-actions">
          <a
            className="settings-action settings-link"
            href={update.downloadUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Download Update
          </a>
          <a
            className="app-update-info"
            href={update.releaseUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="View release notes"
            title="View release notes"
          >
            <span aria-hidden="true">i</span>
          </a>
        </div>
      )}
      {window.violetCheckForUpdate &&
        (update?.status === 'unavailable' || result.status === 'error') && (
          <div className="app-update-actions">
            <button type="button" className="settings-action" onClick={refresh}>
              Try Again
            </button>
          </div>
        )}
    </section>
  );
}
