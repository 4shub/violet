import { useEffect, useState } from 'react';

export type Resource<T> =
  { status: 'loading' } | { status: 'ready'; data: T } | { status: 'error'; message: string };

export function describeError(error: unknown) {
  if (!(error instanceof Error)) return 'Something went wrong.';
  return error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
}

export function useResource<T>(
  load: (key: string) => Promise<T>,
  key: string | undefined,
  { pollMs, keepReady = false }: { pollMs?: number; keepReady?: boolean } = {},
) {
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<{ key: string; revision: number; result: Resource<T> }>();

  useEffect(() => {
    if (!key) return;
    let current = true;
    let pending = false;

    async function read(resourceKey: string) {
      if (pending) return;
      pending = true;
      try {
        const data = await load(resourceKey);
        if (current) setState({ key: resourceKey, revision, result: { status: 'ready', data } });
      } catch (error) {
        if (current) {
          setState((previous) => ({
            key: resourceKey,
            revision,
            result:
              keepReady && previous?.key === resourceKey && previous.result.status === 'ready'
                ? previous.result
                : { status: 'error', message: describeError(error) },
          }));
        }
      } finally {
        pending = false;
      }
    }

    void read(key);
    const timer = pollMs ? setInterval(() => void read(key), pollMs) : undefined;

    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [key, load, pollMs, revision, keepReady]);

  const result: Resource<T> =
    state &&
    state.key === key &&
    (state.revision === revision || (keepReady && state.result.status === 'ready'))
      ? state.result
      : { status: 'loading' };
  return { result, refresh: () => setRevision((value) => value + 1) };
}
