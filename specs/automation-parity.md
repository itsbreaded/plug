# Automation parity tracker

> **Closed reference.** See the [single product spec](README.md#delivery-register) for current requirements, evidence and remaining work. Keep this snapshot for historical links.

[Subagent delegation](subagents.md#launch-and-coordination) uses stock hc outside this operation inventory. Verify it under spec 14 separately from pane-based `agent.start`.

Baseline: 102 operations from `src/api/schema.rs` (`define_operations!`) at Herdr revision `fc0f99a5c54e40e60270c4f91c20ebaef03bb924`. See [reference notes](research/herdr-notes.md#external-automation-inventory) and the [automation spec](automation.md). This baseline is the Herdr workspace-manager API. Installed herdr-core `hc` supplies a separate set of primitives.

Each row covers one reference operation. A candidate path is provisional. **Pending** means no Plug automation behavior has been verified for that operation. Update the row with the shipped method or documented delegation and actual test evidence when verified. Record partial variants and owner-approved exceptions with a decision link. The check column identifies the behavior each row must establish. Packaged evidence is in the [verification record](research/plug-app-verification.md#packaged-automation-increment).

D-084 [provider lifecycle](research/plug-app-verification.md#worktree-plugin-boundary) was verified for all four named worktree methods. Disabling the plugin removes its Space contributions and makes the methods unavailable. Offline help retains their contracts.

Plug's Git provider also advertises `worktree.prepare` for branch validation and preview and `worktree.resolve` for fresh, read-only checkout verification in the [Space row menu](space-actions.md#space-row-menu).

The [cleanup audit](reviews/2026-12-17-cleanup.md) records the close and rename regression checks below. Earlier retry tests refer to the [automation review](reviews/2026-12-17-automation.md#resolution-log).

| Herdr operation | Candidate Plug handler or provider | Status | Observable check to record |
|---|---|---|---|
| `ping` | Broker and operating context | Verified | hello negotiation, schema and isolated health on the D-072 Windows transport; snapshot freshness and view |
| `server.stop` | Herdr infrastructure | Approved exception (D-064) | verify no shared-core lifecycle or credential effects |
| `server.live_handoff` | Herdr infrastructure | Approved exception (D-064) | verify no shared-core lifecycle or credential effects |
| `server.reload_config` | Existing reload handlers | Implemented · acceptance pending | edit fixture settings and observe reload in the isolated app |
| `server.ssh_agent.register` | Herdr infrastructure | Approved exception (D-064) | verify no shared-core lifecycle or credential effects |
| `server.agent_manifests` | Harness provider (D-065) | Pending | fixture manifests, report precedence, stable session identity, replaced sessions and isolated hook directories |
| `server.reload_agent_manifests` | Harness provider (D-065) | Pending | fixture manifests, report precedence, stable session identity, replaced sessions and isolated hook directories |
| `notification.show` | Presentation providers | Partial · in-app toast | observe visible result and provider-unavailable paths |
| `product_announcement.dismiss` | Presentation providers | Pending | observe visible result and provider-unavailable paths |
| `release_notes.dismiss` | Presentation providers | Pending | observe visible result and provider-unavailable paths |
| `command.invoke` | Mod command registry | Verified qualified invocation, validation and retirement | qualified resolution, schema validation and reload during invocation |
| `client.window_title.set` | Presentation providers | Implemented · acceptance pending | observe visible result and provider-unavailable paths |
| `client.window_title.clear` | Presentation providers | Implemented · acceptance pending | observe visible result and provider-unavailable paths |
| `client_shell.surface.set` | Presentation providers | Pending | observe visible result and provider-unavailable paths |
| `session.snapshot` | Broker and operating context | Partial · local selection and shared structure verified | hello negotiation, schema and isolated health; snapshot freshness and view |
| `workspace.create` | WorldService and shared document | Verified | isolated CLI, desktop propagation, background focus, stale targets and conflicting edits. [Caller directory scope](../app/tests/automation-dispatch.test.ts) |
| `workspace.list` | WorldService and shared document | Verified | isolated CLI, desktop propagation, background focus, stale targets and conflicting edits |
| `workspace.get` | WorldService and shared document | Verified via CLI | isolated CLI, desktop propagation, background focus, stale targets and conflicting edits |
| `workspace.focus` | Local focus handlers | Verified via CLI | verify selected IDs, viewport and independent desktop selection |
| `workspace.rename` | WorldService and shared document | Verified via CLI and overlapping poll test (F-05) | isolated CLI, desktop propagation, background focus, stale targets and conflicting edits |
| `workspace.move` | Existing `WorldService.actionSpaceMove` (D-060) | CLI and overlapping poll passed (F-05), desktop round-trip pending | observe single-Space CLI and desktop round-trip, including terminal bindings and uninterpreted fields |
| `workspace.move_block` | Shared Space ordering (OQ-040) | Pending | verify block order, unaffected Spaces, machine scope and desktop round-trip independently |
| `workspace.report_metadata` | Ordering, movement and metadata (OQ-040) | Pending | observe desktop round-trip and unchanged terminal identity or record capability gap |
| `workspace.close` | WorldService and shared document | Verified via retry tests and pruned CLI close (F-02) | assert zero terminal kills after a move or change to descendant bindings during retry |
| `worktree.list` | Git provider | Local and packaged remote CLI verified | disposable repository, explicit machine-scoped lookup and [Worktrees availability](mods.md#feature-settings-for-plugin-suites) |
| `worktree.create` | Git provider | Local and packaged remote CLI verified | normalized destination, branch creation, post-add recovery and disconnected refusal |
| `worktree.open` | Git provider and Space menu | Remote Space menu and packaged remote CLI verified | revalidate the selected checkout, reuse a matching Space from the menu and refuse stale or disconnected targets |
| `worktree.remove` | Git provider | Verified locally · remote removal disabled | refuse dirty or active checkouts, including Windows junction aliases to the checkout and descendants |
| `tab.create` | WorldService and shared document | Verified | isolated CLI, desktop propagation, background focus, stale targets and conflicting edits. [Caller directory scope](../app/tests/automation-dispatch.test.ts) |
| `tab.list` | WorldService and shared document | Verified | isolated CLI, desktop propagation, background focus, stale targets and conflicting edits |
| `tab.get` | WorldService and shared document | Verified via CLI | isolated CLI, desktop propagation, background focus, stale targets and conflicting edits |
| `tab.focus` | Local focus handlers | Verified via CLI | verify selected IDs, viewport and independent desktop selection |
| `tab.rename` | WorldService and shared document | Verified via CLI, missing Tab and overlapping poll tests (F-04, F-05) | isolated CLI, desktop propagation, background focus, stale targets and conflicting edits |
| `tab.move` | Shared Tab ordering (OQ-040) | Pending | observe same-Space Tab ordering in both clients and unchanged terminal bindings |
| `tab.close` | WorldService and shared document | Verified via retry tests and pruned CLI close (F-02) | assert zero terminal kills after a move or change to descendant bindings during retry |
| `agent.list` | Harness provider (D-065) | Partial · OSC 7501 report verified | fixture manifests, report precedence, stable session identity, replaced sessions and isolated hook directories |
| `agent.get` | Harness provider (D-065) | Partial · observed OSC 7501 report only | fixture manifests, report precedence, stable session identity, replaced sessions and isolated hook directories |
| `agent.read` | Harness provider (D-065) | Partial · OSC 7501 only | fixture manifests, report precedence, stable session identity, replaced sessions and isolated hook directories |
| `agent.explain` | Harness provider (D-065) | Partial · OSC 7501 only | fixture manifests, report precedence, stable session identity, replaced sessions and isolated hook directories |
| `agent.send_keys` | Harness provider (D-065) | Unavailable on stock core | F-01 verifies zero writes with a same-address replacement and preserves explicit Pane keys |
| `agent.rename` | Harness provider (D-065) | Pending | fixture manifests, report precedence, stable session identity, replaced sessions and isolated hook directories |
| `agent.view.set` | Harness provider (D-065) | Pending | fixture manifests, report precedence, stable session identity, replaced sessions and isolated hook directories |
| `agent.view.clear` | Harness provider (D-065) | Pending | fixture manifests, report precedence, stable session identity, replaced sessions and isolated hook directories |
| `agent.focus` | Harness provider (D-065) | Partial · OSC 7501 only | fixture manifests, report precedence, stable session identity, replaced sessions and isolated hook directories |
| `agent.start` | Harness provider (D-065) | Pending | fixture manifests, report precedence, stable session identity, replaced sessions and isolated hook directories |
| `agent.prompt` | Harness provider (D-065) | Unavailable on stock core (D-067) | [Prompt evidence](research/plug-app-verification.md#harness-aware-prompt-delivery) verifies fixture bytes, refusal and native Codex submission limits |
| `agent.wait` | Harness provider (D-065) | Pending | fixture manifests, report precedence, stable session identity, replaced sessions and isolated hook directories |
| `pane.split` | WorldService and shared document | Verified · F-02 fault tests | test background focus, no launch on stale lookup, and reported launch and cleanup when a binding changes after the program runs |
| `pane.swap` | Local arrangement handlers | Verified as local-only including mod API (cleanup F-03) | observe effective geometry, atomic apply, unchanged shared document and unavailable cross-Tab variants |
| `pane.move` | Local arrangement handlers | Verified for local same-Tab moves; cross-Tab gap | observe effective geometry, atomic apply, unchanged shared document and unavailable cross-Tab variants |
| `pane.zoom` | Local arrangement handlers | Verified via CLI | observe effective geometry, atomic apply, unchanged shared document and unavailable cross-Tab variants |
| `pane.layout` | Local arrangement handlers | Verified via CLI | observe effective geometry, atomic apply, unchanged shared document and unavailable cross-Tab variants |
| `pane.process_info` | Core terminal facts and surface capabilities | Pending | verify available facts, missing process details and editor support |
| `layout.export` | Local arrangement handlers | Verified | observe effective geometry, atomic apply, unchanged shared document and unavailable cross-Tab variants |
| `layout.apply` | Local arrangement handlers | Verified | observe effective geometry, atomic apply, unchanged shared document and unavailable cross-Tab variants |
| `layout.set_split_ratio` | Local arrangement handlers | Verified | observe effective geometry, atomic apply, unchanged shared document and unavailable cross-Tab variants |
| `pane.neighbor` | Local arrangement handlers | Verified for mounted geometry | observe effective geometry, atomic apply, unchanged shared document and unavailable cross-Tab variants |
| `pane.edges` | Local arrangement handlers | Verified for mounted geometry | observe effective geometry, atomic apply, unchanged shared document and unavailable cross-Tab variants |
| `pane.focus_direction` | Local arrangement handlers | Verified for mounted geometry | observe effective geometry, atomic apply, unchanged shared document and unavailable cross-Tab variants |
| `pane.resize` | Local arrangement handlers | Verified as local-only | observe effective geometry, atomic apply, unchanged shared document and unavailable cross-Tab variants |
| `pane.scroll` | Terminal surface | Implemented · acceptance pending | observe viewport and selection without incidental focus or clipboard changes |
| `pane.clear` | Terminal surface | Pending | observe viewport and selection without incidental focus or clipboard changes |
| `pane.edit_scrollback` | Terminal surface | Pending | observe viewport and selection without incidental focus or clipboard changes |
| `pane.selection.read` | Terminal surface | Implemented · acceptance pending | observe viewport and selection without incidental focus or clipboard changes |
| `pane.copy_motion` | Terminal surface | Pending | observe viewport and selection without incidental focus or clipboard changes |
| `pane.copy_search` | Terminal surface | Pending | observe viewport and selection without incidental focus or clipboard changes |
| `pane.list` | WorldService and shared document | Verified via CLI | isolated CLI, desktop propagation, background focus, stale targets and conflicting edits |
| `pane.current` | WorldService and shared document | Verified | isolated CLI, desktop propagation, background focus, stale targets and conflicting edits |
| `pane.get` | WorldService and shared document | Verified via CLI | isolated CLI, desktop propagation, background focus, stale targets and conflicting edits |
| `pane.focus` | Local focus handlers | Verified | verify selected IDs, viewport and independent desktop selection |
| `pane.input.set` | Core terminal facts and surface capabilities | Pending | verify available facts, missing process details and editor support |
| `pane.link.activate` | Terminal surface | Pending | observe viewport and selection without incidental focus or clipboard changes |
| `pane.link.resolve` | Terminal surface | Pending | observe viewport and selection without incidental focus or clipboard changes |
| `pane.rename` | Ordering, movement and metadata (OQ-040) | Pending | observe desktop round-trip and unchanged terminal identity or record capability gap |
| `pane.send_text` | Terminal I/O | Verified for single-line literal text on a writable stream · unmounted gap | F-02 verifies CR/LF refusal and explicit raw submission against a line-reading PTY |
| `pane.send_keys` | Terminal I/O | Verified | capture exact bytes in an isolated PTY and distinguish visible text from core history |
| `pane.send_input` | Terminal I/O | Verified on writable stream · unmounted gap | capture exact bytes in an isolated PTY and distinguish visible text from core history |
| `pane.read` | Terminal I/O | Verified for core and visible sources | capture exact bytes in an isolated PTY and distinguish visible text from core history |
| `pane.report_agent` | Harness provider (D-065) | Pending | fixture manifests, report precedence, stable session identity, replaced sessions and isolated hook directories |
| `pane.report_agent_session` | Harness provider (D-065) | Pending | fixture manifests, report precedence, stable session identity, replaced sessions and isolated hook directories |
| `pane.report_metadata` | Ordering, movement and metadata (OQ-040) | Pending | observe desktop round-trip and unchanged terminal identity or record capability gap |
| `pane.clear_agent_authority` | Harness provider (D-065) | Pending | fixture manifests, report precedence, stable session identity, replaced sessions and isolated hook directories |
| `pane.release_agent` | Harness provider (D-065) | Pending | fixture manifests, report precedence, stable session identity, replaced sessions and isolated hook directories |
| `pane.close` | WorldService and shared document | Verified · F-01 retry tests | assert zero terminal kills when the original pane moves, disappears or is rebound during retry |
| `popup.close` | Presentation providers | Implemented · acceptance pending | observe visible result and provider-unavailable paths |
| `events.subscribe` | Event and wait broker | Partial · structure and sequence verified | test snapshot boundary, external edit, overflow, output registration race and cancellation |
| `events.wait` | Event and wait broker | Verified for initial-state presence; future matching and cancellation unit-tested | test snapshot boundary, external edit, overflow, output registration race and cancellation |
| `pane.wait_for_output` | Event and wait broker | Partial · core wait verified | test snapshot boundary, external edit, overflow, output registration race and cancellation |
| `integration.list` | Harness provider (D-065) | Partial · [five Windows startup integrations and manual fallback](research/plug-app-verification.md#startup-guidance) | fixture manifests, report precedence, stable session identity, replaced sessions and isolated hook directories |
| `integration.install` | Harness provider (D-065) | Pending | fixture manifests, report precedence, stable session identity, replaced sessions and isolated hook directories |
| `integration.uninstall` | Harness provider (D-065) | Pending | fixture manifests, report precedence, stable session identity, replaced sessions and isolated hook directories |
| `plugin.link` | Mod catalog and diagnostics | Pending | enable/disable and inspect fixtures; test reversible registration and source preservation |
| `plugin.list` | Mod catalog and diagnostics | Implemented · acceptance pending | enable/disable and inspect fixtures; test reversible registration and source preservation |
| `plugin.unlink` | Mod catalog and diagnostics | Pending | enable/disable and inspect fixtures; test reversible registration and source preservation |
| `plugin.enable` | Mod catalog and diagnostics | Implemented · acceptance pending | enable/disable and inspect fixtures; test reversible registration and source preservation |
| `plugin.disable` | Mod catalog and diagnostics | Verified | enable/disable and inspect fixtures; test reversible registration and source preservation |
| `plugin.action.list` | Mod command registry | Implemented · equivalent command discovery verified | qualified resolution, schema validation and reload during invocation |
| `plugin.action.invoke` | Mod command registry | Implemented · equivalent command invocation verified | qualified resolution, schema validation and reload during invocation |
| `plugin.log.list` | Mod catalog and diagnostics | Partial · metadata only | enable/disable and inspect fixtures; test reversible registration and source preservation |
| `plugin.pane.open` | Layout plugin slots | Partial · overlay equivalent | verify open, focus, close and retirement with an isolated Layout |
| `plugin.pane.focus` | Layout plugin slots | Partial · overlay equivalent | verify open, focus, close and retirement with an isolated Layout |
| `plugin.pane.close` | Layout plugin slots | Partial · overlay equivalent | verify open, focus, close and retirement with an isolated Layout |
