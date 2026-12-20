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
        const [, refresh] = ctx.React.useReducer(n => n + 1, 0);
        const address = placement.address ?? ctx.api.getActiveAddress();
        ctx.React.useEffect(() => {
          if (!address) return;
          const stop = ctx.terminal.onOutput(address, () => refresh());
          refresh(); // Cover any output between render and subscription.
          return stop;
        }, [address]);
        const snapshot = address ? ctx.terminal.read(address, { area: 'screen' }) : undefined;
        // A new shell can have many unused screen rows below its prompt.
        const text = snapshot?.status === 'ready'
          ? snapshot.rows.map(row => row.text).join('\n').trimEnd().split('\n').slice(-10).join('\n')
          : snapshot?.reason ?? 'No selected terminal';
        return ctx.html`<pre>${text}</pre>`;
      },
    },
  },
} satisfies PluginModule;
