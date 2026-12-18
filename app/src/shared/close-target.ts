import type { LayoutNode, SpaceDoc } from '@plug/sdk';
import { AutomationError } from './automation-error';

type Member = [tab: string, pane: string, terminal: string | null];

/** Capture the target before crossing IPC or waiting for a document write. */
export function closeTarget(machine: string | null, space: SpaceDoc, tabId?: string, paneId?: string) {
  const address = (id: string | undefined | null) =>
    id && machine && !id.includes('/') ? machine + '/' + id : id || null;
  const closeMembers: Member[] = [];
  function visit(tab: string, node: LayoutNode) {
    if (node.type !== 'block') node.children.forEach(child => visit(tab, child));
    else if (!paneId || paneId === node.id) closeMembers.push([tab, node.id, address(node.content.terminal)]);
  }
  for (const tab of space.tabs) if (!tabId || tabId === tab.id) visit(tab.id, tab.root);
  if ((tabId || paneId) && !closeMembers.length) throw new AutomationError('target_gone', 'Close target disappeared');
  const omitted = paneId ? [] : (space.omitted ?? []).filter(([tab]) => !tabId || tabId === tab)
    .map(([tab, pane, id]) => [tab, pane, address(id)]);
  return { machine, spaceId: space.id, tabId, paneId, closeMembers: closeMembers.sort(), omitted };
}
