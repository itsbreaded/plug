import type { PluginProcess, PluginProcessChunk, PluginProcessExit } from '@plug/sdk';
import type { PlugBridge } from '../../../shared/bridge';
import type { PluginLifetime } from './plugin-lifetime';

export async function openPluginProcess(
  invoke: PlugBridge['pluginProcess'],
  signal: AbortSignal,
  lifetime: PluginLifetime,
  instance: string,
  file: string,
  args: string[],
  cwd?: string,
): Promise<PluginProcess> {
  signal.throwIfAborted();
  const handle = crypto.randomUUID();
  const cancel = async () => { await invoke(instance, handle, { kind: 'cancel' }); };
  const unregister = lifetime.register(cancel);
  try {
    await invoke(instance, handle, { kind: 'start', file, args, cwd });
    signal.throwIfAborted();
  } catch (error) {
    unregister();
    await cancel().catch(() => {});
    throw error;
  }
  let finished = false;
  let drained = false;
  const unlisten = () => {
    if (drained && finished) unregister();
  };
  const completed = (invoke(instance, handle, { kind: 'complete' }) as Promise<PluginProcessExit>)
    .finally(() => { finished = true; unlisten(); });
  // A caller may observe completion only after draining output.
  void completed.catch(() => {});
  let started = false;
  return {
    completed,
    output: {
      async *[Symbol.asyncIterator]() {
        if (started) throw new Error('Plugin process output already has a consumer');
        started = true;
        try {
          while (true) {
            signal.throwIfAborted();
            const result = await invoke(instance, handle, { kind: 'read' }) as PluginProcessChunk | undefined;
            signal.throwIfAborted();
            if (!result) {
              drained = true;
              unlisten();
              return;
            }
            yield result;
          }
        } finally {
          if (!drained) {
            await cancel().catch(() => {});
            unregister();
          }
        }
      },
    },
    write: async (bytes) => {
      signal.throwIfAborted();
      await invoke(instance, handle, { kind: 'write', bytes });
    },
    end: async () => {
      signal.throwIfAborted();
      await invoke(instance, handle, { kind: 'end' });
    },
    cancel: async () => {
      await cancel();
      unregister();
    },
  };
}
