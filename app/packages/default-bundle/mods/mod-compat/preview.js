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
      function Controls({ button, spaceKey }) {
        // Keep save state here as the tray moves between the sidebar and compact header.
        const [slot, setSlot] = R.useState(null);
        R.useLayoutEffect(() => {
          const side = document.querySelector('[data-region="sidebar-top"]');
          const tabs = document.querySelector('[data-region="tabs"]');
          const desktop = document.querySelector('[data-region="desktop"]');
          const place = () =>
            setSlot(
              side?.offsetWidth >= 160
                ? side
                : tabs?.offsetWidth
                  ? tabs
                  : desktop?.offsetWidth
                    ? desktop
                    : null,
            );
          const observer = new ResizeObserver(place);
          if (side) observer.observe(side);
          if (tabs) observer.observe(tabs);
          if (desktop) observer.observe(desktop);
          place();
          return () => observer.disconnect();
        }, [spaceKey]);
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
        function icon(action, label, path, disabled, importing = false) {
          return h(
            'button',
            {
              type: 'button',
              title: label + ' · ' + name,
              'aria-label': label,
              disabled,
              onClick: action,
              'data-import-preview': importing ? '' : undefined,
            },
            h(
              'svg',
              {
                width: 16,
                height: 16,
                viewBox: '0 0 24 24',
                fill: 'none',
                stroke: 'currentColor',
                strokeWidth: 1.8,
                strokeLinecap: 'round',
                strokeLinejoin: 'round',
                'aria-hidden': true,
              },
              h('path', { d: path }),
            ),
          );
        }
        const tray = h(
          'div',
          { 'data-layout-preview': name, role: 'group', 'aria-label': 'Preview · ' + name },
          icon(close, 'Exit preview', 'M13 4h7v16h-7 M9 7l-5 5 5 5 M4 12h12', busy),
          icon(
            persist,
            saved ? 'Imported' : busy ? 'Importing…' : 'Import to Plug',
            saved ? 'M5 12l4 4L19 6' : 'M12 3v12m-5-5 5 5 5-5 M4 15v5h16v-5',
            busy || saved,
            true,
          ),
        );
        return h(
          R.Fragment,
          null,
          h(
            'style',
            null,
            `
            [data-region="tabs"], [data-region="sidebar-top"] { flex-direction:row !important; -webkit-app-region:drag; }
            [data-region="tabs"] { padding-right:132px !important; }
            :is([data-region="tabs"],[data-region="sidebar-top"]) :is(button,input,[role="button"],[style*="cursor:"]) { -webkit-app-region:no-drag; }
            [data-layout-preview] { display:flex; align-items:center; flex:none; gap:2px; padding:0 6px; -webkit-app-region:no-drag; }
            [data-region="sidebar-top"] > [data-layout-preview] { padding:11px 6px 0 0; }
            [data-region="tabs"] > [data-layout-preview] { order:-1; }
            [data-region="desktop"] > [data-layout-preview] { order:-1; height:36px; justify-content:center; background:var(--plug-surface); }
            [data-region="desktop"]:has(> [data-layout-preview]) > section { min-height:0; flex:1; }
            [data-region="desktop"]:has(> [data-layout-preview]) ~ [data-region="main"] { padding-top:38px !important; -webkit-app-region:drag; }
            [data-region="desktop"] ~ [data-region="main"] > * { -webkit-app-region:no-drag; }
            [data-layout-preview] button { display:grid; place-items:center; width:26px; height:26px; border:0; border-radius:7px; color:var(--plug-muted); background:transparent; cursor:pointer; }
            [data-layout-preview] button[data-import-preview] { color:var(--plug-accent); }
            [data-layout-preview] button:hover:enabled { background:var(--plug-hover); color:var(--plug-foreground); }
            [data-layout-preview] button:focus-visible { outline:1px solid var(--plug-accent); outline-offset:-1px; }
            [data-layout-preview] button:disabled { opacity:.6; cursor:default; }
          `,
          ),
          slot
            ? ctx.createPortal(tray, slot)
            : h(
                'div',
                {
                  style: {
                    position: 'fixed',
                    left: 4,
                    top: 5,
                    zIndex: 80,
                    background: 'var(--plug-surface)',
                    borderRadius: 7,
                  },
                },
                tray,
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
