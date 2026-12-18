---
name: plug-release
description: Cut, resume or verify a Plug desktop release on GitHub, automatically incrementing the stable patch version for a new release. Use for shipping Plug, not ordinary builds or README refreshes.
---

# Release Plug

Work from the repository root in PowerShell. Follow AGENTS.md, [spec 13](../../../specs/distribution.md) and the checked-in [release workflow](../../../.github/workflows/release.yml). An explicit request to cut a release authorizes publishing that release. For a check or dry run, inspect and test only. Never print credentials, force-push, move a public tag or create a second release by hand.

## Establish the release scope

1. Check `git status --short --branch`, `gh auth status`, `gh repo view --json nameWithOwner,defaultBranchRef` and origin. Expect itsbreaded/plug on main. Run `git fetch origin main --tags`. Record `$base = git rev-parse origin/main`. Verify it is an ancestor of HEAD. Reconcile divergence first.
2. Inspect `git log --oneline origin/main..HEAD`, staged and unstaged changes and untracked files. Include all approved release work, tests and specs in focused commits before tagging. Resolve unapproved overlap with the owner. Exclude credentials, machine-local files and scratch. If the UI changed, use $plug-readme to refresh affected captures.
3. Compare app/package.json, app/package-lock.json, `git tag --sort=-version:refname`, `gh release list` and `gh run list --workflow release.yml`. For a new patch the latest stable tag, public version and package versions should agree. Investigate discrepancies. If a release is already prepared or tagged, resume its outstanding step without bumping again. For an existing publication verify the run and assets.

## Prepare and push main

Run the version step once for a new release. Use minor or major only if requested.

```powershell
Push-Location app
try { npm.cmd version patch --no-git-tag-version } finally { Pop-Location }
if ($LASTEXITCODE) { throw 'Version bump failed' }
$tag = 'v' + (node -p "require('./app/package.json').version")
git diff -- app/package.json app/package-lock.json
```

Confirm a stable unused tag, matching root and workspace lock versions and no unexpected dependency changes. Update spec 13 and its roadmap row with the release checkpoint, or add dated unchanged-scope evidence per specs/README.md. A version-only diff will fail lifecycle checks without coverage.

Use the workflow's Node major and installed locked dependencies. Run `npm.cmd --prefix app ci` if needed. Stop on any failed native command. Do not leave SPEC_BASE set for ordinary tests.

```powershell
$env:PLUG_BACKGROUND_TEST = '1'
foreach ($check in 'check:specs','typecheck','test:unit','build','test:contract') {
  npm.cmd --prefix app run $check
  if ($LASTEXITCODE) { throw $check }
}
node app/scripts/structure-check.mjs
if ($LASTEXITCODE) { throw 'Boundary checks failed' }
$env:SPEC_BASE = $base
try { npm.cmd --prefix app run check:specs } finally { Remove-Item Env:SPEC_BASE }
if ($LASTEXITCODE) { throw 'Push range failed spec checks' }
```

Run any feature-specific acceptance checks. Stage explicit paths, inspect the staged diff and run `git diff --cached --check`. Commit the version, lock and status together. Check `git show --stat -1` and `git status --short`. Ensure all approved work is committed. Record `$sha = git rev-parse HEAD`. Push `git push origin HEAD:refs/heads/main`. Use `gh run list --commit $sha` and `gh run watch RUN_ID --exit-status --compact` for Windows build, Unix desktop and Spec lifecycle. Fix failures and retest before tagging.

## Publish and prove

Recheck a clean tree, the exact tested SHA on local and remote main, and absence of the tag locally and remotely. If main changed, reconcile and retest first. Push this tag only.

```powershell
if ((git status --porcelain) -or (git rev-parse HEAD) -ne $sha -or
    (git ls-remote origin refs/heads/main).Split()[0] -ne $sha) { throw 'Release scope changed' }
git tag -a $tag $sha -m "Plug $tag"
if ($LASTEXITCODE) { throw 'Tag failed' }
git push origin "refs/tags/$tag"
if ($LASTEXITCODE) { throw 'Inspect remote tag before retrying' }
git ls-remote origin "refs/tags/$tag*"
gh run list --workflow release.yml --commit $sha
```

Verify the peeled tag SHA. Watch the **Desktop release** run through validate, Windows and Unix builds, publish and verify-update. The hosted Windows job tests the real public feed. Check `gh run view RUN_ID --log` for actual previous version, update mode, relaunch and bundled-file verification. Run the following while the release is latest. It streams the Windows installer, blockmap, feed, Linux Debian package and Mac ZIP, compares GitHub digests and checks the installer against latest.yml.

```powershell
node .agents/skills/plug-release/scripts/verify.mjs $tag
```

For failures inspect `gh run view RUN_ID --log-failed` and `gh release view $tag`. After publication retry only a failed transient verification job with `gh run rerun RUN_ID --failed`. Never rerun a successful publish step. Fix permanent errors on main. Use a fresh version for corrected binaries and preserve the failed tag.

Record links, SHA, assets, actual upgrade path and limitations in spec 13 and the delivery register. Run check:specs, commit and push evidence to main, verify the new checks and clean status. Report release URL, commits and gaps. Keep the release tag on the shipped commit.
