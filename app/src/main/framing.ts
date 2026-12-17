export const KIND = Object.freeze({
  DATA: 0,
  CREDIT: 1,
  CLOSE: 2,
  RESIZE: 3,
  FOCUS: 4,
  FACTS: 5,
  AUTOMATIC_INPUT: 6,
  SIZE_CONTROL: 7,
});

export const HEADER_BYTES = 9;
export const MAX_FRAME_BYTES = 16 * 1024 * 1024;

export type FramePayload = Buffer | Uint8Array | ArrayBuffer | string | number[] | null | undefined;

export interface Frame {
  channel: number;
  kind: number;
  payload: Buffer;
}

function toPayloadBuffer(payload: FramePayload): Buffer {
  if (Buffer.isBuffer(payload)) return payload;
  if (typeof payload === 'string') return Buffer.from(payload, 'utf8');
  if (payload instanceof Uint8Array)
    return Buffer.from(payload.buffer, payload.byteOffset, payload.byteLength);
  if (payload instanceof ArrayBuffer) return Buffer.from(payload);
  if (Array.isArray(payload)) return Buffer.from(payload);
  if (payload === undefined || payload === null) return Buffer.alloc(0);
  throw new TypeError('frame payload must be Buffer, Uint8Array, Array, string or null');
}

export function encodeFrame(channel: number, kind: number, payload?: FramePayload): Buffer {
  if (!Number.isInteger(channel) || channel < 0 || channel > 0xffffffff) {
    throw new RangeError('frame channel must be a uint32');
  }
  if (!Number.isInteger(kind) || kind < 0 || kind > 255) {
    throw new RangeError('frame kind must be a uint8');
  }
  const body = toPayloadBuffer(payload);
  if (body.length > MAX_FRAME_BYTES) throw new RangeError('frame payload too large');
  const out = Buffer.allocUnsafe(HEADER_BYTES + body.length);
  out.writeUInt32LE(channel >>> 0, 0);
  out.writeUInt8(kind & 0xff, 4);
  out.writeUInt32LE(body.length >>> 0, 5);
  if (body.length) body.copy(out, HEADER_BYTES);
  return out;
}

export class FrameDecoder {
  private buffer: Buffer = Buffer.alloc(0);
  readonly maxFrameBytes: number;

  constructor({ maxFrameBytes = MAX_FRAME_BYTES }: { maxFrameBytes?: number } = {}) {
    this.maxFrameBytes = maxFrameBytes;
  }

  push(chunk: Uint8Array): Frame[] {
    if (!chunk || chunk.length === 0) return [];
    const incoming = Buffer.isBuffer(chunk)
      ? chunk
      : Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
    this.buffer = this.buffer.length ? Buffer.concat([this.buffer, incoming]) : incoming;
    const frames: Frame[] = [];
    while (this.buffer.length >= HEADER_BYTES) {
      const channel = this.buffer.readUInt32LE(0);
      const kind = this.buffer.readUInt8(4);
      const length = this.buffer.readUInt32LE(5);
      if (length > this.maxFrameBytes) {
        this.buffer = Buffer.alloc(0);
        throw new RangeError(`frame too large: ${length} bytes`);
      }
      if (this.buffer.length < HEADER_BYTES + length) break;
      const payload = this.buffer.subarray(HEADER_BYTES, HEADER_BYTES + length);
      this.buffer = this.buffer.subarray(HEADER_BYTES + length);
      frames.push({ channel, kind, payload });
    }
    return frames;
  }

  reset(): void {
    this.buffer = Buffer.alloc(0);
  }
}
