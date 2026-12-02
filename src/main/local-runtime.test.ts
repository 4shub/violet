import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { runtimeNodeArgs } from './local-runtime';

const runFile = promisify(execFile);
const require = createRequire(import.meta.url);
const electronPath = require('electron') as unknown as string;
const preloadPath = resolve(__dirname, 'linux-sharp-preload.cjs');
const imageResizeUrl = pathToFileURL(require.resolve('@letta-ai/letta-code/image-resize')).href;
const samplePngPath = resolve(__dirname, '../../assets/app-icon/violet.png');

describe('LocalRuntime Linux sharp preload', () => {
  it('adds --require for the sharp preload only on Linux', () => {
    expect(
      runtimeNodeArgs('/app/letta.js', ['server', '--backend', 'local'], {
        platform: 'linux',
        preloadPath: '/app/linux-sharp-preload.cjs',
      }),
    ).toEqual([
      '--require',
      '/app/linux-sharp-preload.cjs',
      '/app/letta.js',
      'server',
      '--backend',
      'local',
    ]);

    expect(
      runtimeNodeArgs('/app/letta.js', ['server'], {
        platform: 'darwin',
        preloadPath: '/app/linux-sharp-preload.cjs',
      }),
    ).toEqual(['/app/letta.js', 'server']);

    expect(
      runtimeNodeArgs('/app/letta.js', ['server'], {
        platform: 'win32',
        preloadPath: '/app/linux-sharp-preload.cjs',
      }),
    ).toEqual(['/app/letta.js', 'server']);

    expect(runtimeNodeArgs('/app/letta.js', ['server'], { platform: 'linux' })).toEqual([
      '/app/letta.js',
      'server',
    ]);
  });

  it('routes Letta Code image worker through @img/sharp-wasm32 under Electron without leaking to unrelated spawns', async () => {
    const sampleBase64 = (await readFile(samplePngPath)).toString('base64');
    const script = `
      import { spawn } from 'node:child_process';
      import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
      import { createRequire } from 'node:module';
      import { tmpdir } from 'node:os';
      import { join } from 'node:path';
      import { resizeImageIfNeeded } from ${JSON.stringify(imageResizeUrl)};

      const sample = Buffer.from(${JSON.stringify(sampleBase64)}, 'base64');
      const resized = await resizeImageIfNeeded(sample, 'image/png');

      // Verify sharp resolves to wasm32 in this Electron process as well.
      const req = createRequire(${JSON.stringify(imageResizeUrl)});
      let nativeBlocked = false;
      try {
        req.resolve('@img/sharp-linux-x64/sharp.node');
      } catch (error) {
        nativeBlocked = error?.code === 'MODULE_NOT_FOUND';
      }
      const wasmResolved = req.resolve('@img/sharp-wasm32/sharp.node');

      const captureExecArgv = (args) =>
        new Promise((resolveChild, rejectChild) => {
          const child = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
          let out = '';
          child.stdout.setEncoding('utf8').on('data', (chunk) => { out += chunk; });
          child.once('error', rejectChild);
          child.once('close', (code) => {
            if (code !== 0) rejectChild(new Error('exit ' + code));
            else resolveChild(JSON.parse(out));
          });
        });

      const unrelatedExecArgv = await captureExecArgv([
        '-e',
        'process.stdout.write(JSON.stringify(process.execArgv))',
      ]);

      const tempDir = mkdtempSync(join(tmpdir(), 'violet-sharp-worker-'));
      let workerExecArgv = [];
      try {
        const fakeWorker = join(tempDir, 'image-resize-worker.js');
        writeFileSync(fakeWorker, 'process.stdout.write(JSON.stringify(process.execArgv));');
        workerExecArgv = await captureExecArgv([fakeWorker, 'image/png']);
      } finally {
        rmSync(tempDir, { recursive: true, force: true });
      }

      process.stdout.write(JSON.stringify({
        width: resized.width,
        height: resized.height,
        mediaType: resized.mediaType,
        nativeBlocked,
        usesWasm: wasmResolved.includes('sharp-wasm32'),
        unrelatedExecArgv,
        workerExecArgv,
      }));
    `;

    const { stdout, stderr } = await runFile(
      electronPath,
      ['--require', preloadPath, '--input-type=module', '-e', script],
      {
        env: {
          ...process.env,
          ELECTRON_RUN_AS_NODE: '1',
          VIOLET_FORCE_SHARP_WASM: '1',
        },
        timeout: 30_000,
        windowsHide: true,
      },
    );

    expect(stderr).not.toContain('SharpElectronLinux');
    const result = JSON.parse(stdout) as {
      width: number;
      height: number;
      mediaType: string;
      nativeBlocked: boolean;
      usesWasm: boolean;
      unrelatedExecArgv: string[];
      workerExecArgv: string[];
    };
    expect(result.width).toBeGreaterThan(0);
    expect(result.height).toBeGreaterThan(0);
    expect(result).toMatchObject({
      mediaType: 'image/png',
      nativeBlocked: true,
      usesWasm: true,
      workerExecArgv: ['--require', preloadPath],
    });
    expect(result.unrelatedExecArgv).not.toContain('--require');
    expect(result.unrelatedExecArgv).not.toContain(preloadPath);
  }, 30_000);
});
