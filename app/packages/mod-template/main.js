// Plug plugin mod template. Runtime mods are ESM files loaded by the renderer
// kernel; they never run in Electron's main process and only reach capabilities
// through the ctx.api/ctx.storage helpers passed by the kernel.
export default {
  title: 'Hello Plugin',
  settings: [{ key: 'greeting', label: 'Greeting', type: 'string', default: 'Hello from a Plug mod' }],
  commands: {
    'hello-plugin.greet': {
      title: 'Hello Plugin: greet',
      run(ctx) {
        const greeting = String(ctx.getSetting('greeting', 'Hello from a Plug mod'));
        ctx.notify('Hello Plugin', greeting, 'success');
      },
    },
  },
  panels: {
    // Slots supported by the default layout: sidebar.extra, status.right.
    'sidebar.extra': {
      render(ctx) {
        const React = ctx.React;
        const html = ctx.html;
        function Panel() {
          const greeting = String(ctx.getSetting('greeting', 'Hello from a Plug mod'));
          return html`<div className="plug-notes"><div className="plug-notes-head"><span>Hello Plugin</span><span className="plug-notes-hint">template</span></div><div style=${{ padding: '7px 8px', fontSize: '12px' }}>${greeting}</div></div>`;
        }
        return html`<${Panel} />`;
      },
    },
  },
};
