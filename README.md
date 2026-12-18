<p align="center">
  <img src="app/resources/icon.png" width="80" alt="">
</p>

<h1 align="center">Plug</h1>

<p align="center">
  A Windows terminal workspace for coding agents, shells and SSH sessions.<br>
  <a href="https://github.com/itsbreaded/plug/releases/latest"><strong>Download for Windows x64</strong></a> ·
  <a href="app/README.md">Build from source</a> ·
  <a href="app/MODDING.md">Write a plugin</a>
</p>

![Plug showing a coding agent beside a test watcher and a development server, with Git branches and agent activity in the sidebar](docs/screenshots/workspace.png)

Keep an agent editing code, a test watcher and a development server in the same tab. When another agent needs input, click its row to jump straight to the terminal. Your other sessions keep running.

*Screenshots show the real Plug interface with fictional projects, terminal output and agent activity.*

## Get started

1. Install [herdr-core](https://github.com/herdrdev/herdr-core#install) for Windows. Check `hc --version` in PowerShell and start the service with `hc server start` if needed.
2. Get the **x64 setup executable** from the [latest release](https://github.com/itsbreaded/plug/releases/latest). The per-user installer is currently unsigned.
3. Open Plug and press **Ctrl+Shift+N** to create a Space. Start your preferred shell or coding agent, then press **Ctrl+Shift+E** to split the pane to the right.

Already using herdr-app desktop? Plug connects to the same live terminals and shares Spaces, tabs and pane arrangements through herdr-core. Closing a shared pane ends its terminal in both clients.

## Find the session that needs you

The **Agents** sidebar groups sessions by activity or Space. Pin an agent you want to keep in sight. Supported tools report when they’re working, waiting for you or finished.

Press **Ctrl+Shift+P** to search across Spaces, tabs, panes, commands and settings. Try a project name to find its running terminals without opening each tab.

<p align="center">
  <img src="docs/screenshots/palette.png" width="620" alt="Searching for route search in the Plug command palette shows the Space, tabs and individual panes">
</p>

## Work across projects and machines

- **Spaces** keep a project’s directory, tabs and split panes together. Connect a machine over SSH to work with remote terminals alongside local ones.
- **Git** shows repositories in the sidebar and branches in pane headers. The arrows show commits ahead or behind the local upstream reference. Open a worktree in its own Space to keep two branches running side by side.
- **Terminals** use a Ghostty-based renderer with Kitty graphics support. Zoom a pane to inspect output, then return to the split.
- **Workspace restore** brings back your view when you reopen Plug. Resuming an agent conversation depends on the agent.

| Action | Default shortcut |
| --- | --- |
| Switch to a Space | Alt+1 through Alt+9 |
| Create a tab | Ctrl+Shift+T |
| Split right or down | Ctrl+Shift+E or Ctrl+Shift+D |
| Move between panes | Alt+H, J, K or L |
| Toggle pane zoom | Ctrl+Shift+Z |

## Change the workspace while it’s running

In **Settings → Plugins**, choose which tools to enable. Turn on Jira to see ticket status beside a Space, or keep Git branch labels while switching off worktree commands.

![Plug plugin settings showing Git, startup instructions, optional Jira and session restoration](docs/screenshots/plugins.png)

Layouts control the shell, plugins add behavior, and themes set the colors. Edit a mod and Plug reloads it while your terminals stay connected. Mods run as trusted code, so review what you install.

Start with the [plugin template](app/packages/mod-template/) and [authoring guide](app/MODDING.md), or use the [automation CLI](app/AUTOMATION.md) to create Spaces and split panes from scripts.

[Development and testing](app/README.md) · [Roadmap](specs/roadmap.md) · [Contributor instructions](AGENTS.md)
