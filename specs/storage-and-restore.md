# Storage and restoration

> **Closed reference.** See the [single product spec](README.md#delivery-register) for current requirements, evidence and remaining work. Keep this snapshot for historical links.

**Accepted (D-014):** layout persistence and harness session restoration are bundled policy. **Implemented:** shared and local state have separate stores (D-026, D-036); the kernel provides local JSON storage in v1 (OQ-006/OQ-T05). [Session restoration](#session-restoration) is accepted under D-061. See the [delivery register](roadmap.md#delivery-register) for progress.

## State ownership

| Data | Source of truth |
|---|---|
| Terminals, runtime machine state and reported terminal status | herdr-core. Plug mirrors runtime state; it MUST NOT keep a private authoritative copy (D-002). See [Machines](herdr-core.md#machines) for saved machine ownership and read-only discovery. |
| Shared Spaces, Tabs and structural Pane tree | herdr-core's `herdr-app` document, resolved against the live terminal list. Structural creation/close updates the shared source (D-026). |
| [Folder picker history](experience.md#choosing-values) | Local `directory-pickers.json` alongside `view.json`, keyed by plugin ID and picker purpose. A failed history write still returns the selected directory. |
| Active Space/Tab/Pane, focus, zoom, splitter weights, local pane moves/swaps | Plug's `view.json`. Local swaps from mods, keyboard, drag and automation use the same view operation. Direct shared swap IPC is unsupported. Resizing, moving or swapping locally does not modify the shared tree or herdr-app's home (D-026/D-036). |
| Active Layout and Theme, settings, keybindings, plugin data | Plug's app home; not shared with herdr-app. See the [app-home file map](../app/README.md#app-home-layout). |
| Main window bounds and maximized state | Plug's app home `window-state.json`; isolated test launches share `app/.runs/window-state.json` so the window reopens where it was last dragged (D-045). |
| Selection and viewport | Transient terminal-surface state, not shared or saved across app restart. See [selection](terminal-selection.md) and [viewport](terminal-viewport.md). |

## Workspace restore

**Accepted (D-141).** Reopen the last active Space, its selected Tab and focused Pane. Remember each Space's Tab and each Tab's focus, zoom, local arrangement and proportions. Save navigation immediately and flush pending splitter changes on normal exit. Reconcile the saved view with the first available core snapshot and subsequent updates. Keep selections for a machine while it is unavailable.

If the saved target has disappeared, prefer the previously focused surviving pane in the same Tab, then a neighbor or the first pane. For a missing Tab prefer the previously selected surviving Tab in that Space, then the first. For a missing Space prefer the previous Space, then one with tabs on the same machine, then another available Space. Drop invalid pane zoom. See [missing bindings](herdr-core.md#sharing-with-herdr-app-desktop) and [default Layout state](experience.md#default-shell). Temporary menus, dialogs and terminal selections do not reopen.

## Kernel storage

**Image colors (D-199).** Save `followTerminalBackground` separately from the Theme selection and background settings. The former `terminal-background` selection becomes the default Theme with following enabled. Recompute colors on restart. Sampling writes no palette, image copy or Theme file. Existing user Themes remain untouched.

**Terminal backgrounds (D-198).** Keep the validated [client background](../app/src/shared/terminal-background.ts) in `terminalBackgrounds.all`, including existing opacity. Ignore legacy machine and Space keys on read and omit them when saving. Images stay on the client. Only the local path is saved, including for remote panes.

**D-165.** Merge [notification choices](experience.md#notification-sounds) by event at the settings writer. Saving one selector or the master switch preserves the other event keys and any older shared tone.

**D-163.** Theme, terminal font family and terminal font size in user settings take precedence over [Layout suggestions](mods.md#showcase-delivery), including values equal to bundled defaults. Older full settings files cannot distinguish previously copied defaults from deliberate choices. Preserve those values. Unrelated saves now leave absent appearance keys absent. The merged settings snapshot reports these explicit keys in `appearanceOverrides` without persisting that derived list.

[Key Bindings](experience.md#key-bindings) saves differences from built-in and bundled defaults in the app home. An empty action in a user section removes an inherited chord. Reset clears Global and Terminal overrides while preserving other sections.

The kernel writes local settings, keys, view and per-plugin JSON data atomically. Plugin data is scoped by plugin ID in the API and survives disable/reload; this is not a security boundary. Plugins own their data format and migrations. The kernel stores data without interpreting plugin layout or session policy.

**Implemented (D-055)** Plugin settings field writes merge at the main-process storage owner. Whole-map replacement remains an explicit general settings write. Plugin data uses exact IDs and an ownership-checked file under `data/plugins-v1/`. The old filenames have no ownership metadata. Plug preserves them, reports installation candidates, and supports [explicit recovery](../app/MODDING.md#plugin-data-and-credentials) after the owner identifies the file. User overrides with the same exact ID share the same logical storage.

Linux requires an available libsecret or KWallet keyring for plugin credentials. Refuse fallback ciphertext. Verify Linux restart with a disposable keyring. Mac CI exercises restart with Chromium mock Keychain in the isolated fixture only. Real Keychain access, first-use prompts and persistence after an app replacement require interactive checks.

**Accepted (D-154).** Saved settings persist across restarts of the same profile. Plugin credentials use an independent ciphertext store under `secrets-v1/`, backed by Electron's OS encryption on supported platforms. Missing values, encryption unavailability and unreadable data are distinguishable. Updates and key rotation are serialized; decryption errors preserve the existing files. Credentials stay out of settings and mod archives. The broker keeps trusted-code access and protects stored data with OS-backed encryption where available.

**Proposed beyond current storage:** a durable per-mod key/value API plus a file area (including for a plugin-owned database), explicit cross-mod sharing if needed (OQ-030), and a user-facing data reset. Keep data when disabling a mod; removal retention or a keep/delete choice is open. The proposal is for zips to carry code/assets/static defaults, not personal state; zip export of plugin state is not implemented. Data is intended to survive app updates; bundled update and derivation rules are tracked in OQ-007/OQ-011. Corrupted-state recovery is tracked in OQ-013/OQ-032.

**Development profiles (D-134, D-141).** `npm run dev` works from the repository root or `app/` and defaults to a fresh app home and verified dedicated core, which stops on close. A [checkout-local marker](../app/README.md#safety-isolated-runs-for-tests-and-development) makes the same command use the installed app home and core, sharing settings, keys, mods, plugin data and terminal state. D-154 keeps the Chromium profile, its OS-protected key and encrypted credentials together under `dev-profiles/<checkout-hash>/` in the app home. One dev instance owns that profile at a time. Automation and logs remain per launch. Installed and dev credentials remain separate. Seed the dev view from the installed profile once. Persist its view and window state privately per checkout and app home. A shared dev launch never owns the core's lifetime. `--isolated` overrides the marker for a single launch.

**Proposed owners for additional state:** notifications own per-client seen/done state (OQ-021). The kernel owns persisted main-window geometry (D-045); detached-window state remains proposed (OQ-022/OQ-025).

## Session restoration

**Accepted (D-120).** The Session Restoration information popup keeps the title and close control visible while its description and all terminal entries scroll together. Long names and paths wrap. Render the complete list without paging. Pair a themed dot with Enabled, Off, Finished or Unknown for terminal recovery. The indicator cannot confirm conversation recovery.

Follow the [ongoing compatibility rule](herdr-core.md#harness-support-day-one-d-010) for every recovery path. Confirm a single recovery owner and no duplicate startup guidance when testing a new core or harness release.

The [Windows recovery fixture](research/windows-session-recovery.md) covers native core recovery, shared-tree placement across two Plug Spaces and Windows PowerShell child recovery. Run it with `node app/scripts/session-recovery.mjs` from the repository root. Pi and OMP also passed the [native harness fixture](research/windows-session-recovery.md#native-pi-and-omp-recovery). Abrupt machine loss still requires a disposable Windows VM.

**Accepted (D-014, D-061, D-096).** Two conversations in the same folder must return to their respective panes after a reboot, even in background Spaces. Hibernated conversations stay dormant until explicitly woken.

The bundled **Session Restoration** plugin owns recovery policy, managed recovery integrations and hibernate/Wake across Layouts. **Plug Startup Instructions** owns startup guidance and exposes agent reports to automation. The Agents UI reads terminal status from core. Core owns terminal lifetime and native recovery. Harnesses own their saved conversations. Resume means reopening the last durable harness state. Unsaved input, running tools, memory and scrollback are outside that guarantee. Conversation browsing is outside the bundled scope. A future browser would be a separate optional plugin.

**Implemented in part.** Session Restoration reports terminal recovery eligibility in Settings → Plugins using the current core snapshot. Core publishes whether it will keep a terminal. The state of a particular harness’s recovery registration remains unknown.

### Automatic recovery

Reconcile each terminal against current core state and the shared tree on its execution machine. A window opening, mod reload, focus change or repaint MUST NOT trigger a second launch.

| Observation | Required outcome |
|---|---|
| Plug exits, crashes or reloads, or a core update preserves the process | Reattach. Preserve terminal identity and placement. |
| Remote unavailable or snapshot incomplete | Wait for normal reconnection. Never infer closure from a timeout or substitute a local launch. |
| Core recovers a lost kept terminal | Let core restore it in place. Resume eligible sessions as soon as their core can recover them, without a prompt or waiting for focus or Layout mount. |
| Missing registration, executable, directory or session, or launch failure | Leave a usable shell where core permits. Surface known failures with machine, pane and actionable reason. Report uncertainty when recovery cannot be observed. Never loop or guess. |
| Harness exits intentionally inside a shell | Clear its active association and leave the shell alone. |
| Terminal exits normally, is killed or closed from either client | Cancel pending work. Never recreate it automatically. Historical entries may remain. |
| Deliberate hibernation | Suppress automatic agent recovery until Wake. The retained shell can itself recover. |

Isolate failures per terminal. Recovery MUST NOT steal focus, reorder Spaces, rewrite split weights or depend on a remote renderer. Immediate recovery concerns when core starts. It requires neither an OS startup service nor eager attachment of every terminal stream.

### Protocol and integrations

1. Prefer native **OSC 7577**. Continue requesting keep on creation. Respect existing keep settings on terminals created elsewhere. Core validates, persists, replaces, clears and executes reports. Never parse scrollback for commands, extract private core records, sign reports in the renderer or launch a fallback on timeout.
2. For non-native harnesses, use individually enabled integrations on the execution machine. Where possible translate a documented event into a 7577 report from the owning terminal. Use the live harness identity, exact executable and argument vector, absolute working directory and durable session reference. Follow the [wire specification](https://www.superlogical.com/rex/docs/build/program-resume) and [core constraints](research/herdr-notes.md#session-recovery-evidence). A transient hook PID or captured hook stdout does not prove delivery. Verify owner, credential and PTY together. Never expose the token to Plugin UI, logs, files, labels or unrelated children.
3. A compatibility launcher requires a verified non-native configuration, exclusive recovery ownership, a positive lost-terminal signal and an exact durable target. Distinguish recovery from an ordinary new prompt. Serialize across clients and reject stale claims. Otherwise offer manual resume only. Recheck after upgrades and deactivate fallback before native reporting takes over. Lack of visible registration does not establish absence.
4. Update on creation, switch, resume, fork and durable target change. Invalidate the previous association immediately, even for a new unsaved session. Clear on intentional exit and preserve on recoverable shutdown. Ignore nested helpers and late events from prior owners. Never infer identity from titles, screen text, directory, newest file, last-session flags or command history.
5. OSC 7501 reports status. OSC 7 and 133 may add directory and command context. OSC 26 may supply corroborating metadata. None authorizes execution. OSC 88 is a future compatibility candidate. Do not add a parallel executor.

**Integration settings.** Show machine, harness, version, native capability, managed hook state and available actions separately. Native support needs no install. Offer explicit enable, repair and removal. Show affected files and conflicts. Preserve foreign hooks, Herdr integrations and user edits. Make operations idempotent, validate before replacement and roll back partial writes. Leave unreadable or conflicting files alone. Disable stops future managed reporting. Explain that unloading a Plugin cannot revoke existing core state. Never equate installed with a particular session being armed.

### Hibernate and wake

**Hibernate.** Explicitly release the agent process while retaining its pane and durable session. Before stopping anything, verify current foreground ownership, a recoverable target, suppression of automatic relaunch and ability to keep the pane alive. Otherwise leave the process running and explain why. Never kill the terminal to simulate hibernation. Direct launches whose exit destroys the pane require a proven preservation mechanism first.

**Wake.** Revalidate machine, pane, terminal incarnation and session under an exclusive claim. Resume the exact target once in the retained pane. Never type into an arbitrary PTY or overwrite a shell now running other work. Confirm the new owner and session before clearing dormant state. Preserve retryable failures. Closing the pane cancels Wake.

### Implementation design

**Proposed engineering approach.** The behavior above is binding. Internal names and storage choices can change with implementation evidence.

- Start in the [default bundle](../app/packages/default-bundle/) with the [Plugin SDK](../app/packages/plug-sdk/src/index.ts). Use Plugin host services for files and processes, world snapshots and subscriptions for reconciliation, commands and overlays for UI and cleanup on reload. Keep harness-specific code out of the kernel. Check [mod contracts](mods.md) before extending generic APIs.
- Model independent adapter capabilities for detection, native reporting, managed reporting, exact launch, hibernate and wake. Return unsupported with a reason per operation. Discover references through documented APIs or version-tested read-only providers. Treat paths and arguments as data. Preserve profile, directory and restriction flags. Never silently broaden permissions.
- Key sessions by machine identity, user/profile or store, harness and opaque ID or canonical session path. Bind separately to core instance, qualified terminal address, creation identity, pane and owner generation. A reused PID or terminal number is insufficient. Store versioned, rebuildable metadata only. Keep titles, timestamps, source and last verification separate from authoritative live state. Exclude transcripts, environment blocks, secrets and arbitrary argv.
- Use Plugin storage for local preferences and cache. Coordinate on the execution machine across clients. Local JSON writes or label read-back alone cannot provide mutual exclusion. Use a serialized helper or proven atomic claim with operation ID and generation check. Persist intent before a side effect. Recheck ownership immediately before acting. Reconcile interrupted operations against live evidence before retrying. If uncertain, show recovery needed and avoid a second stop or launch.
- Model hibernation as live -> preparing -> dormant -> waking -> live. Publish dormant only after confirmed agent exit and pane survival. A failed stop with the same live owner returns to live. A lost acknowledgement requires reconciliation. Keep private operation data on the owning machine. Avoid repurposing another client's labels or changing the shared tree schema.
- Prove a controlled launch path in the retained pane before advertising Wake. Document missing primitives and keep affected capabilities unavailable pending a supported implementation.

### Delivery and acceptance

Deliver in order with tests and recorded evidence. Partial coverage does not establish parity.

1. **Windows fixture first.** Use [lib-run](../app/scripts/lib-run.mjs) and [isolation checks](../app/src/main/isolation.ts). Verify disposable home, separate HC_SOCKET and endpoint identity before lifecycle actions. Redirect harness homes, profiles, hooks and session stores too. Refuse ambiguous targets. Use a synthetic long-lived reporter with a durable launch counter and dummy IDs. Exercise set, replace, clear and invalid authentication. Use two same-directory sessions in different Spaces. Reopen Plug, test a surviving restart, then park and start only the disposable core. Verify exact IDs, cwd, arguments, stable terminal and pane identities, one launch per loss, background recovery before focus and no relaunch after clear, exit or kill. Separate shell children from direct launches. Verify abrupt loss in a disposable Windows VM before claiming reboot coverage.
2. **Recovery and integrations.** Verify Pi and OMP through Windows launchers first. Test Windows Codex and Claude integration feasibility next. Record OS, core, shell, launcher, harness and integration versions, exact-ID source, reporting path, clear behavior and observed result for each [reference harness](research/herdr-notes.md), including state-only entries. Test spaces, Unicode and shell metacharacters in paths, missing cwd or executable, fork, nested owner, stale event, disabled integration, interrupted install, foreign hooks, native upgrade and two clients. Exercise disconnect versus remote loss on an isolated remote endpoint.
3. **Hibernate and Wake.** Prove retained placement and no auto-wake through restart. Race two windows, close elsewhere, reuse an address, change foreground owner and interrupt each transition. Verify no unrelated process stops, no duplicate launch and recoverable failure. Repeat two cycles.

For implementation changes run from app/ the commands `npm.cmd run typecheck`, `npm.cmd run test:unit`, `npm.cmd run test:contract`, `npm.cmd run test:zero` and `npm.cmd run test:plugins`, plus the new isolated session suite. Verify zero-mod operation, Plugin crash containment and Layout switching. Capture full and narrow screenshots for visible changes and record results in [verification](research/plug-app-verification.md).
