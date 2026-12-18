# Storage and restoration

**Accepted (D-014):** layout persistence and harness session restoration are bundled policy. **Implemented:** shared and local state have separate stores (D-026, D-036); the kernel provides local JSON storage in v1 (OQ-006/OQ-T05). The full harness restore policy remains **Proposed** (OQ-012).

## State ownership

| Data | Source of truth |
|---|---|
| Terminals, runtime machine state and reported terminal status | herdr-core. Plug mirrors runtime state; it MUST NOT keep a private authoritative copy (D-002). See [Machines](herdr-core.md#machines) for saved machine ownership and read-only discovery. |
| Shared Spaces, Tabs and structural Pane tree | herdr-core's `herdr-app` document, resolved against the live terminal list. Structural creation/close updates the shared source (D-026). |
| Active Space/Tab/Pane, focus, zoom, splitter weights, local pane moves/swaps | Plug's `view.json`. Resizing, moving or swapping locally does not modify the shared tree or herdr-app's home (D-026/D-036). |
| Active Layout and Theme, settings, keybindings, plugin data | Plug's app home; not shared with herdr-app. See the [app-home file map](../app/README.md#app-home-layout). |
| Main window bounds and maximized state | Plug's app home `window-state.json`; isolated test launches share `app/.runs/window-state.json` so the window reopens where it was last dragged (D-045). |
| Selection and viewport | Transient terminal-surface state, not shared or saved across app restart. See [selection](terminal-selection.md) and [viewport](terminal-viewport.md). |

## Kernel storage

[Key Bindings](experience.md#key-bindings) saves differences from built-in and bundled defaults in the app home. An empty action in a user section removes an inherited chord. Reset clears Global and Terminal overrides while preserving other sections.

The kernel writes local settings, keys, view and per-plugin JSON data atomically. Plugin data is scoped by plugin ID in the API and survives disable/reload; this is not a security boundary. Plugins own their data format and migrations. The kernel stores data without interpreting plugin layout or session policy.

**Proposed beyond current storage:** a durable per-mod key/value API plus a file area (including for a plugin-owned database), explicit cross-mod sharing if needed (OQ-030), and a user-facing data reset. Keep data when disabling a mod; removal retention or a keep/delete choice is open. The proposal is for zips to carry code/assets/static defaults, not personal state; zip export of plugin state is not implemented. Data is intended to survive app updates; bundled update and derivation rules are tracked in OQ-007/OQ-011. Corrupted-state recovery is tracked in OQ-013/OQ-032.

**Proposed owners for additional state:** the harness/session layer owns session identity and resume bookkeeping (OQ-005/OQ-012); notifications own per-client seen/done state (OQ-021). The kernel owns persisted main-window geometry (D-045); detached-window state remains proposed (OQ-022/OQ-025).

## Session restoration

**Accepted (D-120).** The Session Restoration information popup keeps the title and close control visible while its description and all terminal entries scroll together. Long names and paths wrap. Render the complete list without paging. Pair a themed dot with Enabled, Off, Finished or Unknown for terminal recovery. The indicator cannot confirm conversation recovery.

Follow the [ongoing compatibility rule](herdr-core.md#harness-support-day-one-d-010) for every recovery path. Confirm a single recovery owner and no duplicate startup guidance when testing a new core or harness release.

The [Windows direct-launch fixture](research/windows-session-recovery.md) covers native core recovery and the terminal lifecycle. Run it with `node app/scripts/session-recovery.mjs` from the repository root. Continue with shared-tree placement across two Plug Spaces, then the shell-child and abrupt-loss cases.

1. **Plug closes while herdr-core keeps running.** Terminals continue running. On reopen, Plug reads the shared tree and reattaches to existing terminals; nothing is relaunched.
2. **A process is lost after a machine or core restart.** herdr-core can recover a `keep` terminal in place using an OSC 7577 resume command or a fresh shell; this does not imply that every core restart kills processes. Plug requests `keep` on terminal creation. Harness integrations are responsible for providing resume information; `keep` alone is not full harness parity. See [herdr-core recovery capabilities](herdr-core.md#what-herdr-core-actually-provides-verified-hc-0123).
3. **A terminal exits normally or is explicitly killed/closed in either client.** herdr-core treats ordinary exits and kills as final; Plug MUST NOT resurrect a closed terminal or treat it as a lost session to resume.

**Proposed (OQ-012):** restore independently of the active Layout. Reattach to remote cores that stayed alive; for lost local or remote processes, auto-resume harnesses with resume information in their former panes and use fresh shells for the rest instead of guessing commands. Restore without prompting, with behavior for partial restore, missing resume information and failed remote connections still to settle. Confirm how the herdr TUI's resume behavior maps to `keep`/OSC 7577 and what `keep` policy the bundled restore feature needs.
