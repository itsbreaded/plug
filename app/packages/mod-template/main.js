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
        const React = ctx.React;
        const html = ctx.html;
        function Panel() {
          const greeting = String(ctx.getSetting('greeting'));
          return html`<div className="plug-notes"><div className="plug-notes-head"><span>Hello Plugin</span><span className="plug-notes-hint">template</span></div><div style=${{ padding: '7px 8px', fontSize: '12px' }}>${greeting}</div></div>`;
        }
        return html`<${Panel} />`;
      },
    },
  },
};
