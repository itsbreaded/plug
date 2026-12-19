import { defaultGreeting } from './greeting.js';

export default {
  title: 'Hello Plugin',
  settings: [{ key: 'greeting', label: 'Greeting', type: 'string', default: defaultGreeting }],
  commands: {
    'hello-plugin.greet': {
      title: 'Hello Plugin: greet',
      automation: {
        description: 'Read the configured greeting',
        target: null,
        effects: ['notification'],
        input: { type: 'null' },
        output: { type: 'object', properties: { greeting: { type: 'string' } }, required: ['greeting'], additionalProperties: false },
      },
      run(ctx) {
        const greeting = String(ctx.getSetting('greeting'));
        ctx.notify('Hello Plugin', greeting, 'success');
        return { greeting };
      },
    },
  },
  panels: {
    'sidebar.extra': {
      render(ctx) {
        return ctx.html`<section style=${{
          border:'1px solid var(--plug-border)', borderRadius:7, background:'var(--plug-surface)', overflow:'hidden',
        }}>
          <header style=${{
            display:'flex', justifyContent:'space-between', padding:'5px 7px', fontSize:10,
            color:'var(--plug-muted)', borderBottom:'1px solid var(--plug-border)',
          }}>Hello Plugin<span style=${{color:'var(--plug-dim)'}}>template</span></header>
          <div style=${{padding:'7px 8px', fontSize:12}}>${String(ctx.getSetting('greeting'))}</div>
        </section>`;
      },
    },
  },
};
