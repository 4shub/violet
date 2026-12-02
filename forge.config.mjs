import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { env } from 'node:process';
import { MakerZIP } from '@electron-forge/maker-zip';
import { VitePlugin } from '@electron-forge/plugin-vite';
import checksums from 'electron/checksums.json' with { type: 'json' };

// Electron Packager clears its staging directory before every build.
const packageTempDir = join(tmpdir(), `violet-package-${randomUUID()}`);
const signingKeychain = env.VIOLET_MACOS_KEYCHAIN;
const notaryKey = env.VIOLET_NOTARY_KEY;
const notaryKeyId = env.VIOLET_NOTARY_KEY_ID;
const notaryIssuer = env.VIOLET_NOTARY_ISSUER;

if (signingKeychain && (!notaryKey || !notaryKeyId || !notaryIssuer)) {
  throw new Error('macOS release signing requires Apple notarization credentials.');
}

export default {
  packagerConfig: {
    ...(signingKeychain && {
      osxSign: {
        identity: 'Developer ID Application:',
        keychain: signingKeychain,
        continueOnError: false,
      },
      osxNotarize: {
        appleApiKey: notaryKey,
        appleApiKeyId: notaryKeyId,
        appleApiIssuer: notaryIssuer,
      },
    }),
    asar: { unpackDir: 'node_modules' },
    download: { checksums },
    tmpdir: packageTempDir,
    executableName: 'Violet',
    icon: 'assets/app-icon/violet',
    extraResource: [
      'assets/app-icon/violet.png',
      'assets/app-icon/ATTRIBUTION.md',
      'src/main/linux-sharp-preload.cjs',
      'src/renderer/assets/provider-logos/README.md',
      'src/renderer/assets/provider-logos/LICENSE-lobehub',
    ],
    ignore: (file) => Boolean(file && !/^\/(?:\.vite|node_modules)(?:\/|$)/.test(file)),
  },
  hooks: {
    postPackage: () => rm(packageTempDir, { recursive: true, force: true, maxRetries: 3 }),
  },
  // Letta Code runs as a separate Node process and ships its own native prebuilds.
  rebuildConfig: { onlyModules: [] },
  makers: [new MakerZIP({}, ['darwin', 'win32', 'linux'])],
  plugins: [
    new VitePlugin({
      build: [
        { entry: 'src/main/index.ts', config: 'vite.main.config.ts', target: 'main' },
        { entry: 'src/preload/index.ts', config: 'vite.preload.config.ts', target: 'preload' },
      ],
      renderer: [{ name: 'main_window', config: 'vite.renderer.config.ts' }],
    }),
  ],
};
