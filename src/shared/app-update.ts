export const appUpdateChannel = 'app:check-for-update';

export type AppUpdate = { currentVersion: string } & (
  | { status: 'latest' | 'unavailable' }
  | { status: 'available'; version: string; downloadUrl: string; releaseUrl: string }
);
