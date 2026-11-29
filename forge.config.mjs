import { MakerZIP } from '@electron-forge/maker-zip';
import { VitePlugin } from '@electron-forge/plugin-vite';

export default {
  packagerConfig: {
    asar: { unpackDir: 'node_modules' },
    executableName: 'Violet',
    icon: 'assets/app-icon/violet',
    extraResource: [
      'assets/app-icon/violet.png',
      'assets/app-icon/ATTRIBUTION.md',
      'src/renderer/assets/provider-logos/README.md',
      'src/renderer/assets/provider-logos/LICENSE-lobehub',
    ],
    ignore: (file) => Boolean(file && !/^\/(?:\.vite|node_modules)(?:\/|$)/.test(file)),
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
