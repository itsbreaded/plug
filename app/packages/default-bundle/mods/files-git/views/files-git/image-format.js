import { imageSize as inspect } from '../../generated/media.js';

const raster = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico']);

function imageExtension(path) {
  const ext = /\.([a-z]+)$/i.exec(path)?.[1].toLowerCase();
  return ext === 'svg' || raster.has(ext) ? ext : null;
}

function imageKind(path) {
  const ext = imageExtension(path);
  return ext === 'svg' ? 'svg' : ext ? 'image' : null;
}

export function imageSize(ext, bytes) {
  if (new TextDecoder().decode(bytes.subarray(0, 50)).startsWith('version https://git-lfs.github.com/spec/v1')) {
    throw new Error('Git LFS pointer · image contents are not available');
  }
  let size;
  try { size = inspect(bytes); } catch {}
  const type = ext === 'jpeg' ? 'jpg' : ext;
  if (size?.type !== type || !Number.isFinite(size.width) || !Number.isFinite(size.height) ||
      size.width <= 0 || size.height <= 0) throw new Error('Invalid or unsupported ' + ext.toUpperCase() + ' image');
  const width = Math.ceil(size.width), height = Math.ceil(size.height);
  if (width > 16384 || height > 16384 || width * height > 32_000_000) {
    throw new Error('Image dimensions exceed the preview limit');
  }
  return { width, height };
}

export default function create() {
  return { imageExtension, imageKind, imageSize };
}
