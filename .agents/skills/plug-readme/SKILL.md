---
name: plug-readme
description: Regenerate the Plug GitHub README and screenshots after UI, layout or feature changes using a disposable Electron demo. Use for public product tours and screenshot refreshes, not releases or live customer sessions.
---

# Refresh the Plug README

Work from the repository root. Follow AGENTS.md and [the product brief](../../../specs/product.md). Keep staging logic inside this skill. The agent updates the prose to explain new features while preserving useful hand edits.

## Stage the product

1. Review changes since the last README and gallery commits. Check the latest public release, bundled keys, mods and delivery evidence. Only describe available behavior.
2. On Windows with Node 26, Git, hc, FFmpeg on PATH and the app's locked dependencies, run the commands below. Use `npm.cmd --prefix app ci` if dependencies are missing. Avoid the shared development profile.

```powershell
npm.cmd --prefix app run build
if ($LASTEXITCODE) { throw 'Build failed' }
npm.cmd --prefix app run portable
if ($LASTEXITCODE) { throw 'Portable build failed' }
node .agents/skills/plug-readme/scripts/capture.mjs
```

3. Read the printed screens directory. [capture.mjs](scripts/capture.mjs) uses the project's isolated runner, a verified dedicated core, background Electron, temporary Git repos, real pane commands and [fictional PTY output](scripts/terminal.cjs). Keep display size, theme, fonts and the Windows environment consistent. Wait for the UI and content before capturing. Never attach to personal sessions or use real tokens. Simulate agents and network services.
4. Inspect the slider GIF and each PNG at full size and at README width. Check terminal clarity, clipping, statuses, labels, spacing, loading indicators, notifications and privacy. Verify that each image illustrates its feature. Adjust scenes, selectors or readiness checks and recapture if needed. Keep product chrome authentic. On failure inspect the debug capture locally. Never publish debug files, logs or the whole run directory.

## Update the page

For a workspace-only change, run the capture command with `--workspace-only` to skip the panel and GIF captures. Inspect the new workspace PNG, copy just that file to `docs/screenshots/workspace.png`, then run the gallery check without a run ID. Keep the fictional usage readings in the demo disclosure.

Assume GitHub readers will only scroll. Keep every section visible on initial load and use Markdown headings to make the page easy to scan. Never use collapsible sections, including `<details open>` and `<summary>`, or require interaction to reveal README content.

Use the portable build to verify the shipped plugins. If a fresh install lacks Electron's runtime, run `node app/node_modules/electron/install.js` and repeat the portable build. The demo connects two disposable peers on the same computer through `hc connect` and supplies fictional Jira replies. Never substitute a saved SSH machine or Jira account. Show features in use. Check the default and Terminals layouts, remote Spaces and machine names in Agents, the selected remote pane, Jira badges, the Files & Git diff and the rendered Markdown guide. Reserve settings screenshots for distinctive interactions such as the live theme sliders. Disclose the simulated data and local transport in the README.

Rewrite the root README around the captured workflow. Lead with who Plug helps and a stable download link. Keep installation, dependencies, shortcuts, trust boundaries, examples and the demo disclosure accurate. Use descriptive alt text and relative links. Keep machine-specific paths, private references, identities, personal hosts and credentials out of prose and images. When adding a scene, update the capture script, gallery allowlist and README together.

After visual review substitute the exact successful run ID for RUN_ID. The first command replaces only the listed gallery PNGs and GIF. The second checks the gallery without writing.

```powershell
node .agents/skills/plug-readme/scripts/gallery.mjs RUN_ID
node .agents/skills/plug-readme/scripts/gallery.mjs
npm.cmd --prefix app run check:specs
git diff --check
```

Check the diff and all public URLs. Keep only meaningful visual changes. Run project checks and commit the intended paths. Push when authorized and verify the README and image blobs on GitHub at the pushed revision. Report the page link, changes, limits and commit.

The staging approach follows [Playwright's screenshot guidance](https://playwright.dev/docs/test-snapshots) on consistent environments and [GitHub's README guidance](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-readmes) on relative image paths. Plug's existing Electron tooling handles capture.
