import type { WorldSnapshot } from '@plug/sdk';
import { providerMethods } from '../../packages/default-bundle/provider-methods';
export { providerMethods };
import { AutomationError } from './automation-error';

export const protocol = 1;
export const maxFrame = 1024 * 1024;
export const discoveryFile = 'automation-v1.json';

export type Schema =
  | { type: 'string'; minLength?: number; enum?: readonly string[]; pattern?: string }
  | { type: 'boolean' | 'null' }
  | { type: 'number' | 'integer'; minimum?: number; maximum?: number }
  | { type: 'array'; items: Schema; minItems?: number; maxItems?: number }
  | { type: 'object'; properties?: Record<string, Schema>; required?: string[]; additionalProperties?: Schema | boolean }
  | { anyOf: Schema[] }
  | Record<never, never>;

const str = { type: 'string', minLength: 1 } as const;
const text = { type: 'string' } as const;
export const literalTerminalText = { type: 'string', pattern: '^[^\\u0000-\\u001f\\u007f-\\u009f\\u2028\\u2029]*(?![\\s\\S])' } as const;
const bool = { type: 'boolean' } as const;
const integer = (minimum: number, maximum: number) => ({ type: 'integer', minimum, maximum }) as const;
const oneOf = (...values: string[]) => ({ type: 'string', enum: values }) as const;
const object = (properties: Record<string, Schema> = {}, required: string[] = []) =>
  ({ type: 'object', properties, required, additionalProperties: false }) as const;
const machine = { anyOf: [str, { type: 'null' }] } as const;
const selectors = { machine, spaceId: str, tabId: str, paneId: str, current: bool, focused: bool };
const metadata = {
  machine, source: str, seq: integer(0, Number.MAX_SAFE_INTEGER), ttlMs: integer(1, 86400000),
  tokens: { type: 'object', additionalProperties: { anyOf: [text, { type: 'null' }] } },
} as const;
const viewFields = { owner: str, contribution: str, itemId: str };
const pluginView = object(viewFields, ['owner', 'contribution']);
const openPluginView = object({ ...viewFields, placement: oneOf('overlay', 'tab', 'right', 'zoomed') }, ['owner', 'contribution']);
const pluginPane = { anyOf: [object({ paneId: str }, ['paneId']), pluginView] };
const agentSelectors = { ...selectors, agent: str };
const launch = {
  cwd: str, argv: { type: 'array', items: text, minItems: 1, maxItems: 4096 },
  env: { type: 'object', additionalProperties: text }, focus: bool,
} as const;
const direction = oneOf('left', 'right', 'up', 'down');
const ratio = { type: 'number', minimum: 0.1, maximum: 0.9 } as const;
const source = oneOf('core', 'visible');
const lines = integer(0, 10000);
const copyPoint = object({ row: integer(0, 0xffffffff), col: integer(0, 65535) }, ['row', 'col']);
const copyMotions = ['line_end', 'first_non_blank', 'next_word_start', 'previous_word_start', 'next_word_end',
  'next_big_word_start', 'previous_big_word_start', 'next_big_word_end', 'previous_paragraph', 'next_paragraph'] as const;
export type CopyPoint = { row: number; col: number };
export type CopyRange = { start: CopyPoint; end: CopyPoint };
export type CopyRequest = { cursor: CopyPoint; contentRevision?: string } & (
  { motion: typeof copyMotions[number] } |
  { query: string; direction: 'forward' | 'backward'; previous?: CopyRange; contentRevision: string }
);
const linkCell = object({ ...selectors, viewportRow: integer(0, 65535), col: integer(0, 65535),
  contentRevision: str, offsetFromBottom: integer(0, Number.MAX_SAFE_INTEGER) }, ['viewportRow', 'col']);
const resultObject = { type: 'object' } as const;
const resultList = { type: 'array', items: resultObject } as const;
function method(description: string, effect: 'read' | 'shared' | 'local' | 'input', target: 'space' | 'tab' | 'pane' | null,
  params: Schema, owner: 'kernel' | 'renderer' | 'provider' = 'kernel', result: Schema = resultObject) {
  return { description, effect, target, params, owner, result };
}

export const methods = {
  'ping': method('Check the running Plug instance', 'read', null, object()),
  'api.schema': method('Discover methods and live availability', 'read', null, object()),
  'context': method('Identify the calling Pane and separately report the selected Pane', 'read', null, object()),
  'capabilities': method('Summarize available automation and providers', 'read', null, object()),
  'doctor': method('Check local automation and harness discovery', 'read', null, object()),
  'mod.repair': method('Refresh managed authoring files and preserve custom instructions and edits', 'local', null, object()),
  'mod.guide': method('Locate mod authoring resources for this Plug home', 'read', null, object()),
  'session.snapshot': method('Read shared structure and local selection', 'read', null, object()),
  'space.list': method('List Spaces in document order', 'read', 'space', object({ machine: selectors.machine }), 'kernel', resultList),
  'space.get': method('Read a Space', 'read', 'space', object(selectors)),
  'space.create': method('Create a Space with a new terminal', 'shared', null, object({ machine: selectors.machine, name: text, ...launch })),
  'space.report_metadata': method('Patch temporary Space tokens in this Plug instance', 'local', 'space', object({
    ...metadata, spaceId: str,
  }, ['spaceId', 'source', 'tokens'])),
  'space.rename': method('Rename a Space', 'shared', 'space', object({ ...selectors, name: text }, ['name'])),
  'space.close': method('Close a Space and its terminals', 'shared', 'space', object(selectors)),
  'space.move': method('Move a Space within its machine', 'shared', 'space', object({ ...selectors, targetId: str, position: oneOf('before', 'after') }, ['targetId', 'position'])),
  'space.move_block': method('Move Spaces in the given order before another Space or to the end', 'shared', null,
    object({ machine, spaceIds: { type: 'array', items: str, minItems: 1 }, beforeSpaceId: str }, ['machine', 'spaceIds'])),
  'space.focus': method('Select a Space', 'local', 'space', object(selectors), 'renderer'),
  'tab.list': method('List Tabs', 'read', 'tab', object({ machine: selectors.machine, spaceId: str }), 'kernel', resultList),
  'tab.get': method('Read a Tab', 'read', 'tab', object(selectors)),
  'tab.create': method('Create a Tab with a new terminal', 'shared', 'space', object({ ...selectors, name: text, ...launch })),
  'tab.move': method('Move a Tab before or after a peer in the same Space', 'shared', 'tab', object({ ...selectors, targetId: str, position: oneOf('before', 'after') }, ['targetId', 'position'])),
  'tab.rename': method('Rename a Tab', 'shared', 'tab', object({ ...selectors, name: text }, ['name'])),
  'tab.close': method('Close a Tab and its terminals', 'shared', 'tab', object(selectors)),
  'tab.focus': method('Select a Tab', 'local', 'tab', object(selectors), 'renderer'),
  'pane.list': method('List Panes', 'read', 'pane', object({ machine: selectors.machine, spaceId: str, tabId: str }), 'kernel', resultList),
  'pane.get': method('Read a Pane', 'read', 'pane', object(selectors)),
  'pane.current': method('Resolve the calling or selected Pane', 'read', 'pane', object(selectors)),
  'pane.transfer': method('Move a live Pane to another Tab or a new Tab or Space on the same machine', 'shared', 'pane',
    object({ ...selectors, destination: oneOf('tab', 'new_tab', 'new_space'), targetSpaceId: str, targetTabId: str,
      targetPaneId: str, direction: oneOf('right', 'down'), ratio, spaceName: text, tabName: text, focus: bool }, ['destination'])),
  'pane.split': method('Split a Pane and launch a terminal', 'shared', 'pane', object({ ...selectors, ...launch, direction: oneOf('right', 'down'), ratio }, ['direction'])),
  'pane.close': method('Close a Pane and its terminal', 'shared', 'pane', object(selectors)),
  'pane.focus': method('Select a Pane', 'local', 'pane', object(selectors), 'renderer'),
  'pane.process_info': method('Read core launch facts and the foreground leader when available', 'read', 'pane', object(selectors)),
  'pane.read': method('Read terminal output', 'read', 'pane', object({ ...selectors, source, lines })),
  'pane.send_keys': method('Deliver ordered terminal key names', 'input', 'pane', object({ ...selectors, keys: { type: 'array', items: str, minItems: 1, maxItems: 256 } }, ['keys'])),
  'pane.send_text': method('Type single-line literal text without control characters', 'input', 'pane', object({ ...selectors, text: literalTerminalText }, ['text'])),
  'pane.send_input': method('Send terminal bytes as base64', 'input', 'pane', object({ ...selectors, bytes: text }, ['bytes'])),
  'pane.run': method('Submit a line in an existing terminal', 'input', 'pane', object({ ...selectors, text }, ['text'])),
  'pane.wait_for_output': method('Wait for matching terminal text', 'read', 'pane', object({ ...selectors, source, lines, match: str }, ['match'])),
  'pane.layout': method('Read the effective Tab layout', 'read', 'pane', object(selectors), 'renderer'),
  'pane.neighbor': method('Find the visible neighboring Pane', 'read', 'pane', object({ ...selectors, direction }, ['direction']), 'renderer'),
  'pane.edges': method('Read Pane edge neighbors', 'read', 'pane', object(selectors), 'renderer'),
  'pane.focus_direction': method('Focus a visible neighboring Pane', 'local', 'pane', object({ ...selectors, direction }, ['direction']), 'renderer'),
  'pane.resize': method('Change the first child share of a split by a signed fraction', 'local', 'tab', object({
    ...selectors, containerId: str, delta: { type: 'number', minimum: -1, maximum: 1 },
  }, ['containerId', 'delta']), 'renderer'),
  'pane.input.set': method('Route right clicks to the Layout or a mouse-reporting pane', 'local', 'pane',
    object({ ...selectors, rightClick: oneOf('plug', 'herdr', 'pane', 'default') }, ['rightClick']), 'renderer'),
  'pane.zoom': method('Set Pane zoom', 'local', 'pane', object({ ...selectors, zoom: bool }, ['zoom']), 'renderer'),
  'pane.report_metadata': method('Set local terminal presentation without renaming a Pane', 'local', 'pane', object({
    ...metadata, spaceId: str, tabId: str, paneId: str, title: text, displayAgent: text, agent: str,
    appliesToSource: str, stateLabels: { type: 'object', additionalProperties: text },
    clearTitle: bool, clearDisplayAgent: bool, clearStateLabels: bool,
  }, ['paneId', 'source'])),
  'pane.rename': method('Set a shared Pane name or clear it with an empty name', 'shared', 'pane', object({ ...selectors, name: text }, ['name'])),
  'pane.swap': method('Swap two Panes in the local Tab arrangement', 'local', 'pane', object({ ...selectors, targetId: str }, ['targetId']), 'renderer'),
  'pane.move': method('Move a Pane within the local Tab arrangement', 'local', 'pane', object({ ...selectors, targetId: str, direction }, ['targetId', 'direction']), 'renderer'),
  'layout.export': method('Export a local Tab arrangement', 'read', 'tab', object(selectors), 'renderer'),
  'layout.apply': method('Validate and apply a local Tab arrangement', 'local', 'tab', object({
    ...selectors, arrangement: { type: 'object' },
  }, ['arrangement']), 'renderer'),
  'layout.set_split_ratio': method('Set the first child share of a local binary split', 'local', 'tab', object({ ...selectors, containerId: str, ratio }, ['containerId', 'ratio']), 'renderer'),
  'pane.link.resolve': method('Locate plain web link cells in a visible terminal', 'read', 'pane', linkCell, 'renderer'),
  'pane.link.activate': method('Offer a visible web link to a plugin without opening a browser', 'local', 'pane', linkCell, 'renderer'),
  'pane.copy_motion': method('Resolve a copy cursor motion in retained terminal rows', 'read', 'pane',
    object({ ...selectors, cursor: copyPoint, motion: oneOf(...copyMotions), contentRevision: str }, ['cursor', 'motion']), 'renderer'),
  'pane.copy_search': method('Find literal text in retained terminal rows', 'read', 'pane',
    object({ ...selectors, cursor: copyPoint, query: text, direction: oneOf('forward', 'backward'), contentRevision: str,
      previous: object({ start: copyPoint, end: copyPoint }, ['start', 'end']) },
    ['cursor', 'query', 'direction', 'contentRevision']), 'renderer'),
  'pane.edit_scrollback': method('Open focused terminal history in the local editor', 'local', 'pane', object(selectors)),
  'pane.selection.read': method('Read terminal selection without copying', 'read', 'pane', object(selectors), 'renderer'),
  'pane.scroll': method('Scroll a visible terminal by signed rows', 'local', 'pane',
    object({ ...selectors, delta: integer(-10000, 10000) }, ['delta']), 'renderer'),
  'command.list': method('Discover advertised commands and their owners', 'read', null, object({ owner: str }), 'renderer', resultList),
  'command.invoke': method('Invoke an advertised command by owner', 'local', null, object({ owner: str, command: str, args: {}, target: object(selectors) }, ['owner', 'command']), 'renderer', {}),
  'plugin.action.list': method('List advertised plugin actions', 'read', null, object({ owner: str }), 'renderer', resultList),
  'plugin.action.invoke': method('Invoke an advertised plugin action', 'local', null, object({ owner: str, command: str, args: {}, target: object(selectors) }, ['owner', 'command']), 'renderer', {}),
  'plugin.link': method('Register an external user plugin directory', 'local', null, object({ path: str, disabled: bool }, ['path'])),
  'plugin.unlink': method('Remove an external plugin registration, leaving source files intact', 'local', null, object({ owner: str }, ['owner'])),
  'plugin.list': method('List installed plugins', 'read', null, object(), 'renderer', resultList),
  'plugin.enable': method('Enable an installed plugin', 'local', null, object({ owner: str }, ['owner']), 'renderer'),
  'plugin.disable': method('Disable an installed plugin', 'local', null, object({ owner: str }, ['owner']), 'renderer'),
  'plugin.log.list': method('List recent plugin command outcomes and lifecycle events', 'read', null, object({ owner: str, lines }), 'renderer', resultList),
  'ui.inspect': method('Inspect the selected Layout, Theme and overlay', 'read', null, object(), 'renderer'),
  'ui.theme.set': method('Set a Theme by ID', 'local', null, object({ name: str }, ['name']), 'renderer'),
  'ui.layout.set': method('Set a Layout by ID', 'local', null, object({ name: str }, ['name']), 'renderer'),
  'ui.settings.set': method('Change validated display and notification settings', 'local', null, object({
    patch: object({ terminalFontSize: integer(8, 32), sidebarWidth: integer(160, 520), sidebarCollapsed: bool,
      sounds: object({ enabled: bool }), zoom: { type: 'number', minimum: 0.7, maximum: 1.6 } }),
  }, ['patch']), 'renderer'),
  'window.list': method('List owned plugin windows', 'read', null, object(), 'kernel', resultList),
  'window.focus': method('Focus an owned plugin window', 'local', null, object({ windowId: integer(1, 2147483647) }, ['windowId'])),
  'window.close': method('Close an owned plugin window', 'local', null, object({ windowId: integer(1, 2147483647) }, ['windowId'])),
  'client.window_title.set': method('Set the Plug window title', 'local', null, object({ title: str }, ['title'])),
  'client.window_title.clear': method('Restore the Plug window title', 'local', null, object()),
  'notification.show': method('Show an in-app alert, optionally requesting a background notification sound', 'local', null,
    object({ title: str, body: text, position: oneOf('top-left', 'top-right', 'bottom-left', 'bottom-right'),
      sound: oneOf('none', 'done', 'request') }, ['title']), 'renderer',
    object({ shown: bool, reason: oneOf('shown', 'busy', 'rate_limited', 'disabled') }, ['shown', 'reason'])),
  'server.reload_config': method('Reload settings, key bindings and the mod catalog', 'local', null, object(), 'renderer'),
  'popup.close': method('Close the active overlay', 'local', null, object(), 'renderer'),
  ...providerMethods,
  'agent.view.set': method('Filter and sort the local Agents panel until cleared', 'local', null, object({
    source: str, label: { anyOf: [str, { type: 'null' }] }, filter: { anyOf: [resultObject, { type: 'null' }] },
    sort: { type: 'array', items: object({ field: { anyOf: [str, object({ token: str }, ['token'])] },
      order: oneOf('asc', 'desc') }, ['field']), maxItems: 8 },
  }, ['source']), 'renderer'),
  'agent.view.clear': method('Clear the local Agents view if its source matches', 'local', null, object({ source: str }), 'renderer'),
  'agent.list': method('List reported agents and read-only screen detections', 'read', null, object({ machine }), 'provider', resultList),
  'agent.wait': method('Wait for a reported agent state, defaulting to idle, done, blocked or error', 'read', 'pane',
    object({ ...agentSelectors, until: { type: 'array', items: oneOf('working', 'idle', 'done', 'blocked', 'error'), maxItems: 5 } }), 'provider'),
  'agent.get': method('Read a program report or a screen detection', 'read', 'pane', object(agentSelectors), 'provider'),
  'agent.explain': method('Explain the source of an agent report', 'read', 'pane', object(agentSelectors), 'provider'),
  'agent.rename': method('Name a reported agent in this profile or clear its name', 'local', 'pane',
    object({ ...agentSelectors, name: text }, ['name']), 'provider'),
  'agent.focus': method('Focus a reported or screen-detected agent\'s Pane', 'local', 'pane', object(agentSelectors), 'provider'),
  'agent.read': method('Read output of a reported or screen-detected agent', 'read', 'pane', object({ ...agentSelectors, source, lines }), 'provider'),
  'agent.prompt': method('Submit a guarded prompt to a specific agent session', 'input', 'pane', object({
    ...selectors, sessionId: str, text: str,
  }, ['sessionId', 'text']), 'provider', {
    type: 'object', properties: {
      outcome: oneOf('delivered', 'started', 'not_started', 'outcome_unknown'),
      sessionId: str, terminal: str,
    }, required: ['outcome', 'sessionId', 'terminal'],
  }),
  'agent.send_keys': method('Send ordered keys to a reported agent', 'input', 'pane', object({
    ...selectors, keys: { type: 'array', items: str, minItems: 1, maxItems: 256 },
  }, ['keys']), 'provider'),
  'integration.list': method('List agent integrations, live reports and tested recovery outcomes', 'read', null, object({ machine }), 'provider', resultList),
  'plugin.pane.open': method('Open a plugin overlay, tab or dock and return its local pane ID', 'local', null, openPluginView, 'renderer'),
  'plugin.pane.focus': method('Focus an open plugin pane by ID or owner and contribution', 'local', null, pluginPane, 'renderer'),
  'plugin.pane.close': method('Close an open plugin pane by ID or owner and contribution', 'local', null, pluginPane, 'renderer'),
  'events.subscribe': method('Observe a snapshot and subsequent events', 'read', null, object({ family: str, machine: selectors.machine, spaceId: str, tabId: str, paneId: str })),
  'events.wait': method('Wait for a matching future event or structure presence', 'read', null, object({
    family: str, machine: selectors.machine, spaceId: str, tabId: str, paneId: str, present: bool,
  })),
} as const;

export type Method = keyof typeof methods;
export type Params = Record<string, unknown>;
export type Caller = { paneId?: string; terminal?: string };
export type Target = { machine: string | null; spaceId: string; tabId?: string; paneId?: string; terminal?: string | null };
type ProcessIdentity = { coreId: string; peerId?: string; terminalCreatedMs: number };
export type AgentIdentity = ProcessIdentity & (
  | { harness: string; pid?: number; foregroundPid?: never }
  | { harness?: never; pid: number; foregroundPid: number | null }
);
export type RendererCall = { method: string; params: Params; target?: Target; agent?: AgentIdentity };

export function agentIdentity(world: WorldSnapshot, target: Target, allowScreen = false): AgentIdentity | undefined {
  const t = world.terminals.find(item => item.address === target.terminal);
  if (!world.connected || !world.coreId || t?.state !== 'live' || t.machine !== target.machine ||
      typeof t.created_ms !== 'number' || !Number.isSafeInteger(t.created_ms)) return;
  const peer = target.machine && world.machines.find(m => m.name === target.machine && m.connected)?.raw;
  const peerId = record(peer) && typeof peer.id === 'string' ? peer.id : undefined;
  if (target.machine && !peerId) return;
  const pid = record(t.raw) && typeof t.raw.pid === 'number' ? t.raw.pid : undefined;
  const base = { coreId: world.coreId, peerId, terminalCreatedMs: t.created_ms };
  if (typeof t.status?.app === 'string' && t.status.app) return { ...base, harness: t.status.app, pid };
  if (!allowScreen || t.status || !pid || !Number.isSafeInteger(pid) || pid < 1 || !record(t.raw)) return;
  const leader = t.raw.foreground;
  if (leader == null) return { ...base, pid, foregroundPid: null };
  if (record(leader) && typeof leader.pid === 'number' && Number.isSafeInteger(leader.pid) && leader.pid > 0)
    return { ...base, pid, foregroundPid: leader.pid };
}

export function checkAgent(world: WorldSnapshot, target: Target, expected: AgentIdentity) {
  const now = agentIdentity(world, target, expected.foregroundPid !== undefined);
  if (!now || now.coreId !== expected.coreId || now.peerId !== expected.peerId ||
      now.terminalCreatedMs !== expected.terminalCreatedMs || now.pid !== expected.pid ||
      now.foregroundPid !== expected.foregroundPid || now.harness !== expected.harness)
    throw new AutomationError('target_gone', 'Agent or terminal changed');
}
export type Reply = { v: number; id: string; result?: unknown; error?: { code: string; message: string; retryable: boolean; details?: Params }; event?: string; seq?: number; data?: unknown };

export function record(value: unknown): value is Params {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function validate(schema: Schema, value: unknown, at = 'params'): void {
  const fail = () => { throw new AutomationError('invalid_params', `Invalid ${at}`); };
  if ('anyOf' in schema) {
    if (!schema.anyOf.some((branch) => { try { validate(branch, value, at); return true; } catch { return false; } })) fail();
    return;
  }
  if (!('type' in schema)) return;
  switch (schema.type) {
    case 'string':
      if (typeof value !== 'string' || value.length < (schema.minLength ?? 0) || (schema.enum && !schema.enum.includes(value)) ||
        (schema.pattern !== undefined && !new RegExp(schema.pattern, 'u').test(value))) fail();
      break;
    case 'null': if (value !== null) fail(); break;
    case 'boolean': if (typeof value !== 'boolean') fail(); break;
    case 'integer':
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value) || (schema.type === 'integer' && !Number.isInteger(value)) ||
        value < (schema.minimum ?? -Infinity) || value > (schema.maximum ?? Infinity)) fail();
      break;
    case 'array':
      if (!Array.isArray(value) || value.length < (schema.minItems ?? 0) || value.length > (schema.maxItems ?? Infinity)) return fail();
      value.forEach((entry, index) => validate(schema.items, entry, `${at}[${index}]`));
      break;
    case 'object':
      if (!record(value)) return fail();
      for (const key of schema.required ?? []) if (!Object.hasOwn(value, key)) throw new AutomationError('invalid_params', `Missing ${at}.${key}`);
      for (const key of Object.keys(value)) {
        const field = schema.properties && Object.hasOwn(schema.properties, key) ? schema.properties[key] : schema.additionalProperties;
        if (field === false) throw new AutomationError('invalid_params', `Unknown ${at}.${key}`);
        if (field && typeof field === 'object') validate(field, value[key], `${at}.${key}`);
      }
      break;
  }
}

export function wireError(error: unknown) {
  if (error instanceof AutomationError) return { code: error.code, message: error.message, details: error.details, retryable: error.retryable };
  return { code: 'internal_error', message: 'The operation failed', retryable: false };
}
