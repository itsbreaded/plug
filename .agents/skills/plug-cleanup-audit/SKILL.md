---
name: plug-cleanup-audit
description: Audit Plug for dead code, fragmented logic, duplicate sources of truth, abandoned feature paths and leftovers after pivots or removals. Use for focused or repository-wide cleanup reviews and explicit cleanup requests. Skip routine feature work and general style reviews.
---

# Plug cleanup audit

Follow [AGENTS.md](../../../AGENTS.md). Default to analysis and recommendations. When the user requests fixes, apply confirmed changes within scope and leave unresolved candidates clearly identified. A request to remove leftovers authorizes cleanup of the affected path.

## Establish the intended behavior

- Honor the requested feature, revision range or whole-repository scope. For an unspecified recent change, inspect the working tree and index, then the last relevant commit if needed. State the base, paths and exclusions. Preserve unrelated edits.
- Compare the owning spec and delivery row with current decisions, superseded decisions and open questions. Identify what was retired, what replaced it and what must still work. Preserve historical decisions and evidence.
- Read both sides of the change. Use `git diff --find-renames`, `git diff --cached`, `git show`, and `git log -S 'old identifier' -- <path>` to find former entry points and aliases. Include untracked source via `git status --short` and `rg`. Exclude generated output, dependencies, isolated runs and local scratch. Treat the spike as a separate reference unless in scope.

## Trace ownership and reachability

Follow each candidate from its trigger through registration, state, side effects and teardown. Search backwards from the effect for other callers. Search identifiers, display strings and serialized keys across the checkout. Check the following where relevant.

- **Feature remnants.** Trace controls, selectors, props, handlers, keyboard bindings, palette commands, menus, assets, settings, schema defaults, IPC, automation, SDK exports and test fixtures. Check for reserved layout space, invisible focus targets and shortcuts that still reach removed behavior.
- **Fragmented logic.** Compare how each caller resolves the target, validates input, picks defaults, writes state, handles errors and refreshes the UI. Give a concrete input or event sequence that exposes divergence. Identify the canonical owner. Preserve intentional differences between layers, especially independent boundary validation. File count alone says little about cohesion.
- **State and lifecycle.** Check duplicate authorities for core or local view state, stale derived caches, persistence and migrations. Trace timers, listeners, subscriptions, child processes and late async writes through disable, reload, reconnect and failure. Check whether a new registration can run alongside the old one.
- **Dependencies and drift.** Check imports, dynamic loads, package scripts, build and packaging rules, native dependencies, platform branches, docs, examples and tests. Flag obsolete assertions and gaps where tests bypass the real path. Name a reproducible consequence or concrete maintenance cost.

## Challenge a removal

A zero-reference search is a lead. Verify runtime-loaded Layouts, Plugins and Themes, manifest keys, string dispatch, CSS generated at runtime, external harness callers and packaged entry points. Check user overrides, old profiles and supported public contracts. A disabled-by-default plugin can still be live. A test-only fixture may be necessary. Never infer that a migration or external API is disposable from internal usage alone.

For example, after retiring a Space row close button, trace its callback and CSS to their last consumer. Check the context menu, confirmation dialog and shared close operation separately. Verify the clicked inactive Space remains the target and selection stays unchanged. Check whether a removed flex item had been positioning a surviving badge.

## Deliver findings or fixes

Lead with the highest-impact findings. Group related symptoms by root cause and use stable finding IDs. For each, give file and line, evidence, impact, confidence, smallest safe change and a check that would catch a regression. Separate confirmed leftovers, suspected risks and intentional behavior. For uncertain cases identify the missing evidence or owner decision. If clean, state what was examined and any remaining blind spots.

Follow [review rules](../../../specs/reviews/README.md) and the [template](../../../specs/reviews/TEMPLATE.md) for formal reviews. Respect requests for read-only or chat-only analysis. Keep exploratory notes out of project files.

For authorized fixes, remove the entire obsolete path up to the first shared consumer. Consolidate only where a single owner can preserve required behavior. Add a regression check for both the retired path and the surviving alternative. Re-run the search, inspect the diff, then follow the repository's verification, documentation and commit requirements. Use disposable isolated cores for runtime checks. Report actual results and untested paths.
