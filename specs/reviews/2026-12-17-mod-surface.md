# Kernel boundary and plugin authoring review, 2026-12-17

- **Reviewer** Codex
- **Commit reviewed** Working tree
- **Scope** Plugin loader, renderer broker, window host, SDK, default Layout and authoring guide

## Summary

The v1 panel and command model lacked several mechanisms required by D-008 and D-009.
The changes below support plan review, issue tracker calls and in-app timers without
putting any integration, scheduler or window interaction policy in the kernel.

## Checks performed

Checked the affected decisions and open questions, compared the guide and SDK to the
runtime, and exercised the broker in isolated Electron. This review covers the plugin
authoring path. It does not ratify the full charter under OQ-010.

## Findings

### F-01 Missing host operations and activation

- **Severity** Major
- **Where** PluginContext, Kernel.reconcilePlugins and the preload bridge
- **Evidence** No activation or cleanup hook existed. Browser networking was restricted
  to loopback and plugins had no local file or process helpers.
- **Resolution** D-048. Typed host calls and cancellation, with cleanup independent of panels.

### F-02 No native plugin windows

- **Severity** Major
- **Where** Electron window open handler
- **Evidence** The handler rejected every window.
- **Resolution** D-049. Allow blank native child windows and portal rendering. Mod authors
  choose docking, layout and state. There is no global pop-out button.

### F-03 Plugin edits disrupted other views

- **Severity** Major
- **Where** Kernel.boot, renderPluginPanels and the default Layout
- **Evidence** Startup awaited every import. Panel keys contained the global revision and
  array index. The Layout never rendered its advertised status slot.
- **Resolution** Load independently, cancel superseded work, use per-plugin keys and mount
  the status slot. Validate palette arguments at import so cyclic data cannot crash the Layout.

### F-04 Internal state and unintended files exposed

- **Severity** Major
- **Where** Renderer entry, ModsService and main window navigation
- **Evidence** The debug global contained the kernel in ordinary launches. The asset route
  resolved against the entire app home and allowed cross-origin reads. File navigation
  was accepted for arbitrary local documents.
- **Resolution** Gate debug access on test mode, constrain asset paths and navigation,
  and use per-launch module URLs. Trusted plugins retain explicit local file access.

### F-05 Remaining limitations

- **Severity** Question
- **Where** Architecture, OQ-T03, OQ-010, OQ-027 and OQ-030
- **Evidence** Synchronous plugin code shares the terminal renderer. The Layout still
  offers only two named panel slots. The store still implements product actions for
  Spaces and panes. Streaming subprocess I/O and a secret vault have no dedicated API.
- **Proposed resolution** Keep these open for the charter, isolation and SDK decisions.
  Use a derived Layout for additional regions and a local helper for external services.

## Questions updated and resolution log

F-01 through F-04 addressed in this working tree. OQ-014 and OQ-027 updated,
OQ-025 resolved for v1. F-05 remains open. No external reference facts changed.

## Verification

From app, npm run typecheck, build, test:unit (46 tests), test:contract, test:zero,
test:plugins and test:live passed. The live suite ran in a disposable copy because it
temporarily edits bundled files. The plugin suite used an isolated core and a local
authenticated HTTP fixture. It exercised file I/O, process output, a review command
sending terminal input, timer cleanup, a stalled import, failed activation, removal
during activation, native pop-out, state retention, normal-mode debug isolation and
asset routing. Screenshots at 1280 and 760 pixels were inspected. No live Jira or
external harness account was used.

## Second pass from a mod author's perspective

Codex rebuilt the working tree with `npm run build` and ran two disposable, offscreen
Electron probes using `scripts/lib-run.mjs`. Both dedicated cores reported successful
shutdown. The following are open findings. The review made no runtime changes.

### F-06 Distinct plugin IDs share a data file

**Major** · `app/src/main/storage.ts`, getPluginData and setPluginData.
In run `plug-second-review-mxrpn9fe-97t1e`, writing through `issue_team` replaced
the value read through `issue/team`. Both IDs map to `issue_team.json`.
Propose collision-free keys that also work on case-insensitive filesystems. Preserve
legacy data and flag ambiguous migrations. OQ-029 covers ID policy.

### F-07 Simultaneous settings changes lose data

**Major** · `app/src/renderer/src/app/store.ts`, setPluginSetting.
In the same run, two plugins called setSetting in Promise.all. Both calls resolved.
Only the second plugin's field survived in the settings read back from main.
Fix directly by merging individual fields at the storage owner and testing concurrent writes.

### F-08 A palette item can invoke another plugin

**Major** · `app/src/renderer/src/app/store.ts`, getPaletteItems and runPluginCommand.
Two plugins registered `refresh`. Both distinct palette titles invoked the second
fixture's handler. The entry carries a plugin ID but dispatch drops it.
Route palette commands to the contributing plugin. Under OQ-029, propose
qualified bindings and an ambiguity diagnostic for duplicate unqualified IDs.

### F-09 Imported helper code stays stale

**Major** · `app/src/main/mods-service.ts`, scan, and `store.ts`, loadPlugin.
Changing helper.js incremented the snapshot revision but left the activation count
at one. Manual reload did the same. Editing main.js ran activation a second time
with the original helper value. Only the entry URL changes. Under OQ-014 and
OQ-028, propose versioning the plugin directory URL so relative imports refresh together.

### F-10 Retired callbacks can overwrite the replacement's data

**Major** · `store.ts`, createPluginContext. In run `plug-second-review-mxrpnw8h-n973z`,
the retired context wrote "stale" over "current" after its signal was aborted.
Propose rejecting new storage and settings writes from retired contexts and documenting
when to save final state. OQ-014 covers cleanup ordering.

### F-11 Service activation can repeat side effects

**Major** · `store.ts`, reconcilePlugins and loadPlugin. The previous service was
still active during its replacement's activation. A failed activation ran a second
time on an unrelated plugin save. No external job was submitted in this test.
Under OQ-014, propose a separate point for starting exclusive work and retrying a
failed revision only on a relevant edit or explicit retry.

### F-12 A malformed manifest stops a working plugin

**Major** · `mods-service.ts`, manifest scan, and `store.ts`, reconcilePlugins.
An activation error kept the old service alive. Saving incomplete mod.json then
aborted it. Under OQ-014, propose distinguishing parse failures from explicit
removal and keeping the previous working instance through a broken save.

### F-13 Effective settings differ from displayed defaults

**Minor** · `packages/default-bundle/layouts/default.js`, renderPluginField, and
`store.ts`, getPluginSetting. A field with default 25 returned undefined through
getSetting before a first write. The Layout passes the default explicitly.
Under OQ-020, propose using the declaration when neither a stored value nor an
explicit fallback exists, including during activation.

## Implementation handoff

**Original handoff.** F-06 through F-13 are reproduced. F-14 through F-18 below
expand F-05 into separate work items. Their mechanisms are proposals, not accepted API
contracts. Paths below are relative to `app/`. Preserve the existing working tree.
Start with [AGENTS.md](../../AGENTS.md), [Mods](../mods.md), [storage](../storage-and-restore.md),
[architecture](../architecture.md) and D-048/D-049. Check the [open questions](../open-questions.md)
before implementing dependent choices. Ask the owner only about unresolved policy.
Keep changes separate by finding, update the owning spec and authoring guide with each,
and record verification here. No production fixes were made in this pass.

### Original reproduction

From `app/` run `npm run build` then `node scripts/mod-audit.mjs`.
The original probe used disposable app files, a verified dedicated core and offscreen
Electron. Its exit status only indicated that observations were collected. The
[current script](../../app/scripts/mod-audit.mjs) asserts expected behavior and has
a companion [mod-surface fixture](../../app/scripts/mod-surfaces.mjs).

| Finding | Observed in plug-mod-audit-mxrqjh3p-hqorf | Acceptance target |
|---|---|---|
| F-06 | firstData was second | First retains first across restart |
| F-07 | Only beta survived | Both alpha and beta persist |
| F-08 | Both Refresh entries ran second | Each runs its own handler exactly once |
| F-09 | Helper, manual reload and entry save all returned old | All three return new |
| F-10 | Retired write succeeded and stored stale | Reject it, preserve current |
| F-11 | Overlap true, failed candidate tried twice | Exclusive work never overlaps, attempts remain one |
| F-12 | Broken manifest aborted previous instance | Keep running until valid replacement, removal or disable |
| F-13 | limit absent | Read 25 before any write |
| F-18 | errorLogged false | Durable, attributable failure event |

**Suggested order.** Fix field writes and palette routing independently. Settle ID
migration before sharing storage helpers with secrets. Develop revision tracking,
lifecycle and retry together in small changes. Add diagnostics alongside lifecycle
so the remaining work is observable. Build the additional surfaces separately.

**Code map.** `store.ts`, `api.tsx` and `Kernel.tsx` below live in
`src/renderer/src/app/`. Public plugin types live in `packages/plug-sdk/src/index.ts`.
For new host calls wire the SDK, context factory, `src/shared/bridge.ts`,
`src/preload/index.ts` and narrow handlers in `src/main/index.ts` together. Keep runtime
mod JS in the renderer. Validate inputs in main. Test actual IPC serialization and
compile a typed fixture against the public SDK without importing kernel internals.

### Persistence and commands

**F-06 · OQ-006, OQ-029.** `ModsService.scan` accepts trimmed manifest IDs and
falls back to directory names. `AppStorage.getPluginData/setPluginData` replace
punctuation with underscores. Distinct IDs also alias on case-insensitive Windows.
Propose one versioned directory under data, a lowercase hex digest of the exact ID
and a stored original ID for verification. Resolve both reads and writes with one
helper. Keep user override semantics independent of the installation path. Reject
an identity mismatch and surface a recovery message. A duplicate manifest ID is a
separate discovery conflict. Report both source paths before resolving precedence.

- Inventory old file aliases across installed plugins including disabled ones.
  A missing plugin may also have owned a file. Never assign an ambiguous file to
  the first caller. Ask how to handle unprovable ownership before migration.
- Read legacy JSON strictly. The current readJsonFile silently returns undefined on
  parse errors. Preserve originals, write atomically, verify, and make retries
  idempotent. Test case-only pairs, punctuation pairs, Unicode, reserved Windows names,
  malformed JSON, interruption and restart. Never migrate against the owner's profile.

**F-07 · direct fix.** Two calls to `Kernel.setPluginSetting` copy the same renderer
snapshot. `AppStorage.setSettings` replaces the entire nested map. Atomic file rename
cannot merge stale snapshots. Add a field operation carrying plugin ID, key and JSON
value. Read current settings, merge own properties and persist in one serialized
main-process operation. Reuse the existing writer. Route both Layout settings and
ctx.setSetting through it. Protect special object keys and reject non-JSON values.
Keep old full-map writes explicit. Serialize applying replies or reject older
revisions so a late response cannot revert the UI. Test simultaneous writes across
IDs, different keys on one ID, same-key ordering, failed persistence and restart.

**F-13 · OQ-020.** Pass the candidate's normalized settings schema from loadPlugin to
createPluginContext. During activate the active map may still contain the previous
schema. Use a shared resolver with stored own value, supplied fallback, declared
default, then undefined. Preserve false, zero, empty string and supported nulls.
Do not write defaults on read. Check activate, command, panel and SettingsModal before
and after changing a default, with and without an existing override.

**F-08 · direct routing fix, OQ-019/OQ-029 for conflicts.** Carry the owner from
getPluginPalette through getPaletteItems to an exact lookup in runPluginCommand.
Deduplicate within each owner, including manifest and module entries. Include the
owner in UI keys. A stale item from an unloaded owner must fail closed. Preserve
intentional built-in action references without redispatching through an unrelated
plugin. For keymaps, propose an escaped qualified action form parsed before
dispatchAction splits on colon. Keep unique legacy IDs working. Diagnose ambiguous
ones and settle built-in shadowing explicitly. Exercise both load orders, identical
args, disabled owners, primitive args, a built-in and global and terminal shortcuts.

### Import and service lifecycle

**F-09 · OQ-014/OQ-028.** startWatcher logs each changed path but the debounced scan
loses the set. Accumulate affected source and plugin directories through the debounce,
including unlink and rename. Version only affected packages. Put the generation in a
URL **path segment above main.js**, so relative imports, dynamic imports and asset
URLs inherit it. A query on main.js alone does not change helper.js identity.
Update startServer and scan together. Retain the per-launch prefix, path checks,
realpath containment, MIME handling and existing asset URLs. A URL label alone
does not snapshot files. Discard superseded async loads and define how late imports
from older generations behave. Preserve unrelated panel keys.

- Verify a nested helper, CSS or JSON asset, deleted and restored helper, same-size edit,
  broken dependency then repair, two mods edited in one debounce and no unrelated
  activation. Test a manual retry with no mtime change. Track heap after repeated saves.
  [MDN on module caching](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/import)
  explains why continuously minting import URLs can retain memory.
- Keep the dependency policy decision separate. A self-contained browser ESM bundle
  can be built externally today. For OQ-028 propose a documented build fixture with
  relative chunks, one host React instance, and no runtime package installation.
  Test the zipped output in a clean home with no author node_modules. Bare npm
  specifiers and cross-plugin imports need an explicit contract.

**F-10 · OQ-014.** createPluginContext already checks signal for host calls and
openWindow. Apply instance lifetime checks to storage, settings, notifications,
subscriptions and action helpers. The shared api and its bridge are alternate paths.
Use an instance-scoped facade for managed calls. Keep trust semantics explicit.
Reject new writes after abort, remove subscriptions once and ignore late callbacks.
A post-await check alone cannot undo a committed write. Order already accepted
writes before replacement or validate the generation at the writer. Decide when
final saves are allowed because stopPlugin currently aborts before cleanup.
Test deferred callbacks after replacement, disable and removal, including A-B-A
reloads, and verify the new instance still writes.

**F-11 · OQ-014.** loadPlugin awaits activate before retiring the previous module.
This preserves rollback on failed activation but permits concurrent side effects.
Simply reversing that order loses the last working instance. Propose a distinct
post-commit service hook for exclusive timers and workers. Keep prepare free of
external effects. Serialize each ID's handoff, await cleanup with a documented
timeout outcome, then start the winner only if still current. Never claim automatic
exactly-once execution for legacy activate callbacks. Document idempotency for jobs.
Separate preparation failure from start failure after commit. Agree on recovery
before changing the contract.

- Cache failed attempts by source, ID and generation. Clear on relevant change,
  deliberate retry or re-enable. Use a deferred activation and cleanup promise,
  fake timer and max-concurrent counter. Cover slow imports, late cleanup, thrown
  cleanup, disable mid-load, repeated unrelated saves and failure after commit.
  The probe measures legacy activation overlap. If preparation is intentionally
  concurrent, assert exclusivity at service start instead.

**F-12 · OQ-014/OQ-029.** On parse failure scan emits an error and omits the ID.
reconcilePlugins then treats absence as removal. Track last valid metadata by source
and directory separately from scan errors. Retain the running instance and its
palette while an existing manifest is invalid. Avoid switching to a bundled copy
during a broken user edit. Reconcile on repair, honor disable immediately and
distinguish atomic editor replacement from sustained deletion. Test malformed JSON,
missing entry, directory rename, changed ID, actual removal and safe-mode boot.
Keep the existing removal-during-activation case in scripts/plugin-host.mjs.

### F-14 Layout extension points

**Major for embedded views · OQ-030/OQ-027.** `packages/default-bundle/layouts/default.js`
calls renderPluginPanels only in Sidebar and DefaultLayout. The store already supports
arbitrary slot strings. A derived Layout can host more now. Missing pieces are a
discoverable contract, placement context and interaction rules.

- Start with a bottom region beside Workspace. Keep region sizing, collapse controls
  and visibility in the Layout. Add a capability list and optional render context
  to LayoutApi and the SDK. Preserve existing render(ctx) and PluginErrorBoundary.
  Key instances by owner, contribution, placement and generation. Avoid mounting
  duplicate services for repeated panels.
- TabBar and Workspace can host local plugin views with separate view IDs. Never
  serialize them into herdr-app Tabs or destroy a live terminal on switch. Preserve
  focus, emulator identity and viewport. Render decorations adjacent to TerminalPane
  in Pane. Pass address and pane identity. Default decorative layers to pointer
  transparency. Cell-anchored decorations require a separate geometry contract.
- For menus pass the originating target to an owner-qualified command. Respect
  [selection and mouse routing](../terminal-selection.md). For overlays coordinate
  KernelRoot focus, useGlobalKeys, Escape, focus return and competing modals.
  Check state.overlay and the current hardcoded focus selectors. Leave pop-out
  controls, shared drafts and restoration to the mod under D-049.
- Exercise two contributors, missing slots in an alternate Layout, exceptions,
  multiple panes, narrow and full widths, close and reload while open, and keyboard
  input in a plugin text field. Verify terminal input, selection and resize still work.

### F-15 Terminal reads

**Major for review tools · OQ-027/OQ-031.** PluginContext exposes an address and
sendInput. The runtime bridge also has stream events. These do not provide a
current text snapshot. WorldService.sendInput requires an attached stream.
Do not create a second attachment or manage stream credit to read text.

- Add a renderer-only, read-only facade in api.tsx over
  `src/renderer/src/terminal/terminal-manager.ts` and
  `src/renderer/terminal/ghostty-surface.ts`. Start with selection(address)
  using getSelectionState. Preserve ownership, pending and availability flags.
  The manager currently rejects disconnected containers. Return explicit
  unavailability for missing, disposed or uninitialized surfaces. Never fall
  back to another active terminal or change focus or clipboard.
- Propose a bounded text snapshot with address, surface identity, buffer kind,
  requested range, physical rows and truncation. Differentiate the live grid from
  the scrolled viewport. Only promise locally retained history. Use the pinned
  WTerm core, not debugState or DOM text. For oldest-first row r and history
  length H, use getScrollbackCell(H - 1 - r, col) below H and getCell(r - H, col)
  otherwise. Check getScrollbackLineLen. Follow the wrap metadata checks in
  `@wterm/dom/dist/selection-range.js`. Preserve multi-codepoint graphemes, skip
  continuation cells and suppress Kitty placeholders. Never read every row per frame.
- Test hard/soft wraps, CJK, emoji, history eviction, scrolling, active alternate
  screen, selection cleared by focus change, two machines with the same short ID,
  closure and reattach. A read must cause zero input, attach, resize and credit
  operations. Assert the [viewport contract](../terminal-viewport.md) still holds.

### F-16 Long-running helpers

**Major for interactive clients · OQ-027/OQ-T03.** `src/main/plugin-host.ts`
uses execFile, closes stdin and buffers up to 8 MiB per output stream. Keep run
for bounded commands. A separately managed spawn API needs a lifetime longer
than the pending request map in main/index.ts.

- Propose spawn(file, argv, options) returning a handle with ordered stdout and
  stderr bytes, write, end, cancel and completion. Use shell-free argument arrays,
  hidden Windows children and an opaque handle tied to renderer and instance.
  Register consumers before releasing initial output. Validate ownership on every
  IPC call. Do not expose ChildProcess or raw IPC to JS mods.
- Bound queued bytes, pause and resume readers with acknowledgments, honor stdin
  drain, and release buffers on cancellation. Decode split UTF-8 incrementally
  for any text adapter. Settle completion once after final output. Node distinguishes
  [exit and close](https://nodejs.org/api/child_process.html#event-close).
  Test spawn errors, broken pipes and a child exiting before the start reply.
- Clean up on abort, renderer loss, navigation and shutdown. Specify direct-child
  versus process-tree guarantees for Windows. Never terminate by process name.
  Use a local Node echo fixture, large interleaved output, slow consumer, canceled
  writes and reload loops. Confirm no orphaned fixture, leaked listener or terminal lag.

### F-17 Credential storage

**Major for authenticated integrations · OQ-006/OQ-027.** Settings and plugin JSON
are plaintext. The existing HTTP broker accepts headers. It offers no credential
persistence. Propose a separate async secrets API keyed by owner and logical name
with get, set, delete and presence operations. Keep it outside normal settings,
snapshots, logs, module routes and mod export. A masked field alone still writes
plaintext. Do not collect real tokens in tests.

- Main sets userData under the app home. After readiness check
  isAsyncEncryptionAvailable and use encryptStringAsync and decryptStringAsync.
  The installed Electron declarations return result and shouldReEncrypt. Follow
  [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage)
  for availability and rotation. Verify actual behavior against the installed
  version before shipping. Never silently downgrade to plaintext. Surface temporary
  unavailability separately from missing or corrupt data. Preserve ciphertext
  on failure. Serialize updates and avoid overwriting newer values during rotation.
- Use F-06 identity handling and an atomic, separate ciphertext store. Offer a
  request-time credential reference if avoiding routine copies through UI state
  is important. Trusted mods can still access user capabilities. This protects
  stored files and does not isolate mutually untrusted code.
- Test stubbed unavailable and corrupt providers, set/overwrite/delete, duplicate
  names across plugins and restart in the same disposable Windows profile using
  a synthetic sentinel. Inspect settings, logs, diagnostics and HTTP failure
  messages for the sentinel. Verify profile changes fail without data destruction.

### F-18 Diagnostics, retry and dependencies

**Major for live authoring · OQ-T08/OQ-026/OQ-028.** In the probe the renderer
reported AUDIT_ACTIVATION_FAULT while plug.log lacked that marker. main/index.ts
logs snapshot error counts before renderer activation. loadPlugin and
reportPluginError update toasts and state. MODDING.md currently overstates log
coverage. The debug global is test-only.

- Send bounded, sanitized lifecycle records to AppStorage.log via a specific IPC
  method. Include owner, source, generation, stage, time, outcome and safe error
  details. Keep scanner and execution failures distinct. Deduplicate floods,
  limit retained output and avoid synchronous high-volume writes. Never log
  request bodies, credentials, process arguments or terminal contents by default.
  Add optional ctx.log with ownership supplied by the host. Provide filtering in
  SettingsModal and file-based diagnosis for an external harness.
- Provide per-plugin retry from the bundled manager and the Layout API. Show the
  active and failed revisions and report completion only after activation settles.
  ModsService.rescan already emits onSnapshot and returns a snapshot. The renderer
  receives onMods and processes the reloadMods reply in refreshMods. Deduplicate
  by revision and route retry through the F-09/F-11 generation logic. A scan
  alone cannot prove success. Do not restart unrelated services.
- For dependency failures identify the failing import and importing module when
  available. Provide a minimal multi-file template and document the supported build
  path after OQ-028. Test missing chunk, repaired chunk, failed command, render
  error, clean retry and two plugins logging identical text. Verify a normal
  launch can be diagnosed with files alone and no debug bridge.

### Verification and handoff checklist

- Investigation ran npm run build, node scripts/mod-audit.mjs, npm run typecheck,
  npm run test:unit (51 passed) and npm run test:contract (passed). Passing existing
  checks alongside the failing observations shows where regression coverage is
  needed. F-14 through F-17 are source investigations. No new host capabilities,
  real credentials, external accounts or live user terminals were exercised.
- For implementation, rerun those commands plus npm run test:plugins and
  npm run test:zero. Set PLUG_BACKGROUND_TEST=1 for isolated Electron runs.
  Use the established disposable home and verified dedicated endpoint. Run
  test:live in a disposable copy because it writes bundled files. For UI or terminal
  changes add relevant selection, viewport and split checks with background-safe
  fixtures, inspect full and narrow screenshots and confirm the same emulator
  survives. Do not run foreground or clipboard-changing fixtures on a shared desktop.
- Update [MODDING.md](../../app/MODDING.md), [SDK](../../app/packages/plug-sdk/src/index.ts),
  affected specs, decisions and this resolution log with each actual fix. Keep
  proposed APIs out of accepted contracts until the corresponding decisions land.

## Implementation resolution

The baseline was independently reproduced in `plug-mod-audit-mxrqtmse-h3sk6`.
The changes follow D-055 and the owner's exclusive-service recovery decision in D-056.

| Finding | Resolution |
|---|---|
| F-06 | Exact-ID storage, ownership verification, legacy inventory and explicit recovery. The collision fixture reads both separate values after restart. |
| F-07 | Serialized field merges at the main-process writer and revision-ordered renderer replies. The fixture writes across plugins and includes own-property edge cases. |
| F-08 | Owner-qualified palette and context-menu dispatch, unique legacy commands and ambiguity diagnostics. Escaped owner-qualified key actions disambiguate duplicate IDs. |
| F-09 | Watched package generation URLs, including nested imports and assets. A missing helper leaves the working generation alive and repair loads the changed graph. |
| F-10 | Retired contexts reject new managed actions, writes, subscriptions and state reads. The fixture verifies rejection and preservation of replacement data. |
| F-11 | Separate preparation and exclusive startup, serialized retirement, bounded cleanup wait, one rollback, and cached failed generations. Fixtures cover timeout, failed cleanup, successful rollback and failed rollback. |
| F-12 | Last valid package metadata survives invalid saves; removal still retires the instance. |
| F-13 | A single field resolver serves Layouts and plugin instances, including candidate activation. |
| F-14 | Layout-managed bottom panel, local tab, overlay, pane and tab menus, and inert terminal decorations. The isolated UI preserves terminal identity across local view and Layout switches. |
| F-15 | Read-only selection, screen, viewport and locally retained buffer reads. Coverage exercises row order, graphemes, wrapping, Kitty placeholders, a real selection, and unavailability. |
| F-16 | A pull-based streaming process broker with backpressure and lifetime cleanup. A fixture reads 600,004 stdout bytes and stderr, writes stdin, checks final status, and verifies that a long-lived child exits on reload. |
| F-17 | OS-encrypted per-owner credential storage, verified on Windows across restart using synthetic data. No plaintext sentinel was found in settings, logs or the ciphertext store. |
| F-18 | Durable lifecycle records, scanner and missing-asset records, owner filtering, single-plugin retry, and a multi-file starter. The runtime verifies an extracted ZIP with only runtime files in an isolated home. |

Electron 45.7.0 initially encrypted and decrypted within one Windows launch but failed
after the fixture force-stopped a new disposable profile. The profile had no `Local State`
file. The credential writer now waits asynchronously for the persisted Windows key before
acknowledging an encrypted write. The same force-stop/restart test recovered the credential
after the change. [Electron issue #55978](https://github.com/electron/electron/issues/55978)

Verification includes `npm run typecheck`, `npm run build`, `npm run test:unit` (56 tests),
`npm run test:mod-audit`, `npm run test:contract`, `npm run test:plugins`, `npm run test:zero`,
`npm run test:splits`, `npm run test:viewport` and `npm run test:live` in a disposable copy.
Electron tests used offscreen windows and dedicated core endpoints. Screenshots were
inspected at 1280 and 940 pixels. The viewport suite included terminal selection and mouse
routing without changing the shared desktop clipboard.

The final audit run `plug-mod-audit-mxrru3xs-m57cp` sampled the renderer heap before
and after eight targeted retries. Used bytes went from 3,845,428 to 4,290,840 without
forcing garbage collection. Browser module caches can retain old URL generations.
The sample measures short-run heap use; long-running reload memory behavior remains open.

### Follow-up on F-09, F-11 and F-12

The review found that one install could be scanned after the directory event and
again after delayed file notifications. The added live assertion reproduced two
starts for one install before the fix. The loader now compares package file paths
and content before assigning a generation. An unchanged failed install keeps its
failed generation and an explicit retry makes one new attempt. A present invalid
manifest ID follows the invalid-manifest path. The live contract checks numeric,
null, boolean, array, object and blank IDs, recovery under the prior owner with
its stored value, and a directory-name default when the ID is omitted.

The mod audit and exclusive-service decisions now use D-055 and D-056.
D-052 and D-053 identify the terminal theme and wheel decisions, respectively.
The follow-up audit passed in `plug-mod-audit-mxrs7jhn-jezfz`. Typecheck, build, 56
unit tests, the Electron kernel contract, plugin host, zero-mod recovery and a
live-reload run in a disposable copy also passed.
