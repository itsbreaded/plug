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
        const [open, setOpen] = R.useState(false);
        const handle = R.useRef(null);
        const hideTimer = R.useRef(null);
        function reveal() {
          clearTimeout(hideTimer.current);
          setOpen(true);
        }
        function leave(event) {
          if (event.pointerType !== 'mouse') return;
          const tray = event.currentTarget;
          clearTimeout(hideTimer.current);
          hideTimer.current = setTimeout(() => {
            if (!tray.matches(':hover, :focus-within')) setOpen(false);
          }, 350);
        }
        R.useEffect(() => {
          if (!open) return;
          const tray = handle.current.parentElement;
          function dismiss(event) {
            if (event.type === 'keydown') {
              if (event.key !== 'Escape') return;
              event.stopPropagation();
              if (tray.contains(document.activeElement)) handle.current.focus();
            } else if (tray.contains(event.target)) return;
            setOpen(false);
          }
          document.addEventListener('pointerdown', dismiss, true);
          document.addEventListener('keydown', dismiss, true);
          return () => {
            clearTimeout(hideTimer.current);
            document.removeEventListener('pointerdown', dismiss, true);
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
        return h(
          R.Fragment,
          null,
          h(
            'style',
            null,
            `
            [data-region="tabs"], [data-region="sidebar-top"] { -webkit-app-region:drag; }
            [data-region="tabs"] { padding-right:132px !important; }
            :is([data-region="tabs"],[data-region="sidebar-top"]) :is(button,input,[role="button"],[style*="cursor:"]) { -webkit-app-region:no-drag; }
            [data-region="desktop"] ~ [data-region="main"] { padding-top:38px !important; -webkit-app-region:drag; }
            [data-region="desktop"] ~ [data-region="main"] > * { -webkit-app-region:no-drag; }
            /* Electron can intercept mouse events over a draggable title region underneath the flyout. */
            body:has([data-preview-actions]) :is([data-region="tabs"],[data-region="sidebar-top"],[data-region="desktop"] ~ [data-region="main"]) { -webkit-app-region:no-drag; }
            [data-layout-preview] { position:fixed; top:0; left:50%; transform:translateX(-50%); z-index:90; -webkit-app-region:no-drag; }
            [data-preview-handle] { display:block; position:relative; width:100px; height:10px; margin:auto; border:0; padding:0; background:transparent; cursor:pointer; }
            [data-preview-handle]::after { content:''; position:absolute; inset:0 6px auto; height:3px; background:var(--plug-accent); border-radius:0 0 4px 4px; }
            [data-layout-preview]:has([aria-expanded=true]) { background:var(--plug-surface); border-radius:0 0 9px 9px; box-shadow:0 3px 12px #0005,0 0 0 1px var(--plug-border); }
            [data-preview-actions] { display:flex; gap:6px; padding:0 8px 7px; white-space:nowrap; }
            [data-preview-actions] button:hover:enabled { background:var(--plug-hover) !important; }
            [data-layout-preview] button:focus-visible { outline:1px solid var(--plug-accent); outline-offset:-1px; }
            @media (prefers-reduced-motion:no-preference) {
              [data-preview-actions] { animation:plug-preview-open 120ms ease-out; }
              @keyframes plug-preview-open { from { opacity:0; transform:translateY(-6px); } }
            }
          `,
          ),
          h(
            'div',
            {
              'data-layout-preview': name,
              role: 'group',
              'aria-label': 'Preview · ' + name,
              onPointerEnter: reveal,
              onPointerLeave: leave,
              onFocus: reveal,
              onBlur: (e) => {
                if (!e.currentTarget.contains(e.relatedTarget) && !e.currentTarget.matches(':hover'))
                  setOpen(false);
              },
            },
            h('button', {
              ref: handle,
              'data-preview-handle': '',
              'aria-label': 'Layout preview actions · ' + name,
              'aria-expanded': open,
              onClick: () => {
                handle.current.focus();
                reveal();
              },
            }),
            open &&
              h(
                'div',
                { 'data-preview-actions': '' },
                h(
                  'button',
                  { 'data-exit-preview': '', style: button, disabled: busy, onClick: close },
                  'Exit preview',
                ),
                h(
                  'button',
                  {
                    'data-import-preview': '',
                    style: { ...button, borderColor: 'var(--plug-accent)' },
                    disabled: busy || saved,
                    onClick: persist,
                  },
                  saved ? 'Imported' : busy ? 'Importing…' : 'Import to Plug',
                ),
              ),
          ),
          message &&
            h(
              'div',
              {
                role: 'status',
                style: {
                  position: 'fixed',
                  top: 54,
                  left: '50%',
                  transform: 'translateX(-50%)',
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
