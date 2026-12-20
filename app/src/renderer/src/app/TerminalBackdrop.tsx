import { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import { useKernel } from './context';
import type { TerminalBackground } from '@plug/sdk';
import type { KernelState } from './store';

export function resolveBackground(state: KernelState) {
  return (state.previewBackgrounds ?? state.settings.terminalBackgrounds)?.all
    ?? state.layoutBackground ?? state.theme.terminalBackground;
}

export const SharedBackdrop = createContext(false);

/** Paint one image beneath a split tree without remounting terminals on fit changes. */
export function TerminalBackgroundGroup({ scope = 'span', children }: { scope?: 'span' | 'app'; children: React.ReactNode }) {
  const kernel = useKernel();
  const background = useSyncExternalStore(kernel.subscribe, () => resolveBackground(kernel.getState()));
  const inherited = useContext(SharedBackdrop);
  const shared = !inherited && background?.kind === 'image' && background.fit === scope;
  return <SharedBackdrop.Provider value={inherited || shared}>
    {shared && <TerminalBackdrop value={background} />}
    {children}
  </SharedBackdrop.Provider>;
}

// Share a decoded local image across splits and the settings preview.
const images = new Map<string, { users: number; image: Promise<HTMLImageElement> }>();

async function loadImage(path: string) {
  const bytes = await window.plug.readBackgroundImage(path);
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)]));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

export function useBackgroundImage(path: string) {
  const [image, setImage] = useState<{ path: string; decoded?: HTMLImageElement }>();
  useEffect(() => {
    setImage(undefined);
    if (!path || typeof path !== 'string') return;
    const entry = images.get(path) ?? { users: 0, image: loadImage(path) };
    images.set(path, entry);
    entry.users++;
    let active = true;
    void entry.image.catch(() => undefined).then(decoded => {
      if (!active) return;
      setImage({ path, decoded });
    });
    return () => {
      active = false;
      if (--entry.users === 0) {
        images.delete(path);
        void entry.image.then(decoded => URL.revokeObjectURL(decoded.src), () => {});
      }
    };
  }, [path]);
  return image?.path === path ? image : undefined;
}

export function TerminalBackdrop({ value, onImageReady }: {
  value: TerminalBackground;
  onImageReady?: (path: string, image?: HTMLImageElement) => void;
}) {
  const path = value.kind === 'image' ? value.path : '';
  const image = useBackgroundImage(path);
  useEffect(() => {
    if (image) onImageReady?.(image.decoded ? path : '', image.decoded);
  }, [image, path, onImageReady]);

  if (value.kind === 'plain') return null;
  const opacity = Number.isFinite(value.opacity) ? Math.max(0, Math.min(1, value.opacity)) : 0.05;
  const style = { position: 'absolute', inset: 0, pointerEvents: 'none', opacity } as const;
  if (value.kind === 'gradient' && [value.from, value.to].every(color => /^#[a-f0-9]{6}$/i.test(color))) {
    return <div className="plug-terminal-backdrop" style={{ ...style,
      backgroundImage: 'linear-gradient(135deg, ' + value.from + ', ' + value.to + ')' }} />;
  }
  if (value.kind !== 'image' || !path || image?.path !== path) return null;
  if (!image.decoded) return onImageReady ? <span role="alert">Cannot load image. Choose a PNG or JPEG up to 32 MB.</span> : null;
  return <div className="plug-terminal-backdrop" style={{ ...style,
    backgroundImage: 'url("' + image.decoded.src + '")',
    backgroundPosition: value.fit === 'tile' ? 'left top' : 'center',
    backgroundSize: value.fit === 'stretch' ? '100% 100%' : value.fit === 'tile' ? 'auto' : value.fit === 'contain' ? 'contain' : 'cover',
    backgroundRepeat: value.fit === 'tile' ? 'repeat' : 'no-repeat',
  }} />;
}
