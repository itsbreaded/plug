# Plug

Run coding agents, shells and SSH sessions side by side. Jump to the agent that needs you, review its changes and keep the tests running in view.

**[Download Plug for Windows, Linux or macOS](https://github.com/itsbreaded/plug/releases/latest)** · [Build from source](app/README.md) · [Write a plugin](app/MODDING.md)

![Plug with the After Hours background, a coding agent fixing route search, 42 passing tests and a live development server](docs/screenshots/workspace.png)

## A reliable default you can customize

Plug comes with a workspace for terminals, coding agents, and Git review. Start with the bundled setup and change what gets in your way as your workflow evolves. herdr-core owns the terminal sessions, and Plug's terminal subsystem stays available even if a customization fails.

- **Layouts** decide how panes, sidebars, and controls are arranged. Use the bundled Default or Terminals layout, or derive your own from either one.
- **Plugins** add tools to the workspace. Agent Usage shows Claude Code and Codex limits beside **Agents**. Hover over a meter for reset times and when the reading was recorded. You can add your own tools or disable bundled plugins.
- **Themes** control the workspace's colors and appearance. Adjust a theme in Settings or add your own theme file.

Bundled and user mods use the same format. Edit the files yourself or ask a coding agent running in a Plug terminal to edit them, then see the changes load live as you work. The [modding guide](app/MODDING.md) shows where to start.

## Get started

1. Install [herdr-core](https://github.com/herdrdev/herdr-core#install) and run `hc server start`.
2. Install Plug from the [latest release](https://github.com/itsbreaded/plug/releases/latest). Builds are unsigned and unnotarized. Only install a download you trust.
   - **Windows x64** — Run the Setup executable.
   - **Ubuntu x64** — Run `sudo apt install ./Plug-*-linux-x64.deb` with one matching file in the directory. Saving plugin credentials requires a desktop keyring.
   - **Apple Silicon** — Unzip and move Plug.app to Applications. Real Keychain prompts and installed updates on Mac are still unverified.
3. Create a Space with **Ctrl+Shift+N** (**⌘N** on Mac). Split right or down with **Ctrl+Shift+E** or **Ctrl+Shift+D**. Press **Ctrl+Shift+P** to find a pane, command or setting.

Choose **Terminals** in Appearance for a compact single-pane layout. Add SSH hosts under **Settings → Machines**. If you also use herdr-app desktop, both clients share live terminals. Closing a shared pane ends its terminal in both.

## Review changes in Files & Git

Open **Files & Git** beside the terminal or detach it to another display. Step through changed files, stage individual lines or hunks, and compare your **Working Tree** against a branch. Choose **HEAD** to review committed changes only.

![Files & Git showing a staged test and an unstaged TypeScript diff that cancels stale route requests](docs/screenshots/git.png)

**Explorer** follows the open file. Search the project, collapse folders, or preview Markdown alongside the file tree. The editor and diff views share your workspace background.

When choosing a folder in Files & Git or Scheduler, clear the path to browse the selected machine’s Windows drives or start at `/` on Linux and macOS.

![Explorer showing the Atlas source tree and a rendered Markdown guide with commands, a table and a tip](docs/screenshots/files.png)

### Preview interactive HTML

Open an HTML file in **Files & Git** and select **Preview**. Plug renders the page and runs its JavaScript automatically in an isolated preview, so you can try interactive controls and review HTML changes without leaving the workspace. Files & Git loads supported relative assets such as scripts, stylesheets and images into the preview. Ordinary network requests are blocked inside the preview. Use **Open in browser** for pages that need network access.

![Files & Git previewing routes.html with a destination selector and route results rendered by JavaScript](docs/screenshots/html.png)

Plugins can render their own pages with `ctx.views.html.Preview` by supplying a stable `documentId`, the `html` string and an optional `title`. To add behavior to a preview owned by another plugin, use `ctx.views.html.observe`, filter by `view.owner` and call `view.attach(script)`. Use `view.send` and `view.listen` to exchange JSON messages, and validate messages from the page before acting on them. The [interactive HTML preview guide](app/MODDING.md#interactive-html-previews) includes an example that extends Files & Git.

## Schedule work across machines

Open **Scheduler** to schedule a command, script or agent session on the active Space’s machine. **Follow machine** starts on. Choosing another machine or **All Machines** turns it off. Plug remembers your preference.

From **Jobs**, pause a schedule or run it immediately. Open **History** to follow output or cancel an active run. If a completed run saved a conversation ID, choose **Resume conversation** to continue in the original directory without sending the prompt again.

On Windows, choose **At boot** for work that needs to start before sign-in, or **At sign-in** for an account that stays logged in. Use **Desktop** for commands, scripts or unattended agent sessions that need the signed-in desktop. Update the worker from **Service** to enable completion tracking on older installations. See the [Scheduler guide](app/AUTOMATION.md#scheduler-cli) for setup and CLI examples.

## Make the terminal your own

In **Settings → Appearance**, try **Image → After Hours** with **Span app**, **12% opacity** and **Match background**. Under **Theme adjustments → Advanced**, set background saturation to **+18%** and brightness to **−28%**, then accent saturation to **+53%** and brightness to **−4%**. Leave both hues at **0°**.

<p align="center">
  <img src="docs/screenshots/adjustments.gif" width="548" alt="Plug’s After Hours wallpaper gallery and live hue, saturation and brightness adjustments for background and accent">
</p>

## Session recovery, updates, and customization

**Session Restoration** can reopen a terminal without restoring the conversation. Manage recovery hints under **Settings → Plugins → Session Restoration**. Pi and OMP can resume registered sessions. [Experimental automatic resume](app/AUTOMATION.md#experimental-session-recovery) for Codex, Claude Code and Hermes on Windows uses an agent hook and a PowerShell profile. Install both under **Automatic resume**, open a new shell and trust both hooks in Codex if you use it. A stale ID can reopen the wrong chat. Press **Esc** during the countdown to skip it. SSH hosts need separate setup.

**Updates** appear beside Search. Linux and Mac users on v0.1.7 need one manual upgrade. On Ubuntu, install `libatomic1` if an older CLI reports it missing.

**Mods** run as trusted code. Review them before enabling them. Start with the [plugin template](app/packages/mod-template/) or run `plug mod guide --json` to locate the authoring kit. The [automation CLI](app/AUTOMATION.md) can create Spaces, tabs and panes.

*Captured in Plug with fictional projects, terminal output, agent activity, usage readings and Jira responses. The two remote machines are isolated local herdr-core peers.*
