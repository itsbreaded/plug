export class TerminalSurfaceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TerminalSurfaceError';
  }
}

export type TerminalBytes =
  Uint8Array | ArrayBuffer | number[] | string | { type: 'Buffer'; data: number[] } | ArrayLike<number>;

export function normalizeBytes(data: TerminalBytes): Uint8Array {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (Array.isArray(data)) return Uint8Array.from(data);
  if (typeof data === 'string') return new TextEncoder().encode(data);
  if (data && typeof data === 'object' && 'type' in data && data.type === 'Buffer' && 'data' in data) {
    const inner = data.data;
    if (Array.isArray(inner)) return Uint8Array.from(inner);
  }
  if (data && typeof data === 'object' && 'length' in data && typeof data.length === 'number') {
    return Uint8Array.from(data as ArrayLike<number>);
  }
  throw new TerminalSurfaceError('terminal bytes are not a byte sequence');
}

export interface TerminalSurfaceLike {
  element: HTMLElement;
  instanceId: string;
  init(options: { cols: number; rows: number }): Promise<unknown>;
  write(bytes: TerminalBytes): Promise<void> | void;
  resize(cols: number, rows: number): void;
  focus(): void;
  blur(): void;
  getCellSize(): [number, number];
  getDisplayFacts(): { fg: string; bg: string; cursor: string; cell: [number, number] };
  getState(): Record<string, unknown>;
  mount(container: HTMLElement): unknown;
  reparent(container: HTMLElement): unknown;
  onHumanInput(callback: (bytes: Uint8Array) => void): () => void;
  onAutomaticReply(callback: (bytes: Uint8Array) => void): () => void;
  onResize(callback: (cols: number, rows: number) => void): () => void;
  getSelectedText(): string;
  clearSelection(): void;
  dispose(): void;
}

const REQUIRED_METHODS = [
  'init',
  'write',
  'resize',
  'focus',
  'blur',
  'getCellSize',
  'getDisplayFacts',
  'getState',
  'mount',
  'reparent',
  'onHumanInput',
  'onAutomaticReply',
  'onResize',
  'dispose',
] as const;

export function validateSurface<T extends object>(surface: T): T {
  if (!surface || typeof surface !== 'object') throw new TerminalSurfaceError('surface must be an object');
  const candidate = surface as Partial<TerminalSurfaceLike> & Record<string, unknown>;
  if (!(candidate.element instanceof HTMLElement))
    throw new TerminalSurfaceError('surface.element must be an HTMLElement');
  if (typeof candidate.instanceId !== 'string' || !candidate.instanceId) {
    throw new TerminalSurfaceError('surface.instanceId must be a non-empty string');
  }
  for (const method of REQUIRED_METHODS) {
    if (typeof candidate[method] !== 'function') {
      throw new TerminalSurfaceError(`surface.${method} is required by the terminal-surface contract`);
    }
  }
  return surface;
}
