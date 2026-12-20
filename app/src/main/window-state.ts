import fs from 'node:fs';
import path from 'node:path';

export interface WindowRectangle {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WindowState extends WindowRectangle {
  maximized: boolean;
}

export interface WindowPlacement {
  bounds: WindowRectangle | Pick<WindowRectangle, 'width' | 'height'>;
  maximized: boolean;
}

export const DEFAULT_WINDOW_WIDTH = 1440;
export const DEFAULT_WINDOW_HEIGHT = 920;
export const MIN_WINDOW_WIDTH = 940;
export const MIN_WINDOW_HEIGHT = 600;

function finiteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function readWindowState(file: string): WindowState | null {
  try {
    const raw: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const record = raw as Record<string, unknown>;
    if (
      !finiteNumber(record.x) ||
      !finiteNumber(record.y) ||
      !finiteNumber(record.width) ||
      !finiteNumber(record.height) ||
      record.width <= 0 ||
      record.height <= 0
    ) {
      return null;
    }
    return {
      x: Math.round(record.x),
      y: Math.round(record.y),
      width: Math.round(record.width),
      height: Math.round(record.height),
      maximized: record.maximized === true,
    };
  } catch {
    return null;
  }
}

export function writeWindowState(file: string, state: WindowState): void {
  const tmp = `${file}.tmp-${process.pid}`;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
    fs.renameSync(tmp, file);
  } catch {
    try {
      fs.rmSync(tmp, { force: true });
    } catch {}
  }
}

function overlapArea(a: WindowRectangle, b: WindowRectangle): number {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return width > 0 && height > 0 ? width * height : 0;
}

function distanceToCenter(bounds: WindowRectangle, area: WindowRectangle): number {
  const cx = bounds.x + bounds.width / 2;
  const cy = bounds.y + bounds.height / 2;
  const nx = Math.min(Math.max(cx, area.x), area.x + area.width);
  const ny = Math.min(Math.max(cy, area.y), area.y + area.height);
  return Math.hypot(cx - nx, cy - ny);
}

export function resolveWindowPlacement(
  saved: WindowState | null,
  workAreas: WindowRectangle[],
): WindowPlacement {
  const width = Math.max(MIN_WINDOW_WIDTH, Math.round(saved?.width ?? DEFAULT_WINDOW_WIDTH));
  const height = Math.max(MIN_WINDOW_HEIGHT, Math.round(saved?.height ?? DEFAULT_WINDOW_HEIGHT));
  if (!saved) {
    return { bounds: { width, height }, maximized: false };
  }

  const bounds: WindowRectangle = { x: saved.x, y: saved.y, width, height };
  if (workAreas.length === 0 || workAreas.some((area) => overlapArea(bounds, area) > 0)) {
    return { bounds, maximized: saved.maximized };
  }

  const nearest = workAreas.reduce((best, area) =>
    distanceToCenter(bounds, area) < distanceToCenter(bounds, best) ? area : best,
  );
  const fittedWidth = Math.min(width, nearest.width);
  const fittedHeight = Math.min(height, nearest.height);
  return {
    bounds: {
      x: nearest.x + Math.round((nearest.width - fittedWidth) / 2),
      y: nearest.y + Math.round((nearest.height - fittedHeight) / 2),
      width: fittedWidth,
      height: fittedHeight,
    },
    maximized: saved.maximized,
  };
}

/** Keep the entire normal panel reachable, including on negative-coordinate displays. */
export function panelBounds(saved: WindowState | null, areas: WindowRectangle[]): WindowRectangle | undefined {
  if (!saved || !areas.length) return;
  const area = areas.reduce((best, candidate) => {
    const extra = overlapArea(saved, candidate) - overlapArea(saved, best);
    return extra > 0 || (extra === 0 && distanceToCenter(saved, candidate) < distanceToCenter(saved, best))
      ? candidate : best;
  });
  const width = Math.min(saved.width, area.width);
  const height = Math.min(saved.height, area.height);
  return {
    x: Math.max(area.x, Math.min(saved.x, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(saved.y, area.y + area.height - height)),
    width, height,
  };
}
