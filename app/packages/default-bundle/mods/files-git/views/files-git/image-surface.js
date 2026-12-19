import { panzoom } from '../../generated/media.js';

// Chromium loads SVG in image mode only. Never place document markup in the panel.
export function imageSurface(R) {
  const h = R.createElement;
  return function Picture({ src, width, height, label, controller, actual, revision, onScale, onDismiss }) {
    const ref = R.useRef(null);
    const owner = R.useRef(null);
    const [broken, setBroken] = R.useState(false);
    R.useLayoutEffect(() => {
      const frame = owner.current;
      const el = ref.current;
      if (!el || !frame || !src) return;
      const instance = panzoom(el, {
        maxZoom: 8, minZoom: .005, smoothScroll: false, bounds: true, boundsPadding: .15,
        filterKey: () => true, preventDefault: true,
      });
      const center = one => {
        const { clientWidth: w, clientHeight: h } = frame;
        if (!w || !h) return;
        const scale = one ? 1 : Math.max(.005, Math.min(1, (w - 16) / width, (h - 16) / height));
        instance.zoomAbs(0, 0, scale);
        instance.moveTo((w - width * scale) / 2, (h - height * scale) / 2);
        onScale?.(scale);
      };
      controller.current = {
        center,
        zoom: factor => instance.zoomTo(frame.clientWidth / 2, frame.clientHeight / 2, factor),
      };
      const changed = () => onScale?.(instance.getTransform().scale);
      instance.on('zoom', changed);
      const observer = new ResizeObserver(() => center(actual));
      observer.observe(frame);
      center(actual);
      return () => {
        controller.current = null;
        observer.disconnect();
        instance.off('zoom', changed);
        instance.dispose();
      };
    }, [src, width, height, actual, revision, controller, onScale]);
    const backdrop = 'repeating-conic-gradient(#8882 0% 25%, transparent 0% 50%) 50% / 16px 16px';
    return h('div', {
      ref: owner, 'data-image-viewport': '', tabIndex: 0,
      onClick: event => { if (event.target === event.currentTarget) onDismiss?.(); },
      onKeyDown: event => {
        const controls = controller.current;
        if (!controls) return;
        if (event.key === '0') controls.center(false);
        else if (event.key === '1') controls.center(true);
        else if (event.key === '+' || event.key === '=') controls.zoom(1.25);
        else if (event.key === '-') controls.zoom(.8);
        else return;
        event.stopPropagation();
        event.preventDefault();
      },
      style: { position: 'absolute', inset: 0, overflow: 'hidden', touchAction: 'none' },
    }, src && h('img', {
      alt: label, src, ref, draggable: false,
      onError: () => setBroken(true), onLoad: () => setBroken(false),
      style: { display: broken ? 'none' : 'block', width, height, maxWidth: 'none', maxHeight: 'none',
        transformOrigin: '0 0', cursor: 'grab', background: backdrop },
    }), (broken || !src) && h('div', { role: 'alert' }, 'Image unavailable'));
  };
}

export async function copyPng(src) {
  const source = new Image();
  source.src = src;
  await source.decode();
  const canvas = document.createElement('canvas');
  canvas.width = source.naturalWidth;
  canvas.height = source.naturalHeight;
  try {
    canvas.getContext('2d').drawImage(source, 0, 0);
    const png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!png) throw Error('Cannot encode image');
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
  } finally {
    canvas.width = canvas.height = 0;
  }
}
