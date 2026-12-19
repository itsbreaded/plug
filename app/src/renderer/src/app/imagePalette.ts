import { validateTheme } from './theme';

type RGB = number[];

// Sample the original artwork before terminal opacity or the current theme is applied.
export function imagePalette(pixels: ArrayLike<number>) {
  const bins = new Map<number, { count: number; sum: RGB }>();
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i]!, g = pixels[i + 1]!, b = pixels[i + 2]!, weight = pixels[i + 3]! / 255;
    if (!weight) continue;
    const key = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5);
    const bin = bins.get(key) || { count: 0, sum: [0, 0, 0] };
    bin.count += weight;
    bin.sum[0]! += r * weight;
    bin.sum[1]! += g * weight;
    bin.sum[2]! += b * weight;
    bins.set(key, bin);
  }
  if (!bins.size) return null;
  const colors = [...bins.values()].map(({ count, sum }) => {
    const rgb = sum.map(v => v / count);
    const chroma = Math.max(...rgb) - Math.min(...rgb);
    return { rgb, count, score: Math.sqrt(count) * (chroma + 8) };
  });
  const base = colors.reduce((a, b) => a.count >= b.count ? a : b).rgb;
  const vivid = colors.reduce((a, b) => a.score >= b.score ? a : b).rgb;
  const light = base[0]! * .299 + base[1]! * .587 + base[2]! * .114 > 170;
  const mix = (a: RGB, b: RGB, amount: number) => a.map((v, i) => v + (b[i]! - v) * amount);
  const gray = (v: number) => [v, v, v];
  const hex = (rgb: RGB) => '#' + rgb.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
  const tone = (dark: number, pale: number) => hex(mix(gray(light ? pale : dark), base, .09));
  const ink = (rgb: RGB, amount: number) => hex(mix(rgb, gray(light ? 0 : 255), amount));
  const accent = ink(vivid, light ? .63 : .58);
  // Preserve recognizable ANSI and status hues while tinting them with the image.
  const hues = [[226,56,62],[32,171,84],[220,153,10],[45,111,227],[170,72,203],[0,165,178]];
  const ansiColors = (amount: number) => hues.map(rgb => ink(mix(rgb, vivid, .12), amount));
  const normal = ansiColors(light ? .34 : .35);
  const bright = ansiColors(light ? .18 : .60);
  return {
    colorScheme: light ? 'light' : 'dark', background: tone(9, 253), chrome: tone(14, 246),
    surface: tone(21, 239), raised: tone(30, 231), hover: tone(42, 220), border: tone(58, 194),
    foreground: tone(249, 10), muted: tone(189, 68), dim: tone(153, 97), accent,
    selected: hex(mix(gray(light ? 235 : 36), vivid, .19)),
    selectionBg: accent + '52', working: accent, done: normal[1], danger: normal[0],
    warning: normal[2], blocked: normal[2],
    ansi: [tone(44, 24), ...normal, tone(224, 85), tone(140, 104), ...bright, tone(255, 46)],
  };
}

// Weight the midpoint for surfaces and keep both stops available for the accent.
export function sampleGradient(from: string, to: string) {
  const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const start = rgb(from), end = rgb(to);
  const middle = start.map((channel, i) => Math.round((channel + end[i]!) / 2));
  return validateTheme(imagePalette([...middle, 255, ...middle, 255, ...start, 255, ...end, 255]));
}

export function sampleArtwork(image: HTMLImageElement) {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.drawImage(image, 0, 0, 64, 64);
    const colors = imagePalette(context.getImageData(0, 0, 64, 64).data);
    return colors ? validateTheme(colors) : undefined;
  } catch { return undefined; }
}
