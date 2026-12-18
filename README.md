<p align="center">
  <img src="app/resources/icon.png" width="80" alt="">
</p>

<h1 align="center">Plug</h1>

<p align="center">
  A desktop terminal workspace for coding agents, shells and SSH sessions.<br>
  <a href="https://github.com/itsbreaded/plug/releases/latest"><strong>Download for Windows, Linux and macOS</strong></a> ·
  <a href="app/README.md">Build from source</a> ·
  <a href="app/MODDING.md">Write a plugin</a>
</p>

![A coding agent, test watcher and development server beside local and remote Spaces with Git and Jira status](docs/screenshots/workspace.png)

Keep an agent editing code, a test watcher and a development server in the same tab. When another agent needs input, click its row to jump straight to the terminal. Your other sessions keep running.

*These screenshots show Plug running with fictional projects, terminal output, agent activity and Jira responses. Two isolated herdr-core instances on the same computer stand in for SSH hosts.*

## Get started

Install [herdr-core](https://github.com/herdrdev/herdr-core#install) first. Check `hc --version` and run `hc server start` in your terminal. Plug connects to the running core. The native tests use hc 0.1.23.

Choose a package from the [latest release](https://github.com/itsbreaded/plug/releases/latest). These builds have no publisher signature or notarization. Your operating system may warn or block launch. Install only if you trust the download.

| Desktop | Installation |
| --- | --- |
| Windows x64 | Run the per-user Setup executable. Plug checks for updates automatically. |
| Linux x64 | From the download directory on Ubuntu, run `sudo apt install ./Plug-*-linux-x64.deb` with one matching file. Open Plug from the applications menu or run `plug-desktop`. Saving plugin credentials requires a desktop keyring. |
| Apple Silicon Mac | Unzip the Mac download and move Plug.app to Applications before opening it. |

Plug checks for updates at startup and hourly. Click the update icon beside Search to install and restart. Linux may prompt for administrator approval. Mac updates require a writable app location. On Linux and Mac, v0.1.7 users must install v0.1.8 or later manually once. Native tests cover Ubuntu under X11 and an Apple Silicon Mac runner. Wayland and Intel Macs are unverified. Mac credential tests use a mock Keychain. Real Keychain prompts and saved plugin credentials on Mac still need interactive verification.

Open Plug and press **Ctrl+Shift+N** to create a Space. Start your preferred shell or coding agent, then press **Ctrl+Shift+E** to split the pane to the right. On Mac, **Command+N** creates a Space, **Command+T** opens a tab and **Command+C/V** copy and paste.

Already using herdr-app desktop? Plug connects to the same live terminals and shares Spaces, tabs and pane arrangements through herdr-core. Closing a shared pane ends its terminal in both clients.

## Switch machines without leaving the workspace

Add an SSH host in **Settings → Machines**. It appears in **Spaces** alongside **This computer**. Use the **+** beside a machine to create a Space there. Each Space keeps its own directory, tabs and split panes.

In this example, the route search project runs locally, the mobile client builds on **build-box**, and an agent traces a slow API on **staging**. Click **Trace slow requests** in Agents to jump to its terminal. The matching Space lights up under **staging** and the pane header shows the remote branch.

![The staging machine expanded in Spaces with API-81 Tracing selected, its working agent highlighted and a request trace in the remote terminal](docs/screenshots/machines.png)

## Find the session that needs you

The **Agents** sidebar groups sessions by activity or Space. Pin an agent you want to keep in sight. Supported tools report when they’re working, waiting for you or finished.

Press **Ctrl+Shift+P** to search across Spaces, tabs, panes, commands and settings. Try a project name to find its running terminals without opening each tab.

<p align="center">
  <img src="docs/screenshots/palette.png" width="620" alt="Searching for route search in the Plug command palette shows the Space, tabs and individual panes">
</p>

## Arrange your terminals

Plug uses a Ghostty-based terminal renderer with Kitty graphics support. Zoom a pane to inspect an image or a long test failure, then toggle back to your split. Reopen Plug to return to your saved workspace view.

| Action | Default shortcut |
| --- | --- |
| Switch to a Space | Alt+1 through Alt+9 |
| Create a tab | Ctrl+Shift+T |
| Split right or down | Ctrl+Shift+E or Ctrl+Shift+D |
| Move between panes | Alt+H, J, K or L |
| Toggle pane zoom | Ctrl+Shift+Z |

## Five plugins come with Plug

Open **Settings → Plugins** to enable, reload or disable each plugin independently. Use the gear to change its settings or the information button to see what it does. Jira and Mod Compatibility are off by default.

![Plug plugin settings showing Git, startup instructions, Jira, Mod Compatibility and session restoration](docs/screenshots/plugins.png)

### Git

See the repository beside the Space and the branch beside the pane’s directory. In the workspace above, `atlas ↑1` is one commit ahead and `relay ↓1` is one behind. Plug reads local tracking information without fetching. Right-click a Space to open or create a worktree for another branch.

<img src="docs/screenshots/git.png" width="722" alt="Independent switches for repository counts, branch counts and worktrees">

### Jira

Connect Jira Cloud and put a ticket key in a Space or tab name. Plug checks the Space name first. Hover over the badge for a summary or click it to open the ticket. Choose which project prefixes to follow and how often to refresh.

<p align="center">
  <img src="docs/screenshots/tickets.png" width="274" alt="Jira badges showing UI-26 in review, MAP-42 in progress and API-81 to do across machines">
  <img src="docs/screenshots/jira.png" width="560" alt="Jira Cloud settings with a sample connection, project filters and a 15-minute refresh interval">
</p>

### Plug Startup Instructions

On Windows, give supported agents a short introduction to Plug when a new local conversation starts. They learn how to identify their pane, find commands and work with mods. Open the plugin’s information panel to preview the text and see which agents get it automatically. For manual instructions in a new local Plug terminal, run `plug --skill` on Windows or `"$PLUG_CLI" --skill` on Linux and macOS.

<p align="center">
  <img src="docs/screenshots/startup.png" width="530" alt="The startup introduction expanded above the list of supported Windows agent launchers and manual instructions">
</p>

### Session Restoration

Check which terminals have recovery enabled before you restart. The information panel lists each pane by Space and terminal address, so you can tell a local terminal from `build-box/t1` or `staging/t1`. Whether a conversation resumes depends on the agent.

<p align="center">
  <img src="docs/screenshots/recovery.png" width="530" alt="Terminal recovery status for the local workspace, build-box and staging">
</p>

### Mod Compatibility

Enable this experimental plugin and choose **Add directory**. Select a folder containing herdr desktop mods. Plug lists the mods it finds so you can enable the ones you trust. Add more folders as needed. Use **Refresh** to find newly installed mods. Each enabled mod gets a button at the top right or in **More tools** (•••). Click a tool to open it beside your terminal. Drag the divider to resize it or click the same button again to close it. Each mod supplies its own controls.

Install Node.js for discovery. To use **Files & Git**, install Git too and select the parent folder of `multiagent-git`. Enable **Explorer, Source Control and Obsidian**, then click **Files & Git** at the top right. The mod is supplied separately and runs with your permissions. Other discovered mods may need additional compatibility support.

<img src="docs/screenshots/compat.png" width="722" alt="Mod Compatibility settings with Add directory, working folder selection and automatic reload">

## Change the workspace while it’s running

Layouts control the shell, plugins add behavior, and themes set the colors. Edit a mod and Plug reloads it while your terminals stay connected. Mods run as trusted code, so review what you install.

Start with the [plugin template](app/packages/mod-template/) and [authoring guide](app/MODDING.md), or use the [automation CLI](app/AUTOMATION.md) to create Spaces and split panes from scripts.

[Development and testing](app/README.md) · [Roadmap](specs/roadmap.md) · [Contributor instructions](AGENTS.md)
