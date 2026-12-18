import type { PluginCleanup } from '@plug/sdk';

export class PluginLifetime {
  private readonly callbacks: PluginCleanup[] = [];
  private readonly cleanupTasks: Promise<boolean>[] = [];
  private readonly aborted: Promise<void>;

  constructor(
    readonly signal: AbortSignal,
    private readonly reportCleanup: (error: unknown) => void,
  ) {
    this.aborted = new Promise((resolve) => {
      if (signal.aborted) resolve();
      else signal.addEventListener('abort', () => {
        for (const callback of this.callbacks.splice(0).reverse()) this.clean(callback);
        resolve();
      }, { once: true });
    });
  }

  register(cleanup: PluginCleanup | void): () => void {
    if (cleanup === undefined) return () => {};
    if (typeof cleanup !== 'function') throw new TypeError('Expected a cleanup function');
    if (this.signal.aborted) this.clean(cleanup);
    else this.callbacks.push(cleanup);
    return () => {
      const index = this.callbacks.indexOf(cleanup);
      if (index >= 0) this.callbacks.splice(index, 1);
    };
  }

  private clean(cleanup: PluginCleanup): void {
    this.cleanupTasks.push(Promise.resolve().then(cleanup).then(() => true, (error) => {
      this.reportCleanup(error);
      return false;
    }));
  }

  async retired(start: Promise<void>): Promise<void> {
    await this.aborted;
    await start.catch(() => {});
    if (!(await Promise.all(this.cleanupTasks)).every(Boolean)) throw new Error('Previous plugin service cleanup failed');
  }
}

export function waitForPluginRetirement(retired: Promise<void>, signal: AbortSignal, timeout = 5000): Promise<void> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
    };
    const abort = () => { finish(); reject(signal.reason); };
    const timer = setTimeout(() => {
      finish();
      reject(new Error('Previous plugin service cleanup is still pending'));
    }, timeout);
    signal.addEventListener('abort', abort, { once: true });
    void retired.then(
      () => { finish(); resolve(); },
      (error: unknown) => { finish(); reject(error); },
    );
  });
}
