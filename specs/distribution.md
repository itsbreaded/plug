# Desktop distribution and updates

> **Closed reference.** See the [single product spec](README.md#delivery-register) for current requirements, evidence and remaining work. Keep this snapshot for historical links.

**Migration skill (D-208).** Include [import-herdr-mod](../app/skills/import-herdr-mod/SKILL.md) under `resources/app/skills/` beside the CLI skill, with the mod authoring guide and examples available by relative path. The [package check](../app/scripts/check-bundled-mods.mjs) compares shipped skills and bundled mods against the source tree.

**Accepted** under D-128 and D-167. Packages may ship unsigned and without notarization. Users decide whether to install them. [Packaging follow-ups](open-questions.md#oq-t09--packaging-distribution-auto-update) track core installation and bundled edits.

**Accepted (D-168).** Preserve Windows installer and upgrade checks. Build Linux x64 Debian package and macOS arm64 ZIP on native hosts. Test installed or extracted packages against an isolated core before publication. Exercise normal Unix discovery without HC_SOCKET, shell input, CLI execution after resize and reattachment after reopening the packaged app. The initial Unix v0.1.7 packages need a one-time manual upgrade. See the [portability review](reviews/2026-12-18-unix.md).

- GitHub Actions must build and test Windows x64 changes on pull requests and pushes to main. Passing builds must make the per-user NSIS installer available as a workflow artifact.
- A stable `vMAJOR.MINOR.PATCH` tag matching the app version and pointing to main must publish the installer, differential blockmap and update manifest together to GitHub Releases. The release workflow must pass Windows and both Unix build and package tests before publishing all five assets together. Verify each public download against its GitHub digest.
- Installed desktop copies must check the public GitHub release feed on startup and hourly. Clicking the [update icon](experience.md#settings) downloads the stable installer, applies it with OS authorization if needed, and relaunches Plug (D-135). Update errors must be recorded in the app log. Development, portable and isolated test launches skip the updater.
- Updates replace the installed bundle of Layouts, Plugins, Themes, settings and keys. The Plug home stores custom Layouts, Plugins, Themes and settings separately. An update must preserve those files and leave herdr-core data outside its scope. [Mod customization and bundled edits](open-questions.md#oq-007--bundled-edits-vs-app-updates) retain their own policy.

**Accepted (D-169).** Linux x64 and Apple Silicon packages use the same controls and schedule. Read the latest stable GitHub release, choose the matching asset, and check its exact size and SHA-256 before installation. Missing or malformed metadata, a mismatched download or a refused installation must leave a retry path. Use the Linux package manager with system authorization. On Mac, stage next to the writable app, check its identity, version and ad-hoc signature, and restore the previous bundle if the move fails. Complete the two renames without yielding to app shutdown. Do not require a publisher certificate. Test a replacement and relaunch in native CI using a local feed pointing to the release candidate.

The Windows installer carries the same Windows console launcher, harness shims and authoring files as the portable build. The Electron build stages the launchers before either packaging path runs. Rebuilding replaces staged binaries from the previous build.

## Release procedure

**Accepted (D-159).** Increment the app version automatically for a new release. Default to the next stable patch unless the owner selects another increment. Commit the version and lockfile together. Push all release work to main before tagging the exact tested commit. Verify the public assets and the hosted upgrade from the previous stable version.

Use the [Plug release skill](../.agents/skills/plug-release/SKILL.md) for the exact checks and recovery steps.

## Acceptance

1. A GitHub Windows build passes the unit and type checks and produces an installer, blockmap and `latest.yml`.
2. The installer launches Plug on a disposable Windows runner. The packaged app loads its default Layout and attaches a terminal in an isolated core test.
3. A newer release is published with matching version and assets. An installed earlier version shows the update icon. Activating it downloads and installs the release, then relaunches the new version with the same user home. Updates from earlier builds can still use their original install-on-exit flow. Build and upgrade checks compare every bundled file with the new source tree, check obsolete bundled files are removed, and check user Layout, Plugin and Theme files are preserved.

GitHub Actions built and published [v0.1.0](https://github.com/itsbreaded/plug/releases/tag/v0.1.0) with all three release assets. The [first hosted update check](https://github.com/itsbreaded/plug/actions/runs/50214929135) successfully downloaded and installed the published payload after normal exit, then timed out trying to restart the app. The v0.1.1 workflow uses the previously published installer and waits for setup to exit before starting Plug.

The [v0.1.1 release run](https://github.com/itsbreaded/plug/actions/runs/50215635656) installed the published v0.1.0, downloaded v0.1.1 from GitHub Releases, applied it on normal exit and reopened Plug with the same home. The [main build](https://github.com/itsbreaded/plug/actions/runs/50215631267) passed against the release revision.

The v0.1.2 workflow failed before publication because the portable packaging step tried to copy an Electron runtime that had not been downloaded on the hosted runner. Installer builds stage the launchers directly starting with v0.1.3.

## Windows release verification

2026-12-18. The [main build](https://github.com/itsbreaded/plug/actions/runs/50240171483) and [spec checks](https://github.com/itsbreaded/plug/actions/runs/50240171557) passed at a0174fc before tagging. The [release run](https://github.com/itsbreaded/plug/actions/runs/50240681867) published [v0.1.6](https://github.com/itsbreaded/plug/releases/tag/v0.1.6), verified 38 bundled files, upgraded v0.1.5 on normal exit and reopened with the same home. The release skill verifier streamed all three assets and matched their GitHub digests and the installer SHA-512 in latest.yml. The Search button path needs a subsequent upgrade from v0.1.6 or newer.

## Desktop v0.1.7

2026-12-18. First release for Windows x64, Ubuntu x64 and Apple Silicon together. The [release run](https://github.com/itsbreaded/plug/actions/runs/50256074955) at 1c6e62e published all five assets. Public GitHub digests and Windows feed SHA-512 matched. Both Unix packages passed shell restart checks. The Windows button upgraded v0.1.6 and verified all 39 bundled files and retained user mods. Automatic relaunch was not observed at the process-specific PLUG_HOME. [Standalone verification](https://github.com/itsbreaded/plug/actions/runs/50257199799) passed on a fresh hosted Windows default profile. Shell relaunch did not inherit the synthetic endpoint. The Search button installed v0.1.7 and reopened the same default home.

## Desktop v0.1.8

2026-12-18. First Linux and Mac updater release. [Native update tests](https://github.com/itsbreaded/plug/actions/runs/50257717510) passed using a disposable copy reporting an older version and a local feed serving the actual candidate artifact. The fixture checks automatic discovery, no download before click, a single verified install, replacement of the original entry point, a new process, preserved user files and core connectivity. The Linux runner uses sudo in place of interactive pkexec. Confirm real Linux authorization and an upgrade from an installed v0.1.8 when a newer version is available.

The [Windows build](https://github.com/itsbreaded/plug/actions/runs/50258221024), [Unix builds](https://github.com/itsbreaded/plug/actions/runs/50258221188) and [spec checks](https://github.com/itsbreaded/plug/actions/runs/50258221154) passed on main at 2626de4. The [tagged run](https://github.com/itsbreaded/plug/actions/runs/50258810232) rebuilt all three targets and published [v0.1.8](https://github.com/itsbreaded/plug/releases/tag/v0.1.8). The Windows Search button installed v0.1.8 from v0.1.7 using the public feed, verified 39 bundled files and user mods and relaunched with the same home. The verifier streamed all five assets and matched the GitHub digests and installer SHA-512 in latest.yml. The Unix selector matched the public ZIP and Debian assets and declined the current version. Both tagged Unix jobs passed the local feed update and restart test. The [Mac credential limitation](storage-and-restore.md#kernel-storage) remains. A duplicate branch run could not acquire a Mac runner. Both the main and tag runs completed on Apple Silicon.

## Desktop v0.1.9

2026-12-18. [v0.1.9](https://github.com/itsbreaded/plug/releases/tag/v0.1.9) shipped the opt-in [Mod Compatibility plugin](mods.md#experimental-mod-compatibility) at 672119e. The Windows portable build passed the isolated Files & Git exercise locally and with a disposable peer. The [Windows](https://github.com/itsbreaded/plug/actions/runs/50323178612), [Unix](https://github.com/itsbreaded/plug/actions/runs/50323178351) and [spec](https://github.com/itsbreaded/plug/actions/runs/50323178433) checks passed before tagging.

The [release workflow](https://github.com/itsbreaded/plug/actions/runs/50325781125) published once after retrying a Mac runner allocation timeout. The installer, blockmap, latest.yml, Linux x64 Debian package and Apple Silicon ZIP matched GitHub's digests. The installer also matched the public feed's SHA-512. On Windows, v0.1.8 installed v0.1.9 through Search, verified 46 bundled files and relaunched with the same home. Linux and Mac passed native replacement and restart tests using local feeds. Both selected their public package for v0.1.8 and declined v0.1.9 as current. Installed Unix upgrades from the public feed and interactive Linux authorization remain unverified.
