import type { PluginModule } from '@plug/sdk';

export default {
  start(ctx) {
    const unsubscribe = ctx.api.bridge.onWorld((world) => {
      if (!world.connected) ctx.log('Waiting for herdr-core');
    });
    ctx.onCleanup(unsubscribe);
  },
  panels: {
    summary: {
      slot: 'workspace.bottom',
      title: 'Terminal summary',
      render(ctx, placement) {
        const snapshot = placement.address ? ctx.terminal.read(placement.address, { count: 10 }) : undefined;
        return ctx.html`<pre>${snapshot?.status === 'ready' ? snapshot.rows.map((row) => row.text).join('\n') : ''}</pre>`;
      },
    },
  },
} satisfies PluginModule;
