import { useEffect, useState } from 'react';
import type { TerminalBackground } from '@plug/sdk';

export function resolveBackground(
  backgrounds: Record<string, TerminalBackground> | undefined,
  machine: string | null, space?: string,
) {
  return (space ? backgrounds?.['space:' + space] : undefined) ??
    backgrounds?.['machine:' + (machine ?? '')] ?? backgrounds?.all;
}

// Share a decoded local image across splits and the settings preview.
const images = new Map<string, { users: number; url: Promise<string> }>();

async function loadImage(path: string) {
  const bytes = await window.plug.readBackgroundImage(path);
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)]));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return url;
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

export function TerminalBackdrop({ value, onImageReady }: {
  value: TerminalBackground;
  onImageReady?: (path: string) => void;
}) {
  const path = value.kind === 'image' ? value.path : '';
  const [image, setImage] = useState<{ path: string; url: string }>();
  useEffect(() => {
    if (!path || typeof path !== 'string') return;
    const entry = images.get(path) ?? { users: 0, url: loadImage(path) };
    images.set(path, entry);
    entry.users++;
    let active = true;
    void entry.url.catch(() => '').then(url => {
      if (!active) return;
      setImage({ path, url });
      onImageReady?.(url ? path : '');
    });
    return () => {
      active = false;
      if (--entry.users === 0) {
        images.delete(path);
        void entry.url.then(URL.revokeObjectURL, () => {});
      }
    };
  }, [path, onImageReady]);

  if (value.kind === 'plain') return null;
  const opacity = Number.isFinite(value.opacity) ? Math.max(0, Math.min(1, value.opacity)) : 0.25;
  const style = { position: 'absolute', inset: 0, pointerEvents: 'none', opacity } as const;
  if (value.kind === 'gradient' && [value.from, value.to].every(color => /^#[a-f0-9]{6}$/i.test(color))) {
    return <div className="plug-terminal-backdrop" style={{ ...style,
      backgroundImage: 'linear-gradient(135deg, ' + value.from + ', ' + value.to + ')' }} />;
  }
  if (value.kind !== 'image' || !path || image?.path !== path) return null;
  if (!image.url) return onImageReady ? <span role="alert">Cannot load image. Choose a PNG or JPEG up to 32 MB.</span> : null;
  return <div className="plug-terminal-backdrop" style={{ ...style,
    backgroundImage: 'url("' + image.url + '")',
    backgroundPosition: value.fit === 'tile' ? 'left top' : 'center',
    backgroundSize: value.fit === 'stretch' ? '100% 100%' : value.fit === 'tile' ? 'auto' : value.fit,
    backgroundRepeat: value.fit === 'tile' ? 'repeat' : 'no-repeat',
  }} />;
}
