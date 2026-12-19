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
      function Controls() {
        const [open, setOpen] = R.useState(false);
        const trigger = R.useRef(null);
        R.useEffect(() => {
          if (!open) return;
          const group = trigger.current.parentElement;
          function dismiss(event) {
            if (event.type === 'keydown') {
              if (event.key !== 'Escape') return;
              event.stopPropagation();
              trigger.current.focus();
            } else if (group.contains(event.target)) return;
            setOpen(false);
          }
          document.addEventListener('pointerdown', dismiss, true);
          document.addEventListener('focusin', dismiss, true);
          document.addEventListener('keydown', dismiss, true);
          return () => {
            document.removeEventListener('pointerdown', dismiss, true);
            document.removeEventListener('focusin', dismiss, true);
            document.removeEventListener('keydown', dismiss, true);
          };
        }, [open]);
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
        // The window controls belong to Plug and stay mounted across guest layout changes.
        const controls = document.querySelector('.plug-titlebar-controls');
        const label = 'Layout preview · ' + name;
        const actions = h(
          'div',
          {
            'data-layout-preview': name,
            style: controls ? { order: -1 } : { position: 'fixed', right: 132, top: 0, zIndex: 1000 },
          },
          h(
            'style',
            null,
            `
            /* Electron includes padding in its native drag rectangle. Keep the whole box clear of the controls. */
            [data-region="tabs"] { margin-right:176px; }
            [data-region="tabs"] > [data-compat] > div > [data-compat-spacer] {
              align-self:stretch; min-width:8px;
            }
            body:not(:has([data-preview-actions])) [data-region="tabs"] > [data-compat] > div > [data-compat-spacer] {
              -webkit-app-region:drag;
            }
            [data-region="desktop"] ~ [data-region="main"] { padding-top:38px !important; }
            [data-preview-drag] { display:none; }
            body:has([data-region="desktop"] ~ [data-region="main"]):not(:has([data-preview-actions])) [data-preview-drag] {
              display:block; position:fixed; right:176px; top:0; width:min(320px,50vw); height:38px; -webkit-app-region:drag;
            }
            [data-layout-preview] { display:flex; -webkit-app-region:no-drag; }
            [data-preview-toggle] { color:var(--plug-accent); }
            [data-preview-toggle][aria-expanded=true] { background:var(--plug-hover); }
            [data-preview-actions] { position:fixed; right:8px; top:40px; display:grid; gap:3px; padding:5px; width:min(236px,90vw); background:var(--plug-surface); color:var(--plug-foreground); border:1px solid var(--plug-border); border-radius:8px; box-shadow:0 5px 18px #0005; -webkit-app-region:no-drag; }
            [data-preview-actions] > div { padding:5px 8px; font-size:12px; color:var(--plug-muted); overflow-wrap:anywhere; }
            [data-preview-actions] button { padding:7px 8px; border:0; border-radius:5px; background:transparent; color:inherit; cursor:pointer; text-align:left; }
            [data-preview-actions] button:hover:enabled { background:var(--plug-hover); }
            [data-preview-actions] button:focus-visible { outline:1px solid var(--plug-accent); }
            [data-preview-actions] button:disabled { opacity:.6; cursor:default; }
          `,
          ),
          h('div', { 'data-preview-drag': '', 'aria-hidden': true }),
          h(
            'button',
            {
              ref: trigger,
              type: 'button',
              className: 'plug-titlebar-btn',
              'data-preview-toggle': '',
              'aria-label': label,
              title: label,
              'aria-expanded': open,
              onClick: () => setOpen((value) => !value),
            },
            h(
              'svg',
              {
                width: 16,
                height: 16,
                viewBox: '0 0 24 24',
                fill: 'none',
                stroke: 'currentColor',
                strokeWidth: 1.7,
                'aria-hidden': true,
              },
              h('path', { d: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z' }),
              h('circle', { cx: 12, cy: 12, r: 3 }),
            ),
          ),
          open &&
            h(
              'div',
              { 'data-preview-actions': '', role: 'group', 'aria-label': label },
              h('div', null, label),
              h('button', { 'data-exit-preview': '', disabled: busy, onClick: close }, 'Exit preview'),
              h(
                'button',
                { 'data-import-preview': '', disabled: busy || saved, onClick: persist },
                saved ? 'Imported' : busy ? 'Importing…' : 'Import to Plug',
              ),
              message && h('div', { role: 'status' }, message),
            ),
        );
        return controls ? ctx.createPortal(actions, controls) : actions;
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
