import { net } from 'electron';
import type { AppUpdate } from '../shared/app-update';

const repository = '4shub/violet';
const releasesUrl = `https://github.com/${repository}/releases`;
const versionPattern = /^(\d+)\.(\d+)\.(\d+)(-[\w.-]+)?(?:\+[\w.-]+)?$/;

function compareVersions(available: RegExpExecArray, installed: RegExpExecArray) {
  for (const part of [1, 2, 3]) {
    const difference = Number(available[part]) - Number(installed[part]);
    if (difference) return difference;
  }
  return installed[4] ? 1 : 0;
}

export async function checkForAppUpdate(currentVersion: string): Promise<AppUpdate> {
  const latest = { status: 'latest', currentVersion } as const;
  const unavailable = { status: 'unavailable', currentVersion } as const;

  try {
    const response = await net.fetch(`https://api.github.com/repos/${repository}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(8000),
    });
    if (response.status === 404) return latest;
    if (!response.ok) return unavailable;

    const release = (await response.json()) as { tag_name?: unknown; assets?: unknown };
    const tag = release?.tag_name;
    if (typeof tag !== 'string') return unavailable;
    // The release workflow uses v-prefixed versions. Older preview tags use a different format.
    if (!tag.startsWith('v')) return latest;
    const version = tag.slice(1);
    const available = versionPattern.exec(version);
    const installed = versionPattern.exec(currentVersion);
    if (!available || !installed || available[4] || !Array.isArray(release.assets)) {
      return unavailable;
    }
    if (compareVersions(available, installed) <= 0) return latest;

    const assetName = `Violet-${process.platform}-${process.arch}-${version}.zip`;
    const hasAsset = release.assets.some(
      (asset: unknown) =>
        asset !== null &&
        typeof asset === 'object' &&
        'name' in asset &&
        asset.name === assetName &&
        'state' in asset &&
        asset.state === 'uploaded',
    );
    if (!hasAsset) {
      return latest;
    }

    return {
      status: 'available',
      currentVersion,
      version,
      downloadUrl: `${releasesUrl}/download/${encodeURIComponent(tag)}/${encodeURIComponent(assetName)}`,
      releaseUrl: `${releasesUrl}/tag/${encodeURIComponent(tag)}`,
    };
  } catch {
    return unavailable;
  }
}
