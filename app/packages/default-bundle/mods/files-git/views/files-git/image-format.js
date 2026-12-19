export default function create(plugBindings) {
const raster = new Set(["png", "jpg", "jpeg", "gif", "webp", "bmp", "ico"]);

function imageExtension(path) {
  const ext = /\.([a-z]+)$/i.exec(path)?.[1].toLowerCase();
  return ext === "svg" || raster.has(ext) ? ext : null;
}

function imageKind(path) {
  const ext = imageExtension(path);
  return ext === "svg" ? "svg" : ext ? "image" : null;
}

function jpegSize(data) {
  const end = data.byteLength;
  if (data.getUint16(0) !== 0xffd8) return null;
  for (let i = 2; i + 3 < end;) {
    if (data.getUint8(i++) !== 0xff) return null;
    while (i < end && data.getUint8(i) === 0xff) i++;
    if (i + 2 >= end) return null;
    const marker = data.getUint8(i++);
    if (marker === 0xda || marker === 0xd9) return null;
    const length = data.getUint16(i);
    if (length < 2 || i + length > end) return null;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker) && length >= 8) {
      return [data.getUint16(i + 5), data.getUint16(i + 3)];
    }
    i += length;
  }
  return null;
}

function svgSize(bytes) {
  // SVG element names and length attributes are ASCII; only inspect the root.
  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
  const limit = Math.min(bytes.length, 65536);
  let prefix = "";
  for (let i = bom; i < limit; i += 4096) {
    prefix += String.fromCharCode(...bytes.subarray(i, Math.min(i + 4096, limit)));
  }
  // Skip leading comments and processing instructions once, without backtracking over them.
  prefix = prefix.trimStart();
  while (prefix.startsWith("<!--") || prefix.startsWith("<?")) {
    const close = prefix.startsWith("<!--") ? "-->" : "?>";
    const end = prefix.indexOf(close);
    if (end < 0) return null;
    prefix = prefix.slice(end + close.length).trimStart();
  }
  const root = /^<svg(?=[\s/>])((?:"[^"]*"|'[^']*'|[^"'>])*)>/.exec(prefix)?.[1];
  if (root === undefined) return null;
  const attributes = new Map();
  for (const match of root.matchAll(/([^\s=]+)\s*=\s*(["'])([\s\S]*?)\2/g)) attributes.set(match[1], match[3]);
  const box = attributes.get("viewBox")?.trim().split(/[\s,]+/).map(Number);
  const length = name => {
    const match = /^([+\d.eE-]+)\s*(px|in|cm|mm|pt|pc|q)?$/i.exec(attributes.get(name)?.trim() ?? "");
    if (!match) return null;
    return Number(match[1]) * ({ in: 96, cm: 96 / 2.54, mm: 96 / 25.4, pt: 96 / 72, pc: 16, q: 96 / 101.6 }[match[2]?.toLowerCase()] ?? 1);
  };
  const width = length("width"), height = length("height");
  const ratio = box?.length === 4 && box[2] > 0 && box[3] > 0 ? box[2] / box[3] : null;
  return [width ?? (height && ratio ? height * ratio : box?.[2] ?? 300),
    height ?? (width && ratio ? width / ratio : box?.[3] ?? 150)];
}

function imageSize(ext, bytes) {
  const key = "version https://git-lfs.github.com/spec/v1";
  if (bytes.length >= key.length && [...key].every((letter, i) => bytes[i] === letter.charCodeAt(0))) {
    throw new Error("Git LFS pointer · image contents are not available");
  }
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (offset) => data.getUint16(offset, true);
  const u32 = (offset) => data.getUint32(offset, true);
  const ascii = (offset, value) => [...value].every((letter, index) => bytes[offset + index] === letter.charCodeAt(0));
  let size, embeddedPng;
  if (ext === "svg") size = svgSize(bytes);
  else if (ext === "png" && bytes.length >= 45 && data.getUint32(0) === 0x89504e47 && data.getUint32(4) === 0x0d0a1a0a
    && ascii(12, "IHDR") && ascii(bytes.length - 8, "IEND")) size = [data.getUint32(16), data.getUint32(20)];
  else if ((ext === "jpeg" || ext === "jpg") && bytes.length >= 4) size = jpegSize(data);
  else if (ext === "gif" && bytes.length >= 14 && (ascii(0, "GIF87a") || ascii(0, "GIF89a"))) size = [u16(6), u16(8)];
  else if (ext === "bmp" && bytes.length >= 26 && ascii(0, "BM")) {
    const header = u32(14);
    if (header === 12) size = [u16(18), u16(20)];
    else if (header >= 40) size = [data.getInt32(18, true), Math.abs(data.getInt32(22, true))];
  } else if (ext === "ico" && bytes.length >= 22 && u16(0) === 0 && u16(2) === 1) {
    const count = u16(4);
    for (let i = 0; i < count && 22 + 16 * i <= bytes.length; i++) {
      const at = 6 + 16 * i, width = bytes[at] || 256, height = bytes[at + 1] || 256;
      const offset = u32(at + 12), length = u32(at + 8);
      if (offset < 6 + count * 16 || !length || offset + length > bytes.length) continue;
      if (!size || width * height > size[0] * size[1]) {
        size = [width, height];
        embeddedPng = ascii(offset + 1, "PNG") && bytes[offset] === 0x89 ? bytes.subarray(offset, offset + length) : undefined;
      }
    }
  } else if (ext === "webp" && bytes.length >= 25 && ascii(0, "RIFF") && ascii(8, "WEBP") && u32(4) + 8 <= bytes.length) {
    if (ascii(12, "VP8X") && bytes.length >= 30) size = [(u32(23) & 0xffffff) + 1, (u32(26) & 0xffffff) + 1];
    else if (ascii(12, "VP8L") && bytes[20] === 0x2f) {
      const packed = u32(21);
      size = [(packed & 0x3fff) + 1, ((packed >>> 14) & 0x3fff) + 1];
    } else if (ascii(12, "VP8 ") && bytes.length >= 30 && bytes[23] === 0x9d && bytes[24] === 1 && bytes[25] === 0x2a) {
      size = [u16(26) & 0x3fff, u16(28) & 0x3fff];
    }
  }
  if (!size || size.some(value => !Number.isFinite(value) || value <= 0)) {
    throw new Error(`Invalid or unsupported ${ext.toUpperCase()} image`);
  }
  const [width, height] = size.map(Math.ceil);
  if (width > 16384 || height > 16384 || width * height > 32_000_000) {
    throw new Error("Image dimensions exceed the preview limit");
  }
  // Give the native loader the PNG frame directly; its ICO decoder rejects
  // RGB PNG frames even though the standalone PNG decoder accepts them.
  return embeddedPng ? { ...imageSize("png", embeddedPng), embeddedPng } : { width, height };
}

return { imageExtension: imageExtension, imageKind: imageKind, imageSize: imageSize };
}
