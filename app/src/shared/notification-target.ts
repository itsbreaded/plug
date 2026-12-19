import type { ToastMessage, WorldSnapshot } from '@plug/sdk';

// A terminal can move between panes. Its address can also be reused on a
// different core, including when a remote alias is reassigned.
function destination(world: WorldSnapshot, note: ToastMessage) {
  if (!world.connected || !world.coreId || !note.terminalAddress) return;
  const terminal = world.terminals.find(t => t.address === note.terminalAddress);
  if (!terminal || terminal.state !== 'live' || !Number.isSafeInteger(terminal.created_ms) ||
      (note.terminalCreatedMs !== undefined && note.terminalCreatedMs !== terminal.created_ms)) return;
  const machine = terminal.machine;
  let peerId: string | null = null;
  if (machine !== null) {
    const peer = world.machines.find(m => m.name === machine && m.connected)?.raw;
    if (!peer || typeof peer !== 'object' || !('id' in peer) || typeof peer.id !== 'string' || !peer.id) return;
    peerId = peer.id;
  }
  return { terminal, coreId: world.coreId, peerId };
}

export function bindNotification<T extends ToastMessage>(world: WorldSnapshot, note: T): T {
  const target = destination(world, note);
  if (!target) return { ...note, terminalOrigin: undefined };
  return { ...note, terminalCreatedMs: target.terminal.created_ms,
    terminalOrigin: { coreId: target.coreId, peerId: target.peerId } };
}

export function notificationTarget(world: WorldSnapshot, note: ToastMessage) {
  if (!note.terminalOrigin || note.terminalCreatedMs === undefined) return;
  const target = destination(world, note);
  if (!target || target.coreId !== note.terminalOrigin.coreId || target.peerId !== note.terminalOrigin.peerId) return;
  const doc = world.docs.find(doc => doc.machine === target.terminal.machine);
  if (!doc || doc.error) return;
  return target.terminal;
}
