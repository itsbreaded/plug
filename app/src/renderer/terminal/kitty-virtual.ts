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
  private buf = new Uint8Array(0);
  readonly placements = new Map<string, VirtualPlacement>();

  feed(data: Uint8Array): void {
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    if (!bytes.length) return;
    if (this.buf.length) {
      const merged = new Uint8Array(this.buf.length + bytes.length);
      merged.set(this.buf, 0);
      merged.set(bytes, this.buf.length);
      this.buf = merged;
    } else {
      this.buf = bytes.slice();
    }
    if (this.buf.length > 2 * 1024 * 1024) this.buf = this.buf.subarray(this.buf.length - 65536);
    this.scan();
  }

  private scan(): void {
    let pos = 0;
    const buf = this.buf;
    while (pos < buf.length) {
      let start = -1;
      for (let i = pos; i + 2 < buf.length; i++) {
        if (buf[i] === 0x1b && buf[i + 1] === 0x5f && buf[i + 2] === 0x47) {
          start = i;
          break;
        }
      }
      if (start < 0) {
        pos = Math.max(pos, buf.length - 2);
        break;
      }
      let end = -1;
      let after = -1;
      for (let i = start + 3; i < buf.length; i++) {
        if (buf[i] === 0x07) {
          end = i;
          after = i + 1;
          break;
        }
        if (buf[i] === 0x1b && i + 1 < buf.length && buf[i + 1] === 0x5c) {
          end = i;
          after = i + 2;
          break;
        }
      }
      if (end < 0) {
        pos = start;
        break;
      }
      this.command(buf.subarray(start + 3, end));
      pos = after;
    }
    this.buf = buf.subarray(pos);
  }

  private command(bytes: Uint8Array): void {
    let semi = -1;
    const limit = Math.min(bytes.length, 1024);
    for (let i = 0; i < limit; i++) {
      if (bytes[i] === 0x3b) {
        semi = i;
        break;
      }
    }
    const ctrlBytes = semi >= 0 ? bytes.subarray(0, semi) : bytes.subarray(0, limit);
    let ctrl: Map<string, string>;
    try {
      ctrl = parseControl(decodeAscii(ctrlBytes));
    } catch {
      return;
    }
    const action = ctrl.get('a');
    if (!action) return;
    if (action === 'd') {
      const d = ctrl.get('d') || '';
      const imageId = intOf(ctrl, 'i', 0);
      const placementId = intOf(ctrl, 'p', -1);
      for (const [key, p] of [...this.placements]) {
        const byImage = (d === 'i' || d === 'I') && p.imageId === imageId;
        const byPlacement =
          (d === 'p' || d === 'P') &&
          p.placementId === placementId &&
          (imageId === 0 || p.imageId === imageId);
        const all = d === 'a' || d === 'A';
        if (all || byImage || byPlacement) this.placements.delete(key);
      }
      return;
    }
    if (action !== 'p' && action !== 'T') return;
    const virtual = ctrl.get('U') === '1';
    if (!virtual) return;
    const imageId = intOf(ctrl, 'i', 0);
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
  }

  get(imageId: number, placementId: number): VirtualPlacement | null {
    return this.placements.get(`${imageId}:${placementId}`) || null;
  }

  clear(): void {
    this.placements.clear();
  }
}
