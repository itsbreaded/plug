# Windows session recovery fixture

2026-12-17. Ran `node app/scripts/session-recovery.mjs` against stock hc 0.1.23 on Windows build 26300 with Node 26.13.1. The run verifies the disposable endpoint against the app-home manifest, the on-disk core ID and the live core status before lifecycle changes.

- Two direct Node reporters launched in the same working directory. A surviving `hc server restart` retained both terminal processes and launched neither reporter again.
- After `hc server stop` and `hc server start`, each reporter launched exactly once in its original terminal with the same creation timestamp. Both recovered the exact working directory and arguments, including spaces, Unicode and shell metacharacters. The second recovered the replacement session ID. Its later invalid MAC could not supersede that ID.
- Explicit clear and an invalid-only report both led to a replacement shell without a reporter relaunch. The normally exited and explicitly killed terminals remained finished.
- A previous run with state under `C:\Code\plug\app\.runs` received no OSC 7577 credential. Core logged that the state directory must be inside the account profile. The fixture now places its disposable state under `~/.cache/plug-session-runs`.

The fixture exercises native core recovery with Plug closed. The next acceptance check is to create the two sessions in separate Plug Spaces, reopen Plug against the surviving core, and compare pane IDs and placement after a park/start cycle with one Space left in the background. PowerShell child ownership and abrupt VM loss still require separate runs.

The working-tree regression checks also passed. These were `check:specs`, `typecheck`, `test:unit` (106 tests), `test:contract`, `test:zero` and `test:plugins`.
