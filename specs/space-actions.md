# Space creation and sidebar actions

> **Closed reference.** See the [single product spec](README.md#delivery-register) for current requirements, evidence and remaining work. Keep this snapshot for historical links.

**Accepted scope · D-070.** See the [delivery register](roadmap.md#delivery-register) for progress. Both sidebar plus buttons create a Space immediately. New Spaces, Tabs and split Panes follow the source directory under D-130. The bundled Layout provides the Space context menu. See [reference evidence](research/herdr-notes.md#space-creation-and-sidebar-evidence) and [OQ-023](open-questions.md#oq-023--space-working-directory-policy) for the remaining settings questions.

The [choice control audit](reviews/2026-12-18-choice-controls.md) tracks explicit folder and worktree branch selection (F-01 and F-02). The following creation defaults still apply.

## Creation targets

A new Space is a sibling with its own Tab, Pane and terminal. It inherits a location, never the source terminal, its command, name, history or layout. Launch the normal shell. Do not show the existing New Space form or a folder picker on ordinary clicks. Leave the name unset for the normal folder-derived label. Select the created Space, Tab and Pane on success. Respect a newer selection made while creation was pending.

| Action without an explicit directory | Destination machine | Directory in order of preference |
|---|---|---|
| Spaces header +, New Space shortcut, palette or empty state | Focused Space's machine, local when none | Focused Pane's terminal directory, then its Space folder, then destination home |
| Machine row +, including the local row | Clicked machine | Focused Pane's terminal directory and Space folder only if on that machine, then destination home |
| New Tab | Target Space's machine | Focused Pane of that Space's selected Tab, then its resolved Space folder, then destination home |
| Split right or down | Machine of the Pane being split | That Pane's terminal directory, then its Space folder on the same machine, then destination home |

The machine plus must not toggle collapse or select a different source before resolving the click. A machine mismatch goes straight to destination home even if another Space on that machine was previously active. Do not silently switch to local on connection failure. Preserve explicit folder creation and [automation targeting and focus](automation.md#targeting-and-state). A script without a source must not acquire an unrelated GUI selection.

## Directory resolution

**D-130.** On each world refresh derive the visible Space folder from the first Tab's root terminal on that machine. Use the first leaf in the shared tree because the desktop document has no separate root Pane ID. Closing it promotes the next leaf. Focus and local view changes alone leave the folder and custom name alone. Preserve the saved folder as fallback. Use live foreground, last known cwd and launch folder in that order for core terminals. The TUI uses reported or process cwd for identity and can follow a foreground group on Unix (herdr src/workspace.rs resolved_identity_cwd_from, src/workspace/tab.rs promoted_root_if_needed and src/app/creation.rs). Plug uses core observations and cannot distinguish every shell from a foreground child.

Verification on 2026-12-17 used an isolated core and Plug window. After an interactive Windows PowerShell cd into a path containing a space, the Space folder updated and fresh right and down splits, a Tab and a Space all launched there. A Node process changing cwd also passed. A noninteractive PowerShell Set-Location followed by sleep did not publish a process directory change. The core PowerShell hook synchronizes it at the next prompt. See [refresh and root replacement tests](../app/tests/space-directory.test.ts).

1. Capture the intended machine, Space, Tab, Pane and qualified terminal address at invocation. Resolve the actual source after local moves. Recheck the binding before launch. A vanished or replaced target is an error, distinct from a terminal with no directory report.
2. An explicit folder, including a worktree path or CLI cwd, wins. Otherwise use fresh stock core terminal facts. Prefer nonempty `foreground.cwd`, then last known cwd, then terminal `cwd` (launch folder). Use `terminal.get` when the snapshot cannot establish current facts. Do not infer paths from visible prompt text, labels, titles or the Git root. Never look up remote or WSL PIDs on the Windows host.
3. Apply the action-specific fallbacks above. Local home means the user's home. For a remote home omit cwd and let the destination core choose. Preserve destination path syntax, spaces, Unicode and roots including `C:\`, UNC shares and `/`. Keep the Space's saved folder separate from changing live cwd. Record the effective initial directory returned by core when known.
4. If a nonempty inherited directory has definitively failed before the program started because the path is unusable, retry once at destination home. Preserve the structured core error so this case is distinguishable. Never retry an explicit directory, ambiguous launch, lost acknowledgement, connection failure or document conflict as a new launch. Surface failures and reuse [creation and compensation rules](automation.md#shared-structure-and-local-presentation).

## Space row menu

**Accepted (D-144).** The context menu is the only Close control on a Space row. Reserve no width for an inline close button, including on selection, hover or focus.

Right-click targets the **clicked** machine and Space ID without selecting it, starting a drag or sending input to a terminal. Anchor the menu at the pointer inside the window. Support the keyboard context menu on a focused row, arrow navigation, Enter, Escape and outside dismissal. Revalidate the target after async work. Never redirect a stale action to the active Space. Follow the bundled Layout's existing overlay, theme and focus conventions.

**Implementation.** The bundled Layout uses its Tab and Pane popup handling for the Space menu. Opening and dismissing the menu preserves Space, Tab and Pane selection. Keyboard dismissal returns focus to the invoking row if it still exists. See [isolated Windows verification](research/plug-app-verification.md#sidebar-and-notifications-2026-12-17).

| Order | Action | Behavior |
|---|---|---|
| 1 | Rename | Reuse the rename editor on the target. Trim input. Clearing a custom name restores the automatic label. Escape cancels. |
| 2 | Color → | Show labeled swatches in desktop order, Cyan, Yellow, Blue, Magenta, Green, Red. Mark the current choice, update the row immediately and persist across restart. Keep the selected, working and error indicators legible. |
| 3 | Close | Separate visually. Confirm the named target and that its terminals will end. Reuse the shared Space close operation. Preserve unrelated selection. Never remove a checkout, branch or files. |
| 4 | New worktree | For a Git checkout, ask for a branch, show the destination and create the checkout before opening it as a Space. |
| 5 | Open worktree | For a Git checkout, search existing checkouts by branch or path and select or open the chosen one. |

Open immediately with Rename, Color and Close (D-082). With the Git plugin and its Worktrees feature enabled, append its actions or an unavailable status after discovery without moving existing actions, shifting focus or repainting the menu at a different anchor. Allow scrolling when there is limited room below the menu. Hide worktree entries for confirmed non-repositories. Discard late results after dismissal or retargeting. Do not add Remove worktree to this menu.

**Implementation.** The existing Space mark uses a Plug-local ANSI hue index keyed by machine and Space ID. Color opens a [cascading submenu](experience.md#context-menus) beside the parent menu. Choose a swatch directly from the compact submenu. Swatches show the active theme colors without fixed color names. The command palette exposes **New space in folder** separately.

## Worktree behavior

The Worktrees switch controls menu and command availability independently of [repository and branch reporting](experience.md#git-information-in-spaces-and-panes).

The [Git plugin](mods.md#space-menu-contributions) owns both actions and dialogs. Worktrees is on by default. Turn it off in Git settings to hide its Space menu actions and disable its commands while keeping the Git plugin active. Disabling Git turns off all its features. Resolve the clicked Space's first terminal with a live directory in Tab and Pane order, falling back to the stored Space folder. This follows desktop repository discovery even when a different Pane is focused. Resolve the checkout root, main checkout and worktree list on the target machine. Include linked checkouts. Remote operations use stock core `machine.exec` with argument arrays (D-078). A disconnected machine or a core without remote exec reports the limitation through the existing Git menu status. Never run local Git on a remote path.

- **New** validates the branch using Git. Use an existing local branch if available, otherwise create it from the clicked checkout's HEAD. Preserve the intended branch across preview and confirmation. Before using an existing branch, verify its exact local ref. A same-name tag cannot replace a deleted branch. Check the resulting checkout's branch before opening. Follow the desktop destination convention of a configured worktree root, main repository name and safe branch slug. Normalize Windows separators and dot components before preview and creation. Treat collisions and already checked-out branches as recoverable errors. Never force, overwrite, reset, or silently pick another branch. Pass argument arrays. Keep paths under the destination root.
- **Open** lists the primary and linked checkouts with branch or detached HEAD and path. After selection, verify the chosen root and its Git common directory against the source repository and refresh the registered list on the destination machine. Recheck the source Space after that lookup. Match only Spaces on the destination machine using canonical path boundaries, destination case rules and the deepest matching checkout. Focus an existing match instead of creating a duplicate. Otherwise create one unnamed Space with the verified checkout path as its explicit directory.
- If Git add succeeds but verification or Space creation fails, preserve the destination and offer read-only revalidation before Open. An uncertain add outcome uses the same recovery path. Do not repeat the Git mutation or delete the checkout. Keep the original Space intact.

**Implementation.** Use `~/.plug/worktrees` on the destination unless Git's `plug.worktreeRoot` setting supplies an absolute root. Git resolves the setting and home directory on the destination machine. Plug leaves herdr-app settings alone.

## Implementation and verification

- Route the default Layout's plus buttons, palette, shortcuts and SDK through consistent source resolution. Keep terminal facts and shared mutations in existing services. Keep menu, colors and Git policy in bundled mods. Preserve [shared and local state boundaries](herdr-core.md#sharing-with-herdr-app-desktop). Do not patch core or edit the reference repositories.
- Test two machines with colliding IDs and multiple Spaces, Tabs and Panes with different initial and live folders. Change directory after launch. Verify the actual child cwd for both plus buttons, New Tab and each split direction, including an unfocused target. Cover no selection, missing foreground, explicit path, deleted inherited path, offline machine, changed binding, delayed focus, root paths and a lost acknowledgement. Count launches and document writes.
- On an inactive Space test every menu action, cancellation, stale target, keyboard operation, menu placement near edges, drag reorder, color persistence, provider disabled and non-Git cases. Verify closing ends only the intended terminals and leaves Git and files intact.
- In disposable repositories test nested source directories, existing and new branches, slashes in branch names, duplicate paths, linked and detached checkouts, an already open Space, and Git success followed by launch failure. Demonstrate remote operation or explicitly record the unsupported capability.
- Run unit tests, typecheck, build, kernel boundary contract and isolated in-app checks with a disposable home and independently verified core endpoint. Capture full and narrow screenshots. Update evidence and remaining gaps. Never drive the owner's live terminals.
