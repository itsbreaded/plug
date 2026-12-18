import { herdr } from './herdr.js';
import { layout } from './layout.js';
import { viewPanel } from './panel.js';

export function previewLayout(ctx, name, result, save) {
  const { root, terminal } = result.preview;
  const directory = result.source.mods.replaceAll('\\', '/').replace(/\/+$/, '');
  const Panel = viewPanel(directory, herdr);
  const previewPackages = new Set(result.packages);
  const { React: R } = ctx,
    h = R.createElement;
  ctx.views.previewLayout(
    (api, close) => {
      function Controls({ button }) {
        const [busy, setBusy] = R.useState(false);
        const [saved, setSaved] = R.useState(false);
        const [message, report] = R.useState('');
        async function persist() {
          setBusy(true);
          try {
            await save();
            setSaved(true);
            report(
              'Select ' +
                result.id +
                ' in Layouts.' +
                (result.packages.length ? ' Enable its imported views there.' : ''),
            );
          } catch (e) {
            report(e.message);
          } finally {
            setBusy(false);
          }
        }
        return h(
          'div',
          {
            'data-layout-preview': name,
            style: {
              display: 'flex',
              gap: 8,
              alignItems: 'center',
              minWidth: 0,
              maxWidth: 'calc(100% - 132px)',
            },
          },
          h(
            'button',
            { style: { ...button, whiteSpace: 'nowrap' }, onClick: close, disabled: busy },
            'Exit preview',
          ),
          h(
            'button',
            {
              'data-import-preview': '',
              style: { ...button, whiteSpace: 'nowrap', borderColor: 'var(--plug-accent)' },
              disabled: busy || saved,
              onClick: persist,
            },
            saved ? 'Imported' : busy ? 'Importing…' : 'Import to Plug',
          ),
          h(
            'span',
            { title: name, style: { overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' } },
            name,
          ),
          message &&
            h(
              'div',
              {
                role: 'status',
                style: {
                  position: 'fixed',
                  top: 40,
                  left: 8,
                  maxWidth: 'min(460px,90vw)',
                  zIndex: 80,
                  ...button,
                  cursor: 'default',
                  padding: 10,
                  overflowWrap: 'anywhere',
                },
              },
              message,
              h('button', { style: { ...button, marginLeft: 8 }, onClick: () => report('') }, 'Dismiss'),
            ),
        );
      }
      return layout(api, null, root, undefined, terminal, {
        Controls,
        render(name, placement) {
          return h(Panel, { ctx, name, placement: { ...placement, previewPackages } });
        },
      });
    },
    result.files.theme ? JSON.parse(result.files.theme) : undefined,
  );
}
