# Spec review — Choosing values across Plug — 2026-12-18

- **Reviewer:** Codex
- **Commit reviewed:** d7ab10a
- **Scope:** Application of [D-173](../experience.md#choosing-values) to the default and minimal Layouts, bundled Plugins and recovery UI. Paths below start at `app/`, with `layouts/` and `mods/` relative to `packages/default-bundle/`.

## Summary

Two workflows can send the wrong intent to a machine or repository. Two settings workflows make users reconstruct choices Plug already knows in part. No blockers. These are confirmed source paths with high confidence. The suggested controls are proposals. This review did not exercise the UI, external mods, guest-authored forms, terminal programs or CLI arguments.

## Checks performed

- [x] Compared D-070, D-089, D-130, D-142, D-148 and D-172 with the application-wide rule.
- [x] Checked the Settings, Space creation and worktree contracts, including OQ-020 and OQ-023.
- [x] Traced rendered inputs, generated settings fields and command entry points through their consumers. Kept UI in Layouts and Plugins.
- [x] Distinguished local source evidence from proposed behavior. No external reference claims.
- [x] Checked scope, test coverage, source locations, delivery links and remaining gaps.

## Findings

### F-01 — A folder can follow the user to a different machine

- **Severity:** Major
- **Where:** `layouts/default.js:2140,3183–3228,3595`, `src/renderer/src/app/api.tsx:277–290`, `packages/plug-sdk/src/index.ts:248`.
- **Finding:** **New space in folder** requires typing an explicit directory. Switching Machine keeps that path even when it belongs to the previous host.
- **Evidence:** Enter a local path and select a peer. The selector only updates the machine. Submission forwards the old folder unchanged. The same-machine check protects inherited context only. The native picker currently belongs to PluginHost.
- **Proposed resolution:** Choose the machine first. Offer the native picker through the Layout API for local folders and an explicit reset to inherited behavior. Invalidate previous paths and late picker results across machine changes. Offer known folders from the selected peer with manual entry for unseen paths. Keep ordinary plus actions immediate under [D-070](../space-actions.md#creation-targets).
- **Check:** Extend `scripts/qa-ui.mjs:2708` beyond blank creation. Exercise cancel, Unicode paths, reset and switching both directions. Assert the destination never receives a stale path.
- **Needs owner decision:** No.

### F-02 — A typo can turn branch selection into branch creation

- **Severity:** Major
- **Where:** `mods/git-worktrees/menu.js:120–160`, `mods/git-worktrees/main.js:74–108`.
- **Finding:** New worktree asks for a branch string and previews only the path. The same confirmation covers two Git operations.
- **Evidence:** With local branch `topic`, typing `topci` passes name validation. Preparation already enumerates local heads. An absent name proposes a new branch from HEAD. The preview does not disclose that distinction.
- **Proposed resolution:** Offer searchable local branches from the target repo and a distinct create-new choice. Show the branch and whether it will be created from HEAD before confirmation. Retain checked-out branch errors and exact ref revalidation. Keep Open worktree's existing checkout list.
- **Check:** Test a known branch, typo, deliberate new branch, occupied branch and deletion after preview. Preserve the same-name tag test in `tests/worktree-provider.test.ts:45`.
- **Needs owner decision:** No.

### F-03 — Jira project filters require delimiter syntax

- **Severity:** Minor
- **Where:** `mods/jira/main.js:134–150`, `mods/jira/status.js:3–6,51,69`.
- **Finding:** Users must infer that blank means all projects and type a comma or whitespace separated list of prefixes.
- **Evidence:** The matcher uses uppercase starts-with comparisons. A filter of `APP` also admits `APPLE-1`. Replacing saved prefixes with exact project IDs would change existing results.
- **Proposed resolution:** Show All projects and removable prefix choices. Suggest keys such as `APP-` from observed Space and Tab tickets, including those outside the current filter. Allow custom prefixes for unseen projects. Preserve old matching and storage. No additional Jira permissions needed.
- **Check:** Cover blank, multiple, mixed case, partial and unseen prefixes, including removal of the last choice. Preserve the refresh interval selector.
- **Needs owner decision:** No.

### F-04 — Customizing an SSH suggestion requires retyping the alias

- **Severity:** Minor
- **Where:** `layouts/default.js:2271–2284,2338–2357`, `src/main/world-service.ts:1455–1462`.
- **Finding:** Suggested hosts have a direct Add action. Setting a custom remote session at creation requires copying the known target into Add manually.
- **Evidence:** The alias path submits just name and target. Only the manual path passes session. Typing in the manual form and clicking Add on a suggestion ignores those edits.
- **Proposed resolution:** Keep one-click Add and separate manual entry. Offer Customize to prefill the selected alias and focus optional overrides. Never silently apply unrelated draft values to a suggested host.
- **Check:** Extend `scripts/machines-check.mjs` to verify direct Add, customized alias with session, canceled edits and a host absent from SSH config.
- **Needs owner decision:** No.

## Intentional inputs and reuse

- Preserve authored names, renames, new branch names, unlisted SSH targets, custom sessions, Jira site, email and token. Search boxes in the palettes, Settings, diagnostics, shortcuts, fonts and worktrees filter choices. Terminal size is bounded numeric input.
- Reuse the existing font search, theme and Layout discovery, shortcut capture, switches, Git checkout list and Mod Compatibility folder controls where applicable.
- The generic renderer at `layouts/default.js:2910–2944` supports static select options and arbitrary text. The SDK at `packages/plug-sdk/src/index.ts:232` has no directory field. Bundled Git fields are booleans and Mod Compatibility uses a custom panel. No live generic path field needs migration. Consider a shared directory field when a simple schema consumer needs one.

## Questions added or updated

No new owner choice required. OQ-020 still covers settings scope and ownership. OQ-023 still covers optional directory policies and editing a saved Space folder.

## Fact corrections

None. This review concerns Plug's controls only.

## Resolution log

D-173 records the application-wide design rule. F-01 through F-04 remain open. Start with F-01 and F-02. Verify each change at wide and narrow widths with an isolated core before closing it.
