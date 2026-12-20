import { clampSize } from './text-size.js';

// Presets shared by the panel and Plug Settings.
function choice(key, label, fallback, values, unit = '') {
  return {
    key, label, type: 'select', group: 'Files', default: String(fallback),
    options: values.map(n => ({ value: String(n), label: n.toLocaleString() + unit + (n === fallback ? ' (default)' : '') })),
  };
}

export const panelFields = [
  choice('refreshSeconds', 'Remote idle refresh', 15, [5, 8, 10, 15, 30], ' s'),
  choice('listLimit', 'File list limit', 2000, [500, 2000, 5000]),
  choice('folderLimit', 'Folder list limit', 5000, [1000, 5000, 10000]),
  choice('fileListMax', 'Maximum file list width', 320, [240, 320, 400, 480, 640], ' px'),
  { key: 'defaultFull', group: 'Git', label: 'Show full files in diffs', type: 'boolean', default: false,
    description: 'Turn off to show only the sections around changes.' },
];

function bounded(value, min, max, fallback) {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;
}

// A vault folder: trimmed, forward slashes, no trailing separator, bounded.
// An invalid value is ignored rather than rewritten, so a typo never deletes
// the saved folder.
function normalizeVault(value) {
  if (typeof value !== "string") return "";
  const raw = value.trim().replace(/\\/g, "/");
  const text = /^(?:[a-z]:)?\/$/i.test(raw) ? raw : raw.replace(/\/+$/, "");
  if (!text || text.length > 4096 || /[\0\r\n]/.test(text)) return "";
  return text;
}

// Vault folders per machine: "" for this computer, else the machine name. A
// remote pane's cards live on that machine, like its repository.
function normalizeVaults(value) {
  const result = Object.create(null);
  if (!value || typeof value !== "object" || Array.isArray(value)) return result;
  for (const [machine, folder] of Object.entries(value)) {
    if (typeof machine !== "string" || machine.length > 512 || /[\x00-\x1f\x7f]/.test(machine)) continue;
    const path = normalizeVault(folder);
    if (path) result[machine] = path;
  }
  return result;
}

const bounds = { refreshSeconds: [1, 300], listLimit: [100, 20000], folderLimit: [100, 20000], fileListMax: [200, 1200] };

function valueOf(field, raw) {
  if (field.type === 'boolean') return raw === true;
  const n = typeof raw === 'string' && raw.trim() ? Number(raw) : raw;
  return bounded(n, ...bounds[field.key], Number(field.default));
}

export async function migrateSettings(ctx, gitFields, readLegacy) {
  const settings = ctx.api.getState().settings;
  const git = settings.pluginSettings?.['git-worktrees'];
  const disabled = settings.disabledMods?.some(id => id === 'git-worktrees' || id === 'plugin:git-worktrees');
  for (const { key } of gitFields) {
    if (ctx.getSetting(key, null) !== null) continue;
    if (disabled || typeof git?.[key] === 'boolean') await ctx.setSetting(key, !disabled && git[key]);
  }
  const editor = readLegacy('editorView');
  for (const key of ['codeSize', 'previewSize']) {
    if (ctx.getSetting(key, null) === null && Number.isFinite(editor?.[key])) {
      await ctx.setSetting(key, String(clampSize(editor[key], 14)));
    }
  }
  if (ctx.getSetting('markdownMode', null) === null && ['Source', 'Preview', 'Split'].includes(editor?.mode)) {
    await ctx.setSetting('markdownMode', editor.mode);
  }
  const tree = readLegacy('source-tree');
  if (ctx.getSetting('sourceTree', null) === null && typeof tree === 'boolean') await ctx.setSetting('sourceTree', tree);
  const legacy = readLegacy('settings');
  if (!legacy || typeof legacy !== 'object') return;
  for (const field of panelFields) {
    if (ctx.getSetting(field.key, null) !== null || !Object.hasOwn(legacy, field.key)) continue;
    const value = valueOf(field, legacy[field.key]);
    await ctx.setSetting(field.key, field.type === 'select' ? String(value) : value);
  }
  if (ctx.getSetting('vaults', null) === null) {
    const vaults = normalizeVaults(legacy.vaults);
    if (!vaults[''] && normalizeVault(legacy.vault)) vaults[''] = normalizeVault(legacy.vault);
    if (Object.keys(vaults).length) await ctx.setSetting('vaults', vaults);
  }
}

export default function create({ ctx }) {
  function panelSettings() {
    const settings = { vaults: normalizeVaults(ctx.getSetting('vaults')) };
    for (const field of panelFields) settings[field.key] = valueOf(field, ctx.getSetting(field.key));
    return settings;
  }

  function vaultFor(machine) {
    return normalizeVault(ctx.getSetting('vaults')?.[machine ?? '']);
  }

  async function setVaultFolder(machine, folder) {
    const key = machine ?? '';
    const vaults = normalizeVaults(ctx.getSetting('vaults'));
    const path = normalizeVault(folder);
    if (folder && !path) return false;
    if (path) vaults[key] = path;
    else delete vaults[key];
    await ctx.setSetting('vaults', vaults);
    return true;
  }

  return { panelFields, normalizeVault, panelSettings, vaultFor, setVaultFolder };
}
