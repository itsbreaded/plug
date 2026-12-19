import type { WorldSnapshot } from '@plug/sdk';

export function terminalPeerId(machines: WorldSnapshot['machines'], machine: string | null): string | null {
  if (machine === null) return null;
  const raw = machines.find(m => m.name === machine && m.connected)?.raw;
  return raw && typeof raw === 'object' && 'id' in raw && typeof raw.id === 'string' && raw.id ? raw.id : null;
}
