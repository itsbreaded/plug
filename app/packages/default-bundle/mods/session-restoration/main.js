import { RecoveryList } from './recovery-list.mjs';

export function recoveryStatus(world, machine) {
  const documents = world.docs.filter(doc => machine === undefined || doc.machine === machine);
  const terminals = new Map(world.terminals.map(terminal => [terminal.address, terminal]));
  const panes = [];
  for (const doc of documents) {
    const connected = world.connected && !doc.error && (doc.machine === null
      || world.machines.some(entry => entry.name === doc.machine && entry.connected));
    const visit = (node, space, tab) => {
      if (node.type !== 'block') {
        for (const child of node.children) visit(child, space, tab);
        return;
      }
      if (!node.content.terminal) return;
      const address = doc.machine ? `${doc.machine}/${node.content.terminal}` : node.content.terminal;
      const terminal = terminals.get(address);
      const status = !connected || !terminal ? 'unknown'
        : terminal.state === 'finished' ? 'finished'
          : terminal.raw?.keep === true ? 'kept'
            : terminal.raw?.keep === false ? 'not_kept' : 'unknown';
      panes.push({
        machine: doc.machine, spaceId: space.id, tabId: tab.id, paneId: node.id,
        space: space.name || space.folder || 'Untitled Space',
        address, status,
        harness: connected && status !== 'finished' ? terminal?.status?.app || null : null,
        reason: !connected ? 'Reconnect to check this terminal.'
          : !terminal ? 'Waiting for the terminal list.'
          : status === 'finished' ? 'Exited terminals stay closed.'
          : status === 'not_kept' ? 'Core will not restart this terminal after loss.'
          : status === 'unknown' ? 'Core did not report a recovery setting.' : null,
      });
    };
    for (const space of doc.spaces) for (const tab of space.tabs) visit(tab.root, space, tab);
  }
  return panes;
}

function RecoveryPanel({ ctx }) {
  const world = ctx.api.useWorld();
  const panes = recoveryStatus(world);
  return panes.length ? ctx.html`<${RecoveryList} ctx=${ctx} panes=${panes} />`
    : ctx.html`<p>${world.connected ? 'No panes to check.' : 'Could not connect to herdr-core.'}</p>`;
}

export default {
  panels: {
    recovery: {
      slot: 'plugin.info',
      title: 'Terminal recovery',
      render: ctx => ctx.html`<${RecoveryPanel} ctx=${ctx} />`,
    },
  },
};
