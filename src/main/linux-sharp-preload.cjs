'use strict';

// Electron on Linux dynamically links the system GLib and exports its symbols
// globally, which collides with libvips's bundled GLib in sharp's native Linux
// addon and crashes image decoding with SIGSEGV (electron/electron#46323).
// Skip sharp's native Linux binary so sharp falls back to the bundled
// WebAssembly runtime (@img/sharp-wasm32), and propagate this preload to
// Letta Code's Electron child workers without leaking NODE_OPTIONS to user shells.
const childProcess = require('node:child_process');
const Module = require('node:module');
const path = require('node:path');

const linuxNativeSharpPattern = /^@img\/sharp-linux(?:musl)?-(?!wasm32\b)[^/]+\/sharp\.node$/;
const testNativeSharpPattern =
  /^@img\/sharp-(?:linux(?:musl)?|darwin|win32)-(?!wasm32\b)[^/]+\/sharp\.node$/;
const workerScripts = new Set(['image-resize-worker.js', 'image-resize-worker.ts', 'letta.js']);
const flagsWithValue = new Set([
  '-r',
  '--require',
  '--import',
  '--loader',
  '--experimental-loader',
]);
const evalFlags = new Set(['-e', '--eval', '-p', '--print']);

function firstScriptArg(args) {
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (typeof arg !== 'string') return '';
    if (arg === '--') return typeof args[i + 1] === 'string' ? args[i + 1] : '';
    if (evalFlags.has(arg)) return '';
    if (flagsWithValue.has(arg)) {
      i += 1;
      continue;
    }
    if (arg.startsWith('-')) continue;
    return arg;
  }
  return '';
}

const isLinuxElectron = Boolean(process.versions.electron) && process.platform === 'linux';
const forceWasmForTest =
  Boolean(process.versions.electron) && process.env.VIOLET_FORCE_SHARP_WASM === '1';

if (isLinuxElectron || forceWasmForTest) {
  const skipPattern = forceWasmForTest ? testNativeSharpPattern : linuxNativeSharpPattern;

  const originalResolveFilename = Module._resolveFilename;
  Module._resolveFilename = function resolveFilename(request, parent, ...rest) {
    const [, options] = rest;
    if (typeof request === 'string' && skipPattern.test(request)) {
      let hasWasmFallback = false;
      try {
        originalResolveFilename.call(this, '@img/sharp-wasm32/sharp.node', parent, false, options);
        hasWasmFallback = true;
      } catch {
        // Leave hasWasmFallback false when @img/sharp-wasm32 is not installed.
      }
      if (hasWasmFallback) {
        const error = new Error(
          `Skipping ${request} under Electron on Linux in favor of @img/sharp-wasm32`,
        );
        error.code = 'MODULE_NOT_FOUND';
        throw error;
      }
    }
    return originalResolveFilename.call(this, request, parent, ...rest);
  };

  const originalSpawn = childProcess.spawn;
  childProcess.spawn = function spawnWithSharpPreload(command, ...rest) {
    const [args, ...tail] = rest;
    if (
      command === process.execPath &&
      Array.isArray(args) &&
      !args.includes(__filename) &&
      workerScripts.has(path.basename(firstScriptArg(args)))
    ) {
      return originalSpawn.call(this, command, ['--require', __filename, ...args], ...tail);
    }
    return originalSpawn.call(this, command, ...rest);
  };
  Module.syncBuiltinESMExports();
}
