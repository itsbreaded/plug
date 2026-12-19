import { imageSurface, copyPng } from '../files-git/image-surface.js';

export default function create({ ctx, ui: UI, actions, imageUrl, props }) {
  const R = ctx.React;
  const h = R.createElement;
  const Picture = imageSurface(R);

  function Viewer() {
    const { path, width, height, name, fileName, overlay } = props;
    const src = imageUrl(path);
    const controller = R.useRef(null);
    const [scale, setScale] = R.useState(null);
    const close = () => actions.closeOverlay(overlay);
    const label = name || fileName || 'Image';
    const control = (id, text, action) =>
      h(
        'button',
        {
          type: 'button',
          className: 'plug-btn',
          'data-files-id': 'files-git-image-' + id,
          onClick: action,
          style: { padding: '3px 6px', minWidth: 25 },
        },
        text,
      );
    const notify = (title) => actions.notify({ title, body: label });
    return h(
      'div',
      {
        style: {
          position: 'absolute',
          inset: 0,
          display: 'flex',
          flexDirection: 'column-reverse',
          color: 'var(--plug-foreground)',
        },
      },
      h(
        'div',
        { style: { position: 'relative', flex: 1, minHeight: 0 } },
        h(Picture, { src, label, width, height, controller, onScale: setScale, onDismiss: close }),
      ),
      h(
        'div',
        {
          'data-files-id': 'files-git-image-toolbar',
          style: {
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            padding: '8px 4px',
            flexWrap: 'wrap',
            justifyContent: 'center',
            background: 'var(--plug-background)',
            position: 'relative',
          },
        },
        h(
          'span',
          {
            style: {
              minWidth: 0,
              maxWidth: 300,
              overflow: 'hidden',
              whiteSpace: 'nowrap',
              textOverflow: 'ellipsis',
              fontSize: 12,
            },
            title: label,
          },
          label,
        ),
        h('span', { style: { fontSize: 12 } }, scale && Math.round(scale * 100) + '%'),
        control('zoom-out', '−', () => controller.current?.zoom(0.8)),
        control('fit', 'Fit', () => controller.current?.center(false)),
        control('zoom-in', '+', () => controller.current?.zoom(1.25)),
        control('actual', '1:1', () => controller.current?.center(true)),
        control('copy', 'Copy', () =>
          copyPng(src).then(
            () => notify('Image copied'),
            (e) => notify(e.message),
          ),
        ),
        h(
          'a',
          {
            href: src,
            download: (fileName || label).replace(/[\\/:*?"<>|]/g, '_'),
            className: 'plug-btn',
            'data-files-id': 'files-git-image-download',
            style: { padding: '3px 6px' },
          },
          'Download',
        ),
        control('close', 'Close', close),
      ),
    );
  }
  class ImageViewer {
    render() {
      return UI.h(
        'div',
        {
          'data-files-id': 'files-git-image-overlay',
          style: { width: '100%', height: '100%', position: 'relative' },
        },
        h(Viewer),
      );
    }
  }
  return { default: ImageViewer };
}
