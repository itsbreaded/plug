# Files & Git migration

> **Closed reference.** See [area 05](README.md#delivery-register) for current work. The comparison checklist below preserves the original acceptance cases.

**Accepted (D-210, spec 05).** Upgrade the existing optional imported-multiagent-git user plugin in place within its panel. Keep the Files & Git launcher, Explorer, Source Control and Obsidian navigation, toolbar order, menus, typography, icons, panel widths, drag handles, split previews, shortcuts and theme integration. The existing imported Plug copy is the visual baseline. Herdr desktop is a read-only workflow reference. Follow [editable imports](mods.md#editable-desktop-imports), D-207 and D-209. No kernel feature, automatic conversion, new default plugin or runtime package resolver.

## Migration and acceptance plan

The following library choices are proposed. Each row requires comparison against the original action on synthetic files in the same placement. Ship changes independently behind existing view boundaries. Keep the prior path available until the replacement passes.

| Order | Existing behavior and owner | Upgrade and observable checks |
|---|---|---|
| 1. Source | FileEditor owns open documents, draft, save, revert, disk comparison, encoding and focus. | Lazy Monaco inside the source rectangle only. Preserve find and selection, line jumps, zoom, wrap, undo, keyboard save, split preview, dirty marks and external modification warnings. Verify Unicode, BOM, LF, CRLF, mixed endings, read-only, binary and oversized files. Add syntax, folding, multicursor and word completion first. Test language workers and diagnostics separately with invalid JS, TS and JSON. |
| 2. Review | Source Control owns repository picker, change tree, status, history, commit notes, comparisons, staged and working patches. | Monaco inline and side-by-side diffs with word highlights and synchronized scroll. Retain selected line and hunk staging, unstage, discard and confirmations. Map actions to Git patch coordinates. Compare index and worktree bytes after insertions, deletions, renames and missing final newline. Keep binary handling. |
| 3. Conflicts | Git CLI owns index stages, branches, worktrees and repository operations, including fetch, commit and push. | Show base, ours, theirs and editable result with current, incoming and both choices. Test multiple conflicts, cancellation, failed commands and explicit save and stage in disposable repos. Preserve CLI errors and refresh history without resetting selection. |
| 4. Notes | Markdown, Obsidian and notes views own vaults, ticket matching, search, bookmarks, links and attachments. | Remark/GFM and rehype with sanitization, headings, lists, tables, tasks, footnotes, frontmatter, wiki links, nested embeds, callouts, Shiki, Mermaid and KaTeX. Preserve source/preview position and visible search. Test missing and cyclic embeds, malicious markup, theme switches, unfinished diagrams and background ticket loads on Space return. |
| 5. Media | Browser and image views own saved HTML preview, close command, image overlay and format detection. | Keep Chromium HTML isolated from Plug APIs. Test relative assets, blocked navigation, narrow resize and close. Use native decoding and Canvas for zoom, pan, transparency and safe SVG. Verify large files and broken images release resources. |
| 6. Tables | Table data and preview own delimited text parsing and source switching. | TanStack Table and Virtual for CSV/TSV sorting, filtering and resizing. Verify quoted delimiters, embedded newlines, empty cells and large data. Preview sorting must leave source order intact. |
| 7. Navigation | Explorer and Quick Open own roots, file operations, expansion, filter, bookmarks and selection. | Virtual React tree and worker fuzzy matching. Preserve directory picking, context menus, external open, keyboard navigation and scroll. Verify stale search cancellation, rename, create, delete and permission errors. Compare long-list latency and mounted row counts. |
| 8. Retirement | Plugin owns all three views, panel state, commands and lifecycle. | Replace remaining GPUI controls with native React per view. Remove unused helpers only after checking references across image and notes views. Test reload, disable, re-enable, missing assets, cleanup and rollback. |

## Cross-cutting checks

- Load local bundles on demand. No CDN, global shortcuts or application-wide CSS. Match the active palette including light and dark themes. Compare screenshots at 1280 and 680 px with an identical repository, checking clipping, focus, panel resizing and no terminal movement beyond the normal panel resize.
- Keep existing machine-aware file access. Key documents by machine and canonical path, selections by view. Test the same path on two peers, disconnect, switch during reads and return before and after completion. Background results must never overwrite drafts or take focus. Release models, workers, observers, URLs and listeners on eviction or unload.
- Record baseline and candidate startup, first open, warm return and memory after repeated switches. Check typing latency and terminal input while loading. Reject regressions in editing, Git correctness or terminal stability.
- Stage a self-contained candidate outside watched folders. Keep the existing ID for test placement. Before replacing any user files, check for changed inputs, preserve customizations and retain a restorable original. Roll back by restoring the original directory with Plug closed. Never run two copies with the same ID. Track staging separately from installation.

## First editor slice

**In progress, 2026-12-19.** The former optional/files-git/ editor source (retired by D-212, see [bundled plugin](../app/packages/default-bundle/mods/files-git/)) targets the existing standalone import. The checkout contains only the replacement and its build and test code. The local build copies the supplied mod and replaces its single Editor factory registration in that copy. All other input controls stay intact. It packages Monaco, the editor worker, CSS, icons and notices locally. The original textarea remains available for mixed line endings or an engine load failure. A changed registration or an existing output directory stops staging.

From the checkout root with a trusted copy of the standalone import, run:

```powershell
$original = "$HOME/.config/plug/mods/imported-multiagent-git"
npm.cmd --prefix optional/files-git ci
node --test optional/files-git/stage.test.mjs
npm.cmd --prefix app run build
node optional/files-git/check.mjs $original
```

For a separate candidate, run `node optional/files-git/stage.mjs $original .dsh-files-git-candidate` with a fresh destination. Staging neither enables nor installs the candidate.

Windows checkout verification in isolated Electron run `plug-files-git-mxu218zi-fr9hr` used a disposable core and local Git repository. Opened Files & Git from Search, switched to Explorer and confirmed deferred engine loading. Inspected JavaScript highlighting at 1280 and 680 px. Typed into the editor, undid, redid, saved with Ctrl+S, compared exact text including Unicode, BOM and CRLF, then opened the existing Find bar with Ctrl+F. The two fixture tests cover staging refusals and the mixed-ending routing decision. The app build and kernel contract passed. No live profile changes.

Next check dirty drafts and selection across Space and file changes, including the same path on separate machines. Editor undo history currently belongs to a mounted Monaco model and can be lost on remount. Check light themes, fallback loading, close and reload, file limits, Find navigation, split previews, language coverage and performance before rollout. Language diagnostics and stages 2 through 8 remain pending.
