# Windows session recovery fixture

2026-12-17. Ran `node app/scripts/session-recovery.mjs` against stock hc 0.1.23 on Windows build 26300 with Node 26.13.1. The run verifies the disposable endpoint against the app-home manifest, the on-disk core ID and the live core status before lifecycle changes.

- Two direct Node reporters launched in the same working directory. A surviving `hc server restart` retained both terminal processes and launched neither reporter again.
- After `hc server stop` and `hc server start`, each reporter launched exactly once in its original terminal with the same creation timestamp. Both recovered the exact working directory and arguments, including spaces, Unicode and shell metacharacters. The second recovered the replacement session ID. Its later invalid MAC could not supersede that ID.
- Explicit clear and an invalid-only report both led to a replacement shell without a reporter relaunch. The normally exited and explicitly killed terminals remained finished.
- A previous run with state under `app\.runs` received no OSC 7577 credential. Core logged that the state directory must be inside the account profile. The fixture now places its disposable state under `~/.cache/plug-session-runs`.

## Plug Spaces and PowerShell child

2026-12-17. Re-ran `node app/scripts/session-recovery.mjs` with two same-directory sessions created in separate Plug Spaces. Closing and reopening Plug left both launch counts at one. After the core was parked and started, both reporters recovered before Plug reopened. The shared Space order, tab IDs, pane IDs, terminal addresses and split weights matched the original tree. The foreground Space stayed selected and attached to its recovered terminal.

A third reporter registered from inside Windows PowerShell 5.1. It recovered in its original terminal. The reporter then cleared its own registration and exited. The retained PowerShell process accepted a test command. A second park/start recovered that shell's terminal without launching the reporter again.

A second isolated core connected over the machine protocol using a dedicated local connector. Dropping the link preserved the peer process and produced no local substitute. Parking the peer while the link was down recovered its exact session before reconnection. Plug then resolved the original peer Space, tab, pane and terminal creation identity. This run used two cores on one Windows host.

The fixture also uses spaces, Unicode and a PowerShell metacharacter in the working directory. A stale authenticated report could not replace the newer target. A removed resume directory and a missing executable each left a replacement shell without a reporter relaunch.

Abrupt VM loss remains open. VirtualBox listed only Ubuntu guests, and Hyper-V denied local enumeration. The owner declined to use `work-vm` for testing. The Windows fixture verifies deliberate park/start and a process-preserving restart.

## Native Pi and OMP recovery

2026-12-17. On the same Windows and core versions, `node app/scripts/native-session-recovery.mjs pi` passed with Pi 1.10.0 through the npm `pi.cmd` launcher. The corresponding `omp` command passed with OMP 19.7.0 through its standalone Windows executable. Each harness used an isolated profile, explicit session directory, a working directory containing spaces, and a loopback model with tools and extension discovery disabled. Both sessions recovered under the same core terminal creation identity. In each case the resumed harness sent the original conversation history to the local model, kept the same durable session ID, and used the same transcript. OMP can prepend a title record to its version-3 session header.

[Pi's terminal documentation](https://docs.earendil.com/pi/latest/terminal-setup) describes the resume flags and clear lifecycle. [OMP's restore documentation](https://github.com/can1357/oh-my-pi/blob/main/docs/session-operations-export-share-fork-resume.md) says native restore can also continue unfinished turns. The fixture used completed turns.

### Codex and Claude Code evidence

2026-12-24. Installed and npm latest both reported Codex 0.180.0. The [release TUI](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/tui/src/app/terminal_resume.rs) still gates OSC 7577 on Unix and the [npm wrapper](https://github.com/openai/codex/blob/rust-v0.180.0/codex-cli/bin/codex.js) removes PROGRAM_RESUME_TOKEN. Upstream main had both restrictions too. Windows supports explicit resume by ID. See the [Plug hook test](../README.md#06-session-recovery) for the independent Windows path.

2026-12-19. [Codex PR 66383](https://github.com/openai/codex/pull/66383) merged December 8 for eligible saved local chats. At 8aedba0c, [the TUI checks for Unix](https://github.com/openai/codex/blob/8aedba0c4f5e0f52abb8e49388d9cc8b1f84ec1e/codex-rs/tui/src/app/terminal_resume.rs#L37) and [the npm spawn path removes resume tokens](https://github.com/openai/codex/blob/8aedba0c4f5e0f52abb8e49388d9cc8b1f84ec1e/codex-cli/bin/codex.js#L248-L249). [Native Windows issue 68099](https://github.com/openai/codex/issues/68099) remains open. Searches for open Codex PRs mentioning 7577 or terminal resume found no Windows implementation. A new release should be checked with the native executable and the npm launcher, two chats in one folder, a session switch, a restart and a deliberate quit.

[Claude Code issue 112408](https://github.com/anthropics/claude-code/issues/112408) requests the same protocol. [Core issue 510](https://github.com/herdrdev/herdr-core/issues/510) distinguishes the Herdr TUI hook from desktop core recovery. [Core issue 647](https://github.com/herdrdev/herdr-core/issues/647) requests read-only access to current registrations. Such a query could improve diagnostics but cannot supply a missing registration or protect a draft during input.

The [Codex Hooks reference](https://developers.openai.com/docs/hooks) supplies an exact session ID to hooks, but hook stdout is captured. Windows Codex 0.178.0 is still affected by the [native Windows program-resume gap](https://github.com/openai/codex/issues/68099). Its npm launcher strips the resume credential in the Windows spawn path. No verified Codex hook currently has both the owning PTY and credential.

[Claude Code's Hooks reference](https://code.claude.com/docs/en/hooks) provides session IDs and startup reasons for resume, clear and fork. SessionStart stdout is captured for agent context. [Rex's Claude integration](https://www.superlogical.com/rex/docs/features/session-restore) shows a terminal-specific registration route, but does not establish that route for core on Windows. The [manual picker test](#manual-claude-picker) uses isolated native binaries. Automatic registration remains unproven.

### Manual Claude picker

Windows core 0.1.23, packaged Plug, Claude Code 2.1.352 (mxuigjr4-h803m) and 2.1.353 (mxuigjr5-m0xwp). Run `node scripts/startup-guidance.mjs --claude-recovery <directory-containing-claude.exe>` from app with the portable build. The fixture supplies a disposable Git project, isolated profile and loopback model. Both the direct launch and PowerShell child retained user instructions and hook output. In those runs only the pinned 2.1.352 launcher added Plug guidance. Rerunning after expanding the exact version list (2.1.352 mxukcr7y-frr2e, 2.1.353 mxukcr7z-vk8uj) confirmed one introduction in each fresh conversation and at most one after manual selection. Both versions still reopened shells after the core restart.

Each run saw two live claude-code reports in one directory. After a controlled core restart both kept terminals retained creation times and cwd, with new PowerShell leaders and no agent report. Session Restoration showed two manual hints at 1280 and 440 pixels. Check pane opened the first. Running `claude --resume` and selecting the older row with the keyboard sent its earlier prompt and reply to the model on continuation, excluding the other conversation. Filtering the list alone left Enter in search in earlier runs. No automatic selection, crash recovery or session ownership is inferred.

## Codex terminal fallback

2026-12-19. Windows hc 0.1.23 and Codex CLI 0.179.0. After building portable Plug, set PLUG_TEST_CODEX_EXE to the native executable. From app run `npm.cmd run test:prompt:native -- --lifecycle` and repeat with `--shell` for the npm codex.cmd launcher inside PowerShell. The two launch paths passed in plug-codex-prompt-mxu62r1b-jaigx and plug-codex-prompt-mxu62r1c-4gc9o. Both used a disposable Codex home, isolated core and a loopback Responses server.

The composer sometimes appeared before the first program report. Waiting for that report first made idle, working and done observable through Plug's agent wait command. The server held the reply until focus moved to another Tab. One exact request matched the fixture prompt. The completion toast focused the original terminal. The reports contained no durable session identity.

After terminating the isolated Plug process and restarting its isolated core, one live terminal remained with the original creation time, folder, Space, Tab and pane. The new process was PowerShell and Plug reported no active agent. The packaged checks in plug-codex-prompt-mxu6evpl-2dttg and plug-codex-prompt-mxu6evpn-j23uf also confirmed the Session Restoration warning at 440 and 1280 pixels. This verifies terminal fallback only.

A restored Windows PowerShell can carry `-NoExit -Command` solely for core's directory tracker. The exact signature in herdr-core 0a7e36a crates/herdr-core/src/platform/windows_exec.rs (PROMPT_HOOK) is also recognized by windows_resume.rs. Ignore unrecognized command strings for picker advice, including any additional helper command. An old launcher name alone cannot distinguish an available shell from a shell running a foreground task. Foreground information is advisory and cannot authorize input. A future native Codex restart needs transcript continuity and duplicate checks before claiming conversation recovery.

### Manual Codex picker

2026-12-19. After building portable Plug, run `npm.cmd run test:prompt:native -- --lifecycle --picker` from app with PLUG_TEST_CODEX_EXE set as above. Repeat with --shell. Codex 0.179.0 direct mxuefxtf-315d5 and PowerShell mxuefxte-3ipvg passed. Both histories belonged to the same folder. After restart both panes returned to shells. The fixture read the selectable command from Session Restoration, checked it was exactly `codex --no-daemon resume` and ran it only inside the original disposable pane under a matching CODEX_HOME check. It searched for the older conversation, selected it and received one follow-up request with the original prompt and no neighboring prompt. Both panes remained, with one native Codex report on the first terminal. The user still selects a chat. Plug never runs the command.

The command fit at 440 and 1280 pixels. A foreground Node process suppressed the hint and Check pane action until it exited. The separate recovery-list.mjs run mxuefxt1-nakqa exercised 253 rows. Remote machines, other Codex versions and automatic resume are outside these checks.

### Codex switch identity

The bundled provider always returns a null session ID for OSC 7501. Inspecting that field alone cannot tell us what core observed. On Windows with Codex 0.179.0, repeat the lifecycle runs above with `--ends`. After each of /fork, /resume and /new the fixture samples the core status and title before sending the next prompt. It compares them to the ID then observed by UserPromptSubmit and checks the resulting conversation history. Both direct and PowerShell runs (mxue7mbx-jofml and mxue7mbx-vniyp) had three different target chats but only two distinct titles. The last prompt still pointed to the prior chat at every sample. Neither the title nor the status contained the full target ID with or without hyphens.

Replace `--ends` with `--title-probe` to set [tui.terminal_title](https://developers.openai.com/codex/config-reference) to ["session-id"] in the disposable home. Direct mxue9qup-ql7ba and PowerShell mxue9qup-vx99l each showed three distinct values. All six were the expected first 29 characters plus three dots. A prefix match cannot establish exact identity, and sampling after a switch cannot establish atomic invalidation. Leave the user's title settings alone.

Generated `codex app-server generate-ts --experimental --out <empty directory>` bindings for that version have no foreground switch event in v2/HookEventName.ts or ServerNotification.ts. ThreadStatus describes runtime activity. ThreadReadState tracks unread position. Neither identifies the chat selected by a particular terminal. Recheck both bindings on upgrade before adding another recovery observer.

## In-place hibernate and Wake constraints

The local hc 0.1.23 schema exposes terminal input, keep, kill and new terminal creation. It exposes neither an atomic foreground-owner check plus process stop nor an exact-argv launch into a retained shell. The PowerShell fixture proves that a cooperating child can clear and return to its shell. It does not provide a way to ask an arbitrary agent to do so under an exclusive claim. That work needs a cooperating harness transport or a core primitive with terminal-incarnation and lease checks before the actions can be offered.

The working-tree regression checks also passed. These were `check:specs`, `typecheck`, `test:unit` (106 tests), `test:contract`, `test:zero` and `test:plugins`.

2026-12-19. Updated the local and peer placement assertions to compare the normalized single-pane root (doc-tree.ts collapses singleton containers). The isolated Windows session-recovery.mjs run passed, including same-directory reporters in background Spaces, app reopen, survival through a core restart, fallback shells, deliberate exits and recovery after a separate peer core stopped. This was a controlled stop, not a VM power loss. Installed hc 0.1.23 schema exposes terminal keep, foreground and OSC 7501 state. It provides no observable 7577 registration, exclusive session claim or conditional resume-in-place operation. Do not infer a session ID from argv, send commands into an arbitrary shell or kill a terminal for hibernation.

## Packaged conversations

2026-12-19. After build and portable, run `node app/scripts/harness-discovery-check.mjs --recovery pi` and repeat with `--recovery omp`. Pi 1.10.0 (plug-discovery-mxu4yxws-i7xzx) and OMP 19.7.0 (plug-discovery-mxu4yxws-oavd8) passed with Windows hc 0.1.23. Run without arguments for the original OMP launch and caller checks.

Each run created two interactive conversations through Plug's packaged launchers in the same folder, using a disposable profile, explicit session directory and loopback model. Pi project trust was declined. After the first completed turns, killing only the isolated Plug process left a stale automation endpoint. Before the fix, readline forwarded the socket error and the CLI crashed. Now ping exits 3 with a structured error and doctor reports offline.

With Plug still closed, the test stopped and started the dedicated core. Both terminals reported fresh idle status before Plug reopened. The test checked replacement processes, preserved terminal creation times, working directory, Space, Tab, pane and address, then sent a distinct follow-up to each isolated harness. Each request carried only its own prior conversation and advertised no tools. The same two transcript files and session IDs received the replies. These are test-only checks against fixture data. The product does not read conversation history to authorize recovery.

The core can report PowerShell as the terminal launcher while the recovered agent runs inside it. Launcher identity cannot establish a fallback or authorize another launch. This exercise covers completed local turns and an orderly core stop. Abrupt machine loss, remote native reporting and managed hibernation remain unverified.
