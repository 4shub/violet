import type { LettaAgentClient } from '@letta-ai/letta-agent-sdk';
import type {
  AppServerClient,
  AppServerClientOptions,
} from '@letta-ai/letta-code/app-server-client';
import { execFile, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { promisify } from 'node:util';
import { cloudApiUrl } from './cloud-runtime';

const runFile = promisify(execFile);

export function runtimeNodeArgs(
  cliPath: string,
  args: string[],
  options: { platform?: NodeJS.Platform; preloadPath?: string } = {},
): string[] {
  const platform = options.platform ?? process.platform;
  if (platform === 'linux' && options.preloadPath) {
    return ['--require', options.preloadPath, cliPath, ...args];
  }
  return [cliPath, ...args];
}

export class LocalRuntime {
  private startup?: Promise<{
    client: LettaAgentClient;
    turnClient: LettaAgentClient;
    options: AppServerClientOptions;
  }>;
  private stopServer?: () => void;
  private closing = false;
  private providerSignIn?: AbortController;
  private cloudRuntime?: { workspaceId: string; runtime: LocalRuntime };

  constructor(
    private readonly cliPath: string,
    private readonly cloudKey?: string,
    private readonly linuxSharpPreloadPath?: string,
  ) {}

  async client(): Promise<LettaAgentClient> {
    return (await this.connection()).client;
  }

  async turnClient(): Promise<LettaAgentClient> {
    return (await this.connection()).turnClient;
  }

  cloudTurnClient(workspaceId: string, apiKey: string): Promise<LettaAgentClient> {
    if (this.closing) return Promise.reject(new Error('Violet is closing.'));
    this.retainCloudWorkspace(workspaceId);
    this.cloudRuntime ??= {
      workspaceId,
      runtime: new LocalRuntime(this.cliPath, apiKey, this.linuxSharpPreloadPath),
    };
    return this.cloudRuntime.runtime.turnClient();
  }

  retainCloudWorkspace(workspaceId?: string) {
    if (this.cloudRuntime && this.cloudRuntime.workspaceId !== workspaceId) {
      this.cloudRuntime.runtime.close();
      this.cloudRuntime = undefined;
    }
  }

  async withAppServer<T>(action: (client: AppServerClient) => Promise<T>): Promise<T> {
    const [{ createAppServerClient }, { options }] = await Promise.all([
      import('@letta-ai/letta-code/app-server-client'),
      this.connection(),
    ]);
    const client = createAppServerClient(options);
    try {
      await client.connect();
      return await action(client);
    } finally {
      client.close();
    }
  }

  async connectChatGpt() {
    if (this.closing || this.providerSignIn) throw new Error('Sign-in is unavailable right now.');
    const signIn = new AbortController();
    this.providerSignIn = signIn;
    try {
      await runFile(process.execPath, [this.cliPath, '--backend', 'local', 'connect', 'chatgpt'], {
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
        signal: signIn.signal,
        timeout: 5 * 60_000,
        windowsHide: true,
      });
    } catch {
      if (signIn.signal.aborted) throw new Error('ChatGPT sign-in was cancelled.');
      throw new Error('ChatGPT sign-in didn’t complete. Try connecting again.');
    } finally {
      this.providerSignIn = undefined;
    }
  }

  cancelProviderSignIn() {
    this.providerSignIn?.abort();
  }

  private connection() {
    if (this.closing) return Promise.reject(new Error('Violet is closing.'));
    this.startup ??= this.start().catch((error: unknown) => {
      this.startup = undefined;
      throw error;
    });
    return this.startup;
  }

  close() {
    this.closing = true;
    this.retainCloudWorkspace();
    this.cancelProviderSignIn();
    this.stopServer?.();
  }

  private async start() {
    const { LettaAgentClient } = await import('@letta-ai/letta-agent-sdk');
    if (this.closing) throw new Error('Violet is closing.');

    const authToken = randomBytes(32).toString('hex');
    const tokenDigest = createHash('sha256').update(authToken).digest('hex');
    const cloudKey = this.cloudKey;
    const child = spawn(
      process.execPath,
      runtimeNodeArgs(
        this.cliPath,
        [
          'server',
          '--backend',
          cloudKey ? 'cloud' : 'local',
          '--listen',
          'ws://127.0.0.1:0',
          '--ws-auth',
          'capability-token',
          '--ws-token-sha256',
          tokenDigest,
        ],
        { preloadPath: this.linuxSharpPreloadPath },
      ),
      {
        env: {
          ...process.env,
          ELECTRON_RUN_AS_NODE: '1',
          LETTA_CRON_SCHEDULER_SCOPE: 'local',
          ...(cloudKey && {
            LETTA_API_KEY: undefined,
            LETTA_BASE_URL: cloudApiUrl,
            LETTA_DESKTOP_CREDENTIALS_IPC: '1',
            LETTA_DISABLE_CRON_SCHEDULER: '1',
          }),
        },
        stdio: ['ignore', 'pipe', 'pipe', cloudKey ? 'ipc' : 'ignore'],
        windowsHide: true,
      },
    );
    const stop = () => {
      if (child.exitCode === null && child.signalCode === null) child.kill();
    };
    this.stopServer = stop;

    const url = await new Promise<string>((resolve, reject) => {
      let stdout = '';
      let stderr = '';
      const deadline = setTimeout(() => {
        stop();
        reject(new Error('Timed out starting the local Letta server.'));
      }, 20_000);

      if (cloudKey) {
        child.once('message', (message: unknown) => {
          if (!message || typeof message !== 'object' || !('type' in message)) return;
          if (message.type !== 'desktop_credentials_ready') return;
          child.send({ type: 'desktop_credentials', accessToken: cloudKey }, (error) => {
            if (!error) return;
            clearTimeout(deadline);
            stop();
            reject(new Error('Couldn’t authenticate Violet’s local Letta server.'));
          });
        });
      }
      child.stdout?.setEncoding('utf8').on('data', (chunk: string) => {
        stdout = (stdout + chunk).slice(-8192);
        const address = /^Listening on\s+(ws:\/\/127\.0\.0\.1:\d+)(?:\/ws)?\s*$/m.exec(stdout)?.[1];
        if (address) {
          clearTimeout(deadline);
          resolve(address);
        }
      });
      child.stderr?.setEncoding('utf8').on('data', (chunk: string) => {
        stderr = (stderr + chunk).slice(-8192);
      });
      child.once('error', (error) => {
        clearTimeout(deadline);
        reject(error);
      });
      child.once('exit', (code, signal) => {
        clearTimeout(deadline);
        if (this.stopServer === stop) {
          this.startup = undefined;
          this.stopServer = undefined;
        }
        if (!this.closing && stderr && !cloudKey) console.error(stderr);
        reject(new Error(`Local Letta server stopped (${code ?? signal ?? 'unknown'}).`));
      });
    });

    const connection = { url, authToken };
    const options = { ...connection, requestTimeoutMs: 120_000 };
    return {
      options,
      client: new LettaAgentClient({ backend: 'remote', ...options, pinGlobalAgent: false }),
      // The SDK treats requestTimeoutMs as a hard turn deadline. Without it,
      // turns can keep streaming and App Server requests use their own default timeout.
      turnClient: new LettaAgentClient({ backend: 'remote', ...connection, pinGlobalAgent: false }),
    };
  }
}
