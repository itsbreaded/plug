// One queue per peer, shared by Markdown, image tabs and both sides of a diff.
// Read priority at dispatch time so scrolling can overtake a long backlog.
const peers = new Map();

export function imageTransfer(on, load, { signal, priority = () => 0 } = {}) {
  const limit = on ? 2 : 3;
  if (signal?.aborted) return Promise.reject(signal.reason);
  const peer = peers.get(on) ?? { active: 0, waiting: new Set() };
  peers.set(on, peer);
  function pump() {
    while (peer.active < limit && peer.waiting.size) {
      let next, best = Infinity;
      for (const task of peer.waiting) {
        const rank = task.priority();
        if (!next || rank < best) { next = task; best = rank; }
        if (best === 0) break;
      }
      peer.waiting.delete(next);
      peer.active++;
      next.start().finally(() => {
        peer.active--;
        pump();
      });
    }
    if (!peer.active && !peer.waiting.size) peers.delete(on);
  }
  return new Promise((resolve, reject) => {
    const cancel = () => {
      peer.waiting.delete(task);
      reject(signal.reason);
    };
    const task = {
      priority,
      async start() {
        signal?.removeEventListener('abort', cancel);
        try {
          signal?.throwIfAborted();
          const result = await load();
          signal?.throwIfAborted();
          resolve(result);
        } catch (error) { reject(error); }
      },
    };
    peer.waiting.add(task);
    signal?.addEventListener('abort', cancel, { once: true });
    if (peer.waiting.size === 1 && peer.active < limit) queueMicrotask(pump);
  });
}
