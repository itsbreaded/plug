// WTerm already batches DOM work across panes on the next animation frame.
// Share one clock for ordinary output, leaving interactive frames unrestricted.
const pending = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;
let nextFrame = 0;

function flush(): void {
  timer = undefined;
  nextFrame = performance.now() + 33;
  const frames = [...pending];
  pending.clear();
  for (const schedule of frames) schedule();
}

export class OutputRedraw {
  private interactiveUntil = 0;

  constructor(private readonly schedule: () => void) {}

  input(): void {
    this.interactiveUntil = performance.now() + 200;
    if (this.cancel()) this.schedule();
  }

  request(): void {
    const now = performance.now();
    if (now < this.interactiveUntil) {
      this.schedule();
      return;
    }
    pending.add(this.schedule);
    if (timer !== undefined) return;
    if (now >= nextFrame) flush();
    else timer = setTimeout(flush, Math.ceil(nextFrame - now));
  }

  cancel(): boolean {
    const removed = pending.delete(this.schedule);
    if (!pending.size && timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
    return removed;
  }
}

// Promise chains alone never yield to browser input. Share a turn across
// panes and check between complete stream frames, never inside a VT write.
export class OutputBudget {
  private queued = 0;
  private deadline = 0;
  private resume?: Promise<void>;

  enqueue(): void {
    this.queued++;
  }

  beforeWrite(): Promise<void> | undefined {
    if (this.resume) return this.resume;
    const now = performance.now();
    if (!this.deadline) this.deadline = now + 6;
    if (now < this.deadline) return;
    const browser = globalThis as { scheduler?: { yield(): Promise<void> } };
    const turn = browser.scheduler?.yield() ?? new Promise<void>(resolve => setTimeout(resolve, 0));
    this.resume = turn.then(() => {
      this.resume = undefined;
      this.deadline = performance.now() + 6;
    });
    return this.resume;
  }

  finish(): void {
    if (--this.queued === 0) this.deadline = 0;
  }
}
