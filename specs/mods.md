# Mods

**Status:** The mod model is **Accepted** (D-007). The v1 formats and renderer broker are **Accepted and implemented** (D-029); the full API, layout contract and management behavior remain open.

A **mod** is anything loaded at runtime from files. There are three kinds, and the bundled settings manager groups them that way:

| Kind | Role | Accepted requirement |
|---|---|---|
| **Layout** | The application shell. Can completely change the entire app layout. Swappable at runtime. | D-007; D-017 |
| **Plugin** | Builds on top of the active Layout: panels, views, commands, services. | D-007, D-008, D-009 |
| **Theme** | Applies to the Layout and is inherited by plugins by default. | D-007; OQ-024 |

Bundled defaults and user mods use the same format and loader. See [management](#management-ui) for discovery and Plugin toggles (D-088). Customize a Layout by creating an editable derivative, not by overwriting its source (D-022). A derivative can become the active Layout like any other.

## Layout

**Implemented (D-155).** Layouts can use `api.useTerminalTitle(address)` in a label component for live title text. It returns a string or null and follows [core events](herdr-core.md#harness-support-day-one-d-010) between regular world snapshots.

**Implemented (D-141).** A Layout can store a JSON preference with `setLayoutState(key, value)` and read it at `useView().layoutState?.[layoutId]?.[key]`. The active Layout ID scopes the data in [the local view](storage-and-restore.md#workspace-restore). The Layout owns its keys and defaults.

A Layout defines the app shell, not the per-Space pane arrangement. It hosts kernel-owned terminal surfaces and presents the [shared Space tree and app-local view](herdr-core.md#sharing-with-herdr-app-desktop).

Layouts can apply adjacent slot weights together with `setWeights(tabKey, weightsByNodeId)` in one local view update. The single-node `setWeight(tabKey, nodeId, weight)` remains supported.

- **Accepted (D-022):** derive a Layout without overwriting its source. **Proposed (OQ-007/OQ-011):** start with an independent copy under a new id and record its source id/version. Source updates never rewrite derivatives. If inheritance is added, define base version selection, overrides, missing-base behavior and upgrades first. Neither approach may duplicate or replace Spaces, Tabs or running terminals.
- **Implemented in v1 (D-029, D-055):** Layouts advertise supported slots and menu targets, provide placement context, and choose how to present contributions. The default Layout supports `pane.header`, `space.inline`, `sidebar.extra`, `status.right`, `workspace.bottom`, `workspace.right`, `workspace.tab`, `workspace.overlay`, `terminal.decoration`, and the `space`, `pane` and `tab` menus. [Workspace tools](experience.md#workspace-tools) leave the active terminal viewport mounted and use local view state. Plugin menu actions carry the originating placement. Decorative layers are inert and pointer transparent. Context menus attach to pane headers and tab chrome, leaving terminal mouse routing intact. The broader shared Layout contract remains open (OQ-030).
- See [Storage and restore](storage-and-restore.md) for persistence and the proposal to make restoration independent of the active Layout (OQ-012).

### Showcase customization

**Accepted (D-136, D-162).** A user Layout should be able to match and exceed the customization demonstrated by Herdr 98 using ordinary Plug mod facilities. The benchmark is what an author can build and live-edit. It does not require shipping a replica, interpreting GPUI code or changing the default Layout.

#### Reference and initial limits

Inspected the supplied herdr-app snapshot read-only on 2026-12-18. `layouts/win98.json` combines a 120 px desktop strip, the active tiled Tab, a floating assistant, a 40 px taskbar, drag regions and no system title bar. `themes/win98.json` separates UI and terminal colors. `mods/win98/main.js` dispatches nine roles. The following comparison uses Plug source at `b1c6339`. Only the probes below were exercised live.

| Reference behavior | Plug at the baseline |
|---|---|
| Desktop folders are Spaces. Taskbar buttons are Tabs. Window frames are Panes with title, focus, split, zoom and close actions (`desktop.js`, `taskbar.js`, `window.js`). | A React Layout can compose these around [TerminalPane](../app/src/renderer/src/app/TerminalPane.tsx) with CSS, frameless window drag regions, [world, view, titles and actions](../app/src/renderer/src/app/api.tsx). The author must render the tree and provide navigation, settings and palette UI or reuse code from the default Layout. Terminal error, missing and exit markup is fixed inside TerminalPane. |
| Start and cascading menus, movable dialogs, two keyed game windows with minimize/restore, an assistant prioritizing unfocused blocked or finished agents (`kit.js`, `menu.js`, `dialog.js`, `mines.js`, `sol.js`, `clippy.js`). | React state, positioned DOM, pointer events, timers, Layout preferences and address-based focus suffice. These are in-window overlays. Keep game instances mounted while minimized. No native window manager, game API, shared cross-Plugin store or new slot per role is needed. |
| Run, installed harness launchers, End Task, tray, clock and startup sounds. | [World actions](../app/src/main/world-service.ts) support Tab creation with argv and explicit terminal kill. The convenience `tabNew` omits argv. Use platform-aware launch and discovery via a companion Plugin where needed. Herdr's shell probes and Run use POSIX commands. Keep ordinary close distinct from kill (D-157). Sound delivery faces the asset issue below. |
| Local SVGs, PNGs, TTFs and MP3s, plus imports shared across roles. | [Module server](../app/src/main/mods-service.ts) URLs work for fetch, but the [renderer policy](../app/src/renderer/index.html) blocks direct image, font and media use. Resolving against `import.meta.url` alone is insufficient. Layout entry query strings do not version relative imports. Plugins already use generation paths. Bundling or inlining works around some of this at the cost of live authoring. |
| Display Properties scales pixel art, frame metrics and the VGA terminal face together (`kit.js#fitLayout`). The saved Layout specifies 22.857 px, terminal padding and zero background opacity over black. | CSS handles UI scaling, gutters and a black surround. [Settings](../app/src/main/storage.ts) round and clamp font size. [TerminalManager](../app/src/renderer/src/terminal/terminal-manager.ts) supplies fonts at creation. [Live theme updates](../app/src/renderer/src/app/store.ts) support ANSI and selection but share UI background, foreground and accent with terminal background, text and cursor. There is no supported Layout-scoped live font or default-cell opacity control. Matching flat black alone does not prove transparency. |
| Layout commands, tab settle, restore on attention and a desktop with every Tab put away (`taskbar.js`, `dialog.js`, `herdr.d.ts`). | Local hidden IDs can imitate minimize. The initialized `settled` map has no corresponding selection/attention operation. [Keyboard capture](../app/src/renderer/src/app/Kernel.tsx) checks terminal/global bindings and can restore terminal input from the page body. Local listeners and Plugin commands do not supply a Layout binding context or a reliable desktop-only focus contract. |

**Windows probes, 2026-12-18.** Background Electron with a disposable app home and independently verified core, run `plug-layout-proof-mxsmtfe5-zpt0p`. In a temporary Layout subdirectory, fetch of a synthetic SVG returned 200. Direct image decode failed and blob decode succeeded. Image, FontFace and Audio requests emitted `img-src`, `font-src` and `media-src` violations (policy probes only). Import an entry re-exporting a sibling value of 1, edit only the sibling to 2, then import the entry with a new query. Fetch returned source containing 2 while the import still returned 1. This isolates Chromium module caching. No full showcase was run. Background `npm.cmd --prefix app run test:contract` passed (`plug-contract-mxsmt8ca-xh0j4`). The mod-surface, theme-bundle, terminal-theme-stream and worktree-boundary unit suites passed 16 tests.

#### Showcase acceptance checks

**Accepted (D-163).** Use one independently authored fixture with original artwork and sound, using supported APIs. Keep the existing single-file Layout working. The following checks settle only showcase scope under the linked [open questions](open-questions.md).

1. **Load and reload a folder (OQ-014).** Start with a nested helper and local SVG, PNG, font and sound. Reuse the Plugin generation mechanism for the entire Layout import graph. Provide usable asset URLs or a managed asset helper with cleanup. Preserve path containment and renderer protections. In packaged and development builds change only a leaf module, then only an asset. See each change without restarting. Reject a broken import, retain the working generation and recover on repair. Check disposal of old listeners, audio and URLs.
2. **Switch appearance on live surfaces (OQ-024).** Let a Layout suggest a Theme and independent terminal defaults without writing global preferences. Test user overrides, fractional font metrics after font readiness, failed font fallback, 1x/2x scaling, and a patterned backdrop visible behind default cells only. Preserve explicit cell colors, images, selection, scrollback, cursor alignment and PTY fit. Switching away, a failed reload and recovery must restore the correct appearance without replacing emulators.
3. **Route input by active view (OQ-019, OQ-030).** Scope commands to the active Layout and unregister on replacement. Test a rebindable shortcut delivered by Windows, popup Escape, editable dialogs, game focus and terminal selection. Minimize the last Tab without sending keys, resizing to zero, killing a terminal or changing the shared tree. Restore by taskbar, explicit navigation and agent attention. Test remote ID collisions and external close while hidden. Keep attention policy in mods. Expose a way to release terminal input ownership if current focus APIs fail the test.
4. **Prove replacement end to end (OQ-030).** Use alternate pane frames and custom ended/error presentation with kernel fallback. Exercise split, zoom, Run, an agent alert and two independent movable overlays at wide and narrow widths. Capture both, switch Layouts with output flowing and verify stable emulator IDs and zero-mod recovery. Publish the smallest reusable helpers demonstrated necessary by the fixture. Avoid depending on default Layout class names or private terminal DOM.

#### Showcase delivery

**Implemented (D-163).** [Authoring guide](../app/MODDING.md#desktop-layouts) and [Signal desk](../app/scripts/fixtures/showcase.js). The watched unit is the existing entry and same-named sibling directory. Relative imports and local assets share a generation. Fetch local assets into revocable object URLs. Only blob sources were added to font and media policy. Component cleanup owns resource disposal and scoped commands. Clear the Layout stylesheet on render failure or removal of the last Layout so it cannot restyle kernel recovery. A rejected import retains the working stylesheet. A single mounted Layout appearance hook supplies temporary theme, terminal ink, default backdrop opacity and live font metrics. [Explicit settings](storage-and-restore.md#kernel-storage) take priority. Unmounting TerminalPane releases input and retains its surface. Layout state uses qualified Tab keys, explicit navigation requests and agent status to restore it. Optional status rendering falls back to kernel markup on nullish results.

Run `node app/scripts/showcase.mjs` after build and repeat with `--portable` after portable packaging. The Windows fixture copies a system font into its disposable home. It tests nested and asset-only saves, revocation, audio decode, failed font fallback, broken import and repair, fractional reflow, transparency over dots, a rebound shortcut, hidden input, split, zoom, Run, editable tools and Escape, removal while hidden, an OSC agent alert, overrides and emulator continuity. It injects a retained-exit snapshot because core can remove short-lived Panes before paint. Collision tests use local and peer IDs. Windows runs on 2026-12-18 passed in development (`plug-showcase-mxsnqyod-yeans`) and portable (`plug-showcase-mxsnre59-6y9t9`), including independent pointer drags, render crash and repair, restored theme, stylesheet and command cleanup, output across replacement and 1280/560 px captures. Isolated contract, zero-mod recovery, Kitty (`plug-kitty-mxsnht5x-qnsdy`) and selection (`plug-selection-mxsnkjfy-mgxp5`) passed separately. The fixture uses Chromium key delivery on Windows. It cannot certify OS-reserved shortcuts.

## Plugin

### Editable desktop imports

**Accepted goal (D-179).** A Herdr user can bring over a layout with its dependent views, an individual plugin or a theme. Imported files belong to the user and remain editable with the source unavailable and Mod Compatibility disabled. Keep the importer optional and isolated under D-177.

**Layout preview (D-185).** Choose a folder or reuse a listed directory in **Preview or import**. Select a layout and choose **Preview layout**. The preview and importer use the same saved layout tree, dependency list, palette translation and view renderer. Preview runs trusted source packages from that directory, including required views and dialogs independent of the toolbar checkboxes. It creates no user packages and leaves the saved layout selection alone. Preview uses live terminals and allows real commands and file changes. **Exit preview** restores the previous shell. **Import to Plug** creates the editable files under the normal collision rules. The running preview still uses the source until closed.

**Experimental implementation.** In Mod Compatibility settings, choose a trusted desktop profile or mods directory and select an item. Imports go only to the active user profile (D-180). Verify it with a fresh plugin setting before writing. Reject unverified destinations, linked output directories and bundled folders. Imports use an imported- prefix and refuse existing output paths. Choose the generated Layout and enable its imported views there. Standalone plugins open from the default toolbar. Standalone themes appear in the theme picker. Return via Default layout.

Imported Layouts draw Plug's command palette for Search or run. The layout offers **Use imported theme** when a different theme is active. This explicitly changes the saved Plug theme. Layout appearance suggestions include separate terminal colors where supplied. Session Resume and the Tabs update check share a copy of the trusted kit in the generated plugin. The status scan executes its platform script. Hook changes require a separate action. If moving the plugin, update its generated resume-path.js. Existing imports keep their own code and receive no automatic fixes.

**Repeat imports (accepted, D-181).** Refuse the entire import if any destination exists, even when the files appear unchanged. Never merge, replace, rename or back up existing files automatically. The user or their external AI can back up and move the affected files outside the watched folders, verify the backup and retry. A layout can include a layout file, a companion plugin directory and a theme file. All applicable destinations must be clear.

The importer parses static JavaScript imports without running initializers. It emits per-placement module factories and local React controls and Plug host functions. A generated Layout renders the saved tree and core terminal panes. Its companion plugin owns the views and literal dialog dependencies in one self-contained package. A linked or inline theme becomes a separate token file. No new kernel contract or cross-package code imports are involved. Removing the generated files after switching back and disabling the plugin undoes the installation.

**Partial.** The generated controls still expose desktop method names. Check MIGRATION.md for unresolved dialogs and manual checks. Missing required placements and unsupported imports fail before publication. Dynamic commands, appearance and sizing options, shortcuts, external services and alternate layouts need further [verification](research/herdr-notes.md#editable-import-exercise). The stable contract remains open under OQ-030.

### Experimental mod compatibility

**Accepted (D-170).** Load trusted herdr-app desktop JavaScript directly from a user-selected mods directory. Start with the owner's multiagent-git package unchanged. Keep this opt-in experiment independent of native mod discovery and of [OQ-018](open-questions.md#oq-018--compatibility-with-herdrs-herdr-plugintoml-plugins) about TUI executables.

**Accepted (D-177).** Keep additional desktop mod translations inside Mod Compatibility. The [installed package audit](research/herdr-notes.md#installed-desktop-mod-audit) distinguishes missing imports, render failures and host interactions. Discovery does not guarantee a package can run independently.

**Prototype contract.** A disabled-by-default plugin exposes enabled packages as [workspace tools](experience.md#workspace-tools) under D-174. Each adapter owns its manifest, imports, presentation and disposal. The first translates herdr, gpui-kit and gpui-base calls to Plug services and browser controls. Expose the Space folder, current pane cwd and machine identity separately. Each plugin chooses which directory to use. Ignore the retired folder setting (D-184). Route remote operations through [the matching hc endpoint](research/herdr-notes.md#desktop-mod-host-translation). Reject a different core or unexpected machine. Report unsupported calls in the panel. Retire timers and handlers on replacement or unmount. Keep source and preferences separate from herdr-app.

**Acceptance.** Run the unmodified package against a disposable dirty repository. Inspect a changed file and its diff, stage and unstage, switch to Explorer and open text. Check narrow and wide layouts, source reload, bad imports and recovery. Preserve the workspace on failure. Record unimplemented features before considering broader support.

**Using the prototype.** Enable Mod Compatibility under Settings → Plugins. Choose **Add directory** and select the parent of `multiagent-git`. Enable **Explorer, Source Control and Obsidian** and open **Files & Git** at the top right or under **More tools**. Use the mod’s own toolbar to switch modes, expand or close it. The prototype uses Node.js on PATH for host file operations and requires Git. Only load trusted code. Saves and Git actions affect the selected directory. Use **Reload active herdr mod** in the command palette to remount the package. Optional polling compares the manifest and loaded JavaScript every five seconds.

**Panel ownership (D-176).** Render the guest directly in the unframed right dock. Suppress Chromium’s automatic frame on a plain panel root used for programmatic focus. Preserve guest styles and focus indicators on controls. A focused text field uses its existing border, including a border on the guest’s immediate wrapper. A frameless editor uses a one-pixel inset outline. Use the active theme’s accent for focus and carets, dim for placeholders and selection background for selected text. Pass through chrome, dim and all 16 ANSI colors. See [guest theme checks](research/herdr-notes.md#desktop-guest-theming). Keep error messages conditional and leave toolbar controls to the guest. The Layout retains its resize handle and toggles the dock from the selected tool button, including in More tools. [Files & Git checks](../app/scripts/mod-compat.mjs) in `mxt9xhpz-wrrc2` verified the panel root has no automatic outline at 680 px after resizing from 1280 px. Run `mxt9jy7f-6izga` verified the installed Files & Git toolbar at 1280 and 680 px, expansion, docking, Explorer, manual reload with a draft and closing through the guest. Run `mxt9jy7u-ue83b` checked headerless fixture tools, resizing and closing through the launcher.

**Discovery (D-172).** Add multiple local directories with the native folder picker. On add, settings open or Refresh, inspect immediate child directories with `mod.json` without executing guest code. List broken manifests and missing `main.js` with a reason. Discovery does not guarantee runtime support. New mods start disabled. Store enabled packages per directory, retain existing single-package selections on upgrade and allow unavailable packages to be disabled. Removing a directory forgets its selections and leaves files intact. Each enabled package has a separate tool keyed by its full path. Opening a tool mounts its package. Switching or closing disposes the previous instance. The adapter does not import herdr Layouts or assign helpers to overlay and background roles automatically.

**Toolbar verification (D-174, 2026-12-18).** [Files & Git](../app/scripts/mod-compat.mjs) run `mxt7n5rx-u81xm` exercised the installed package in the dock on a disposable repository. Expansion, docking, opening Explorer through the guest mode request, draft restoration after close, local and peer Git operations, disabling and re-enabling passed. See [toolbar overflow, shared focus divider and restore](experience.md#workspace-tools). This verifies Files & Git and fixture tools. Other packages can depend on unavailable herdr services.

**Verification (2026-12-18).** [Settings exercise](../app/scripts/mod-compat-settings.mjs) `mxt4zx7k-yuel6` passed at 1280 and 680 px with cancellation, duplicate paths, same-name packages across directories, switching, refresh, persistence and removal. Run `node app/scripts/mod-compat-settings.mjs` after building. Run `mxt4zvf6-p8448` repeated the installed Files & Git exercise locally and on the isolated peer. Both offscreen runs supplied picker results programmatically. Check the native window interactively on Windows.

**Reload (D-171).** Keep the current view until the replacement imports, initializes and produces its first render tree. If a load fails, show the error and retry on the next poll when watching, or after a manual Reload. Manual Reload during a background file check upgrades that check to a reload, even if no source changed. Keep the draft guard active until replacement. Disabling the plugin removes its tools and closes an active dock. The [isolated exercise](../app/scripts/mod-compat.mjs) held the manifest read open while requesting a manual reload. Run `mxt8nhs0-wdbl9` missed the draft warning before the fix. Run `mxt8o8j7-4vaul` showed the warning and restored the draft after closing the dock.

**Evidence (2026-12-18).** The [isolated exercise](../app/scripts/mod-compat.mjs) used a copy exported from the herdr-app configuration at a90e453. Its 54 JavaScript files required no source edits. Run `node app/scripts/mod-compat.mjs <absolute-mods-directory>` after building. The Windows run passed Space following, diff, stage and unstage checked against the Git index, history, Explorer text, 1280 and 680 px captures, a deliberately broken import in the disposable copy, reload recovery and scrolling to line 2,500. No kernel or Layout changes were needed.

**Editing.** Serialize saves to the same local destination within a plugin instance and check the session again before a queued save starts. Compare the original bytes before replacing a regular local file with a complete temporary sibling. Use an exclusive create for absent files. Reject links, mixed carriage-return text in the editor and truncated buffers. A changed file keeps the draft for comparison or deliberate reload. Manual and watched reloads pause for unsaved Files & Git documents. Keep drafts in plugin memory across tab switches and recheck against disk when the same document reopens. Save before disabling the plugin or closing Plug. The final local check and rename are separate operations. Replacement can change file metadata. The guest's remote read and write are also separate, so another writer can still race a save.

**Extended Windows exercise.** The same package passed Git comparison, review-note creation and preview, Find through a Plug command, local writes, disk conflict comparison and reload, draft recovery across a tab switch, Quick Open, CSV, PNG preview, a local Obsidian vault with Markdown preview and live updates, commit verification through Git and a merge conflict. The conflict exercise selected Keep theirs, marked the file resolved and checked the staged contents and empty unmerged index. A separate disposable Windows core connected as a peer passed staging, Explorer read and text save. The test uses the repository's session peer connector. Tests run on disposable copies with isolated core endpoints.

**Integration verification (D-171).** Both the archived package in development and a copy of the installed 55-file version in the Windows portable build passed the exercise, including retaining a working view through a broken import, automatic recovery, disable, terminal return and re-enable. Set `PLUG_COMPAT_EXE` to the absolute path of the packaged executable to repeat the portable check. The [installed version](research/herdr-notes.md#desktop-mod-host-translation) also exercised key-up binding and static HTML preview. The adapter supplies a script-disabled frame in the Tab. The native browser extension, interactive pages and browser annotations are outside this implementation.

**Markdown preview (2026-12-18).** The installed guest's `markdown.js` prepares front matter, image parts and line breaks, then delegates text chunks to GPUI `TextView.markdown`. The original line-by-line fallback missed list structure. The [compatibility renderer](../app/packages/default-bundle/mods/mod-compat/markdown.js) now tokenizes each changed chunk with Marked 18.4.2 (browser ESM and license in the plugin under D-149). React builds lists, headings, emphasis, inline and fenced code, quotes and tables. Treat raw HTML as text. Delegate link clicks to the guest. Never load remote images from Markdown tokens. The [isolated exercise](../app/scripts/mod-compat.mjs) in `mxt8m1ma-9fqir` verified nesting, indentation, code, tables, inert HTML and live replacement at 1280 and 680 px using an unmodified Files & Git copy and synthetic note.

**Desktop views (D-177).** Keep the right dock as the initial host while placement is experimental. The [plugin](../app/packages/default-bundle/mods/mod-compat/desktop.js) supplies current pane props, Space and terminal snapshots, task completion and selected Plug commands. View-specific storage is private to the package. Shared keys use the configured directory. A guest can open its own dialog or an enabled sibling in that directory. Close child sessions with the parent. Enable related helpers such as `new-menu` to use them from Tabs. Files & Git retains its built-in image and review fallbacks when its helper packages are disabled. An overlay, pane component or background service launched directly may have no meaningful content without its caller.

**Jira.** Choose the environment file inside the guest. The browser picker returns a session-local file reference. Reselect it after restarting Plug or reloading the plugin. The adapter forwards JSON requests through Plug’s HTTP host. It does not store the selected file contents in preferences. The [catalog exercise](../app/scripts/mod-compat-catalog.mjs) uses synthetic credentials and fixture responses. See [coverage and remaining gaps](research/herdr-notes.md#desktop-catalog-exercise).

**Limits and next check.** The [adapter](../app/packages/default-bundle/mods/mod-compat/herdr.js) implements a subset of the desktop JavaScript host. The loader recognizes line-oriented named, default and namespace imports of sibling JS files, declared exports and local export lists. It does not implement general ESM semantics. GPUI layout, scrolling, focus, icons and events use browser approximations. The guest folder chooser uses the same native directory picker as settings. The fallback review dialog offers copy. Delivery through the enabled Notes helper remains unverified. Markdown search-range highlighting and pixel-exact GPUI typography remain unsupported. Docking uses the [Layout’s right panel](experience.md#workspace-tools). The next transport check is to repeat the peer exercise over an isolated physical SSH target. Check external editor integration, clipboard operations, remaining Git workflows and full Obsidian rendering separately. Running host processes can finish after closing the tab. No other package or runtime is certified.

### Space row contributions

**Accepted (D-136).** Ship both structured badges and arbitrary plugin-rendered inline UI in the first release of this extension point. The Layout places contributions and supplies Space and Machine context. Plugins can use Layout styling for a badge or control their own content, styling and interactions. A plugin author must be able to use either path without editing a compatible Layout.

**Implemented.** Both paths use the existing panel lifecycle through [space.inline](../app/MODDING.md#space-row-contributions). The Layout passes a themed badge helper alongside Space context. A failing row panel reports through plugin diagnostics without filling each row with error text.

**Verification.** Mount both kinds together in the default Layout using independent plugins. Exercise narrow rows, keyboard focus, drag, rename, selection and close. Switch to a Layout without the placement, reload a failing contributor and disable it. Verify other contributions and terminals keep working. Document the public API and any remaining limits in the authoring guide. OQ-030 covers the broader contract.

### Jira pilot

**Accepted (D-137).** Bundle Jira disabled by default, including on upgrade for a user who has never enabled it. Plug controls the whole plugin. A plugin can organize a suite of features and owns their individual settings and lifetimes. Disabling the suite stops all features and preserves their preferences.

- Provide dedicated Jira settings with a shared Jira Cloud REST v3 connection (site URL, email and API token). Store the token through Plug's plugin secrets API. Only offer to reuse a blank token field when this profile has an entry for the saved account. Put **Ticket statuses** first among feature toggles. Turning it off removes badges and stops status refreshes independently of the suite.
- The manifest flag [enabledByDefault](../app/MODDING.md#optional-plugins) defaults to true. Explicit disable wins over an opt-in in `enabledPlugins`. Both the manager and automation use the same effective state.
- The [choice control audit](reviews/2026-12-18-choice-controls.md) tracks project prefix selection (F-03). Existing prefix matching remains in effect.
- **Accepted (D-148).** Match the first eligible ticket key in the Space name, then Tab names in order, case-insensitively. Respect configured project prefixes. Jira never inspects repositories, runs Git locally or remotely, or caches branch information. [Git reporting](experience.md#git-information-in-spaces-and-panes) is independent. Share Jira lookups across duplicate keys, update on name changes and refresh every 15 minutes by default. Offer 5, 15, 30 and 60 minutes.
- Match the herdr sidebar (D-143). Preserve [Space row height](experience.md#default-shell) when ticket statuses change (D-151). Keep the agent count beside the Space name and align compact status badges to the right edge, including on the selected Space. Use the raised surface, a 9.5 px label and a 112 px cap. Use the Theme's amber warning tone for in-progress categories, done for completed tickets and accent otherwise. Hover shows the key and summary, falling back to status. Clicking opens the HTTPS issue link without selecting the Space. Request only status and summary for matched issues. Exclude issue views, mentions and unrelated synchronization.
- In herdr, multiagent-jira/api-refresh.js publishes status data and multiagent-space-list/spaces.js repeats key matching to render it. Keep matching and Jira knowledge entirely inside the Plug plugin. Verify with synthetic Spaces and mock Jira responses, including rename, failed authentication, late responses and disable/re-enable.

### Plugin notifications

**Accepted (D-166).** Plugins declare named events and send them through the [normal delivery and sound controls](experience.md#notification-sounds). Subscribers receive terminal, plugin and automation notifications with their source. Isolate callback failures and retire listeners with their plugin generation. Check that two plugins can use the same event ID independently, disabling removes controls and listeners, and re-enabling restores preferences. See the [SDK example](../app/MODDING.md#plugin-notifications).

### Plugin settings pages

**Accepted (D-094, D-116).** The default Layout owns the plugin list and navigation to each available editor. A plugin can contribute either or both of the following:

- Declare `settings` fields for standard controls. Plug renders the fields and saves their values by plugin ID and field key. The plugin owns the labels, defaults, and how values affect its behavior.
- Supply a panel in the `settings.plugin` slot for a custom editor. The plugin owns how that editor validates and saves its values. It can use the same scoped `ctx.getSetting` and `ctx.setSetting` API or its own storage. Plug hosts the panel inside the existing error boundary and retires it with the plugin generation.

Clicking a gear shows only the selected plugin’s contributions. Only enabled plugins contributing controls show a gear. Opening settings leaves the plugin’s enabled state under the user’s control.

**Accepted (D-116).** Use the first line of a plugin description as its summary and show all paragraphs in the themed information dialog. Resolve optional read-only `plugin.info` panels by plugin ID through the existing panel lifecycle. Disabled plugins retain static information without running code. See [Settings](experience.md#settings).

Plugins build on a Layout (D-009). Allowed contributions include panels and tab views, modals/overlays, palette commands, key actions, settings pages, status items, terminal decorations, notifications/sounds and background services. The full shell and theme are separate mod kinds. This permission is not a claim that every surface has a v1 API.

Plugins are not limited to display. They may use any code, including (accepted, D-008):

- subprocesses and long-running processes (a plugin may be an entire client)
- HTTP clients, authentication (e.g., fetch Jira data), secrets handling
- rendering HTML
- taking annotations and sending them to an agent through herdr-core (plannotator-style)
- file access, herdr-core access, terminal read/send/status

**Accepted (D-048, D-049)** Plugins can activate independently of mounted panels, use local text files, HTTP and subprocesses, and control [detached windows](architecture.md#windows).

**Implemented (D-055)** Runtime imports and activation run independently of Layout startup. A change to watched file paths or contents gives the plugin a new directory URL generation. Repeated filesystem notifications and saves of identical content preserve the generation, including failed generations. Relative imports and assets within the package follow that generation, and unrelated plugins retain their instance and panel state. The loader serves current files to late requests, so generations are module cache identities. A failed import or activation and an invalid existing manifest or missing entry retain the last working instance. An explicit manifest `id` must be a nonblank string. Only an omitted `id` defaults to the package directory name. Removing the manifest, disabling the plugin, or changing to a different valid ID removes the prior instance. Attempts at a failed generation are suppressed until the package changes, is re-enabled or is deliberately retried.

**Accepted (D-056)** `activate(ctx)` can prepare candidate state while the previous instance is still live. Put exclusive work in `start(ctx)`, after the predecessor has been aborted and its cleanup has finished. The broker rejects new managed operations from retired contexts and removes their subscriptions. Cleanup can await draining work and close resources. Persist state while the instance is live. Failed or timed-out cleanup blocks the next start and produces a diagnostic. The outgoing mod can set `cleanupTimeoutMs` (default 5000). A later successful cleanup permits a deliberate retry or a new relevant edit. If `start` fails after takeover, its cleanup must succeed before Plug restarts the previous working revision once. `rollbackOnStartFailure: false` opts out. If the rollback fails, Plug leaves the service stopped and surfaces the error with a manual retry. Service delivery and retry idempotency belong to the mod.

**Implemented (D-055)** Palette entries and menus dispatch within their contributing owner. Keymaps accept `plugin:<encoded-owner>:<encoded-command>`, with each segment encoded using `encodeURIComponent`. Built-in actions have priority in unqualified bindings. A unique unqualified plugin command still works; duplicates produce an ambiguity report. Settings resolve a stored own field, explicit fallback, declaration default, then undefined, including during candidate activation. See [kernel storage](storage-and-restore.md#kernel-storage) for persistence.

**Implemented (D-055)** The SDK provides read-only access to initialized Ghostty surfaces by full terminal address. Reads describe the selected physical row range in the live grid, retained buffer or current viewport, with wrap metadata and local history only. Selection returns ownership and availability without moving focus, writing clipboard data or issuing core stream operations. The host also offers shell-free streaming subprocesses with lifecycle cleanup. The settings manager shows active and failed revisions and can retry one plugin. Lifecycle and scanner diagnostics are recorded in the app-home log. See [the guide](../app/MODDING.md) for contracts and examples.

**Accepted (D-154).** Plugins may use [Plug storage](storage-and-restore.md#kernel-storage) or manage their own. Explain preferences, JSON data and encrypted credentials in plugin creation guides.

## Theme

**Accepted (D-104).** Optional appearance tokens control the working indicator, shadow and backdrop colors, and native control color scheme. Themes that omit these tokens retain the default appearance.

A Theme applies to the Layout and is inherited by plugins by default (D-007). v1 uses JSON tokens and CSS custom properties (D-024, D-029); theme changes also reach live terminals without replacing their emulators (D-037). Override precedence, density/structure changes and whether the UI should optionally follow the terminal palette remain open (OQ-024). See [theme authoring](../app/MODDING.md#theme-mods) for current tokens.

## v1 package formats (D-029)

**Accepted (D-149).** Keep each plugin self-contained as a package. See [OQ-028](open-questions.md#oq-028--plugin-dependency-and-import-model) for shared code and runtime dependencies.

Paths are relative to either the [bundled directory](../app/packages/default-bundle) or the Plug app home:

| Kind | Path | Format |
|---|---|---|
| Layout | `layouts/<id>.js` | ESM default `createLayout(api)` export; optional `css`, `title`, `description` exports |
| Plugin | `mods/<id>/mod.json` + `main.js` | JSON manifest and ESM default contribution object (`activate`, `start`, `commands`, `palette`, `panels`, `menus`, `settings`) |
| Theme | `themes/<id>.json` | JSON tokens |

See [authoring examples](../app/MODDING.md) and the [plugin starter](../app/packages/mod-template). D-031 removed Quick Notes. The [default bundle](../app/packages/default-bundle/mods/) now includes plugins such as Git (D-084, D-138). Mods are portable drop-in files/folders that can be zipped to share (D-008, D-016); the broader archive/state-export and update rules are not settled (OQ-006, OQ-007). In the current loader a user mod with the same id overrides the bundled mod; the full naming, collision and enable-state policy remains open (OQ-029).

## Loading, live reload and errors

See [Architecture: runtime loading](architecture.md#runtime-loading-and-live-reload) and [recovery](architecture.md#recovery) for accepted reload and error behavior.

## Management UI

Apply the [bundled settings rule](architecture.md#bundled-settings) (D-093) to controls shipped by any bundled mod, including fields generated from a schema. User-authored mods may expose specialist controls.

**Accepted (D-088).** Appearance lists discovered Layouts and Themes. The folder button beside each selector opens the corresponding user directory. Adding or removing a layouts/*.js or themes/*.json file updates the choices live. Removing a user override reveals the bundled file with that ID. When a selection disappears, show the effective fallback (default Layout or dark Theme when available). Keep the saved ID so restoring the file restores that selection. Safe mode and error recovery still apply.

Only Plugins have enable/disable state. Ignore old Layout and Theme entries in disabledMods, including bare IDs, when building choices or loading files. Selecting a Layout or Theme must preserve disabled Plugins with matching IDs. Recovery can select the default Layout or open the folder. See [verification](research/plug-app-verification.md#appearance-file-discovery).

**Proposed (OQ-026).** Additional Plugin management actions, descriptions and per-file diagnostics remain open.

See [reference notes](research/herdr-notes.md) for herdr-app's declarative layouts, in-process UI API, shipped-file replacement and reload limitations. These are not Plug format or runtime requirements. Remaining decisions are in [open questions](open-questions.md#mods-and-experience).

### Feature settings for plugin suites

A plugin can offer multiple features under a single enable switch (D-138). The plugin declares its own feature settings and gates its contributions. A command with `enabledBySetting` is discoverable and callable while its plugin-owned boolean setting is true. Dynamic providers check the same setting before offering their own UI. Git retains the `git-worktrees` plugin ID so existing settings, overrides, shortcuts and automation keep working.

### Space menu contributions

**Accepted (D-084).** The Layout owns the popup, anchor, focus and built-in actions. Plugins own their optional actions, discovery, dialogs and effects. The default Layout supports static menus and asynchronous contributions. Dynamic providers can return nested `items` to use the Layout's [cascading menus](experience.md#context-menus) (D-139). Pass the clicked machine and Space key. Show the built-in items immediately and append results from each enabled provider independently. Ignore late results after dismissal, retargeting or retirement. An absent or disabled provider contributes nothing, including no error row. Disabling the owner also retires its open dialog.

The [Git information features](experience.md#git-information-in-spaces-and-panes) share reads within Git. The Layout supplies pane and Space context and keeps header controls usable. The Worktrees feature of the [Git plugin](../app/packages/default-bundle/mods/git-worktrees/menu.js) owns repository discovery, checkout selection, creation, recovery and Space reuse or launch. The Layout and runtime services must not name the provider or implement its workflow. See the [plugin guide](../app/MODDING.md#space-menu-actions) and [verification](research/plug-app-verification.md#worktree-plugin-boundary).

The local host API exposes `realpath` for absolute filesystem paths. The Git provider uses it for [local worktree removal checks](automation.md).
