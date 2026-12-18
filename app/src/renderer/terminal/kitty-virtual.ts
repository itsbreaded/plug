export interface VirtualPlacement {
  imageId: number;
  placementId: number;
  columns: number;
  rows: number;
  offsetX: number;
  offsetY: number;
  sourceX: number;
  sourceY: number;
  sourceWidth: number;
  sourceHeight: number;
}

function decodeAscii(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i] ?? 0);
  return s;
}

function parseControl(text: string): Map<string, string> {
  const parts = text.split(',');
  const map = new Map<string, string>();
  for (const part of parts) {
    if (!part) continue;
    const eq = part.indexOf('=');
    if (eq < 0) map.set(part, '1');
    else map.set(part.slice(0, eq), part.slice(eq + 1));
  }
  return map;
}

function intOf(map: Map<string, string>, key: string, fallback = 0): number {
  const v = map.get(key);
  if (v === undefined) return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

export class KittyVirtualTracker {
  // Only control fields are needed here. Ghostty owns the image payload.
  private readonly header = new Uint8Array(1024);
  private length = 0;
  private prefix = 0;
  private payload = false;
  private escape = false;
  readonly placements = new Map<string, VirtualPlacement>();

  constructor(
    private readonly invalidateImage?: (imageId: number | null) => void,
    private readonly onPlacementsChanged?: () => void,
  ) {}

  feed(data: Uint8Array): void {
    for (let i = 0; i < data.length; i++) {
      if (this.prefix === 0) {
        i = data.indexOf(0x1b, i);
        if (i < 0) return;
        this.prefix = 1;
        continue;
      }
      const byte = data[i]!;
      if (this.prefix < 3) {
        const expected = this.prefix === 1 ? 0x5f : 0x47;
        this.prefix = byte === expected ? this.prefix + 1 : byte === 0x1b ? 1 : 0;
        continue;
      }
      if (byte === 0x07 || (this.escape && byte === 0x5c)) {
        const control = decodeAscii(this.header.subarray(0, this.length));
        this.prefix = this.length = 0;
        this.payload = this.escape = false;
        this.command(parseControl(control));
        continue;
      }
      this.escape = byte === 0x1b;
      if (byte === 0x3b) this.payload = true;
      if (!this.payload && !this.escape && this.length < this.header.length) {
        this.header[this.length++] = byte;
      }
    }
  }

  private command(ctrl: Map<string, string>): void {
    const action = ctrl.get('a') ?? 't';
    const imageId = intOf(ctrl, 'i', 0);
    if ((action === 't' || action === 'T') && imageId) this.invalidateImage?.(imageId);
    if (action === 'd') {
      const d = ctrl.get('d') || '';
      if (d === 'A') this.invalidateImage?.(null);
      if (d === 'I' && imageId) this.invalidateImage?.(imageId);
      const placementId = intOf(ctrl, 'p', -1);
      let changed = false;
      for (const [key, p] of [...this.placements]) {
        const byImage = (d === 'i' || d === 'I') && p.imageId === imageId;
        const byPlacement =
          (d === 'p' || d === 'P') &&
          p.placementId === placementId &&
          (imageId === 0 || p.imageId === imageId);
        const all = d === 'a' || d === 'A';
        if (all || byImage || byPlacement) {
          this.placements.delete(key);
          changed = true;
        }
      }
      if (changed) this.onPlacementsChanged?.();
      return;
    }
    if (action !== 'p' && action !== 'T') return;
    const virtual = ctrl.get('U') === '1';
    if (!virtual) return;
    if (!imageId) return;
    const placementId = intOf(ctrl, 'p', 0);
    const key = `${imageId}:${placementId}`;
    this.placements.set(key, {
      imageId,
      placementId,
      columns: Math.max(0, intOf(ctrl, 'c', 0)),
      rows: Math.max(0, intOf(ctrl, 'r', 0)),
      offsetX: Math.max(0, intOf(ctrl, 'X', 0)),
      offsetY: Math.max(0, intOf(ctrl, 'Y', 0)),
      sourceX: Math.max(0, intOf(ctrl, 'x', 0)),
      sourceY: Math.max(0, intOf(ctrl, 'y', 0)),
      sourceWidth: Math.max(0, intOf(ctrl, 'w', 0)),
      sourceHeight: Math.max(0, intOf(ctrl, 'h', 0)),
    });
    this.onPlacementsChanged?.();
  }

  get(imageId: number, placementId: number): VirtualPlacement | null {
    return this.placements.get(`${imageId}:${placementId}`) || null;
  }

  clear(): void {
    this.placements.clear();
  }
}
