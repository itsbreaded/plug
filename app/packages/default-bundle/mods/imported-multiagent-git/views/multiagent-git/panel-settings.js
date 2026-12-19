export default function create(plugBindings) {
const setShared = plugBindings.actions.setShared;
const shared = plugBindings.actions.shared;


const KEY = "multiagent-git.settings";

const SETTING_DEFAULTS = { refreshSeconds: 8, listLimit: 2000, folderLimit: 5000, fileListMax: 320, defaultFull: false, vaults: {} };

function bounded(value, min, max, fallback) {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;
}

// A vault folder: trimmed, forward slashes, no trailing separator, bounded.
// An invalid value is ignored rather than rewritten, so a typo never deletes
// the saved folder.
function normalizeVault(value) {
  if (typeof value !== "string") return "";
  const text = value.trim().replace(/\\/g, "/").replace(/\/+$/, "");
  if (!text || text.length > 4096 || /[\0\r\n]/.test(text)) return "";
  return text;
}

// Vault folders per machine: "" for this computer, else the machine name. A
// remote pane's cards live on that machine, like its repository.
function normalizeVaults(value) {
  const result = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return result;
  for (const [machine, folder] of Object.entries(value)) {
    if (typeof machine !== "string" || machine.length > 512 || /[\x00-\x1f\x7f]/.test(machine)) continue;
    const path = normalizeVault(folder);
    if (path) result[machine] = path;
  }
  return result;
}

function panelSettings() {
  const value = shared(KEY);
  const stored = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const vaults = normalizeVaults(stored.vaults);
  // The first cut stored one local folder under `vault`.
  if (!vaults[""]) {
    const legacy = normalizeVault(stored.vault);
    if (legacy) vaults[""] = legacy;
  }
  return {
    refreshSeconds: bounded(stored.refreshSeconds, 1, 300, SETTING_DEFAULTS.refreshSeconds),
    listLimit: bounded(stored.listLimit, 100, 20000, SETTING_DEFAULTS.listLimit),
    folderLimit: bounded(stored.folderLimit, 100, 20000, SETTING_DEFAULTS.folderLimit),
    fileListMax: bounded(stored.fileListMax, 200, 1200, SETTING_DEFAULTS.fileListMax),
    defaultFull: stored.defaultFull === true,
    vaults,
  };
}

function vaultFor(on) {
  return panelSettings().vaults[on ?? ""] ?? "";
}

// `""` forgets that machine's folder.
function setVaultFolder(on, folder) {
  const key = on ?? "";
  const vaults = { ...panelSettings().vaults };
  if (!folder) {
    delete vaults[key];
    setPanelSetting("vaults", vaults);
    return true;
  }
  const path = normalizeVault(folder);
  if (!path) return false;
  vaults[key] = path;
  setPanelSetting("vaults", vaults);
  return true;
}

function setPanelSetting(name, value) {
  setShared(KEY, { ...panelSettings(), [name]: value });
}

return { SETTING_DEFAULTS: SETTING_DEFAULTS, normalizeVault: normalizeVault, normalizeVaults: normalizeVaults, panelSettings: panelSettings, vaultFor: vaultFor, setVaultFolder: setVaultFolder, setPanelSetting: setPanelSetting };
}
