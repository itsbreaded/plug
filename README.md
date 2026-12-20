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

*The screenshots and animation show Plug running with fictional projects, terminal output, agent activity and Jira responses. Two isolated herdr-core instances on the same computer stand in for SSH hosts.*

## Get started

Install [herdr-core](https://github.com/herdrdev/herdr-core#install) first. Check `hc --version` and run `hc server start` in your terminal. Plug connects to the running core. The native tests use hc 0.1.23.

Choose a package from the [latest release](https://github.com/itsbreaded/plug/releases/latest). These builds have no publisher signature or notarization. Your operating system may warn or block launch. Install only if you trust the download.

| Desktop | Installation |
| --- | --- |
| Windows x64 | Run the per-user Setup executable. Plug checks for updates automatically. |
| Linux x64 | From the download directory on Ubuntu, run `sudo apt install ./Plug-*-linux-x64.deb` with one matching file. Open Plug from the applications menu or run `plug-desktop`. Saving plugin credentials requires a desktop keyring. |
| Apple Silicon Mac | Unzip the Mac download and move Plug.app to Applications before opening it. |

On Ubuntu, if the Plug CLI reports a missing `libatomic.so.1` after installing 0.1.8 or 0.1.9, run `sudo apt install libatomic1` before updating.

Plug checks for updates at startup and hourly. Click the update icon beside Search to install and restart. Linux may prompt for administrator approval. Mac updates require a writable app location. On Linux and Mac, v0.1.7 users must install v0.1.8 or later manually once. Native tests cover Ubuntu under X11 and an Apple Silicon Mac runner. Wayland and Intel Macs are unverified. Mac credential tests use a mock Keychain. Real Keychain prompts and saved plugin credentials on Mac still need interactive verification.

Open Plug and press **Ctrl+Shift+N** to create a Space. Start your preferred shell or coding agent, then press **Ctrl+Shift+E** to split the pane to the right. On Mac, **Command+N** creates a Space, **Command+T** opens a tab and **Command+C/V** copy and paste.

Already using herdr-app desktop? Plug connects to the same live terminals and shares Spaces, tabs and pane arrangements through herdr-core. Closing a shared pane ends its terminal in both clients.

## Make the terminal your own

*This tour shows the [source build](app/README.md). The combined Appearance panel, advanced color controls and pane header backgrounds arrived after v0.1.10.*

Open **Settings → Appearance → Theme & background**. Choose **Follow theme** for a solid background, **Gradient** for a two-color blend in each pane, or **Image** for a bundled wallpaper or your own PNG or JPEG.

**Span app** covers the sidebar, top bar and terminal panes by default. **Span panes** keeps one continuous image across the terminals. Choose **Each pane** to set how the image fits inside each terminal.

![Plug showing a request trace over a moonlit mountain landscape that extends behind the pane header](docs/screenshots/moonlight.png)

To try this look, save the [generated moonrise wallpaper](docs/screenshots/moonrise.png), choose **Image → Each pane**, set **Fit** to **Cover** and **Opacity** to **46%**, then turn on **Match background**. Plug picks colors from the artwork. Turn matching off to bring back your previous theme while keeping the image.

### Tune the background and accent separately

Expand **Theme adjustments**. **Simple** shifts both hues together and keeps status colors intact. **Advanced** gives the background and accent their own hue, saturation and brightness controls. Watch Graphite Dark turn plum, then follow the blue highlights as they shift to gold.

<p align="center">
  <img src="docs/screenshots/adjustments.gif" width="711" alt="Six sliders change Graphite Dark to a plum background with gold accents, then Reset all restores the original colors">
</p>

Plug remembers adjustments for each theme. Matched backgrounds share a separate set. Reset one slider with its arrow, or use **Reset all** to clear the six advanced values and keep your Simple hue.

## Switch machines without leaving the workspace

Add an SSH host in **Settings → Machines**. It appears in **Spaces** alongside **This computer**. Use the **+** beside a machine to create a Space there. Each Space keeps its own directory, tabs and split panes.

In this example, the route search project runs locally, the mobile client builds on **build-box**, and an agent traces a slow API on **staging**. Click **Trace slow requests** in Agents to jump to its terminal. The matching Space lights up under **staging** and the pane header shows the remote branch.

![The staging machine expanded in Spaces with API-81 Tracing selected, its working agent highlighted and a request trace in the remote terminal](docs/screenshots/machines.png)

## Find the session that needs you

The **Agents** sidebar groups sessions by activity or Space. Pin an agent you want to keep in sight. Supported tools report when they’re working, waiting for you or finished.

Open a completion notification to return to the terminal that sent it, including terminals on SSH hosts. In **Settings → Notifications**, choose which events appear inside Plug or as desktop popups, and where desktop popups appear.

Press **Ctrl+Shift+P** to search across Spaces, tabs, panes, commands and settings. Try a project name to find its running terminals without opening each tab.

<p align="center">
  <img src="docs/screenshots/palette.png" width="620" alt="Searching for route search in the Plug command palette shows the Space, tabs and individual panes">
</p>

## Arrange your terminals

Plug uses a Ghostty-based terminal renderer with Kitty graphics support. Zoom a pane to inspect an image or a long test failure, then toggle back to your split. Reopen Plug to return to your saved workspace view.

To focus on one pane, choose **Terminals** under **Settings → Appearance → Workspace → Layout**. Here’s the route search agent from the opening screenshot in a narrow window. Switch tabs along the top, or choose **Default shell** to bring back Spaces, Agents and the split view.

<p align="center">
  <img src="docs/screenshots/terminals.png" width="540" alt="The compact Terminals layout with the route search agent below the Search, Server and Git tabs">
</p>

| Action | Default shortcut |
| --- | --- |
| Switch to a Space | Alt+1 through Alt+9 |
| Create a tab | Ctrl+Shift+T |
| Split right or down | Ctrl+Shift+E or Ctrl+Shift+D |
| Move between panes | Alt+H, J, K or L |
| Toggle pane zoom | Ctrl+Shift+Z |

In the source build, **Ctrl+Home** jumps to the oldest line in terminal history. To make pane changes easier to spot, choose an effect under **Appearance → Pane focus**. The preview replays every two seconds while visible, or you can click either sample pane to try it immediately.

## Review the agent’s changes in Files & Git

Open **Files & Git** from the sidebar and expand the panel. In the route search project, the test is staged and the change to `routes.ts` is still in the working tree. The green lines show how the agent cancels the previous request when a new search starts.

![Files & Git showing a staged test and the TypeScript diff that cancels an earlier route search with AbortController](docs/screenshots/git.png)

Select lines to stage just part of the change, stage a whole hunk or open the file in the editor. Switch to **Explorer** and open `README.md` in **Preview** to check the expected results while testing the fix.

![The Atlas file tree beside a rendered Markdown guide with startup commands and a table of expected search results](docs/screenshots/files.png)

Dock Files & Git beside a terminal or open it in a separate window. The source build remembers that choice, window size and file list widths across restarts. It watches local files and checks remote files more often while agents work.

The sidebar shows the repository beside each Space and the branch in the pane header. In the workspace above, `atlas ↑1` is one commit ahead and `relay ↓1` is one behind. Plug reads local tracking information without fetching. Right-click a Space to open or create a worktree for another branch.

## Connect tickets and track sessions

Plug bundles Files & Git and three other plugins. Manage them independently in **Settings → Plugins**. Jira is off by default.

### Jira

Connect Jira Cloud and put a ticket key in a Space or tab name. Plug checks the Space name first. Hover over the badge for a summary or click it to open the ticket. Choose which project prefixes to follow and how often to refresh.

<p align="center">
  <img src="docs/screenshots/tickets.png" width="274" alt="Jira badges showing UI-26 in review, MAP-42 in progress and API-81 to do across machines">
</p>

### Agent Detection

Plug recognizes coding agents and displays their activity. To teach an agent how to work with spaces, tabs and panes, ask it to run `plug --skill` in a new local Plug terminal. On Linux and macOS use `"$PLUG_CLI" --skill`. For core terminal commands use `hc --skill`. The desktop guide is available in development builds too.

### Session Restoration

**Enabled means Plug can reopen the terminal.** The conversation may still need to be selected again. Open **Settings → Plugins → Session Restoration** to check each pane.

- **Pi and OMP** can resume conversations they registered with herdr-core.
- **Codex and Claude Code** can return to a shell on Windows. Choose **Check pane** when available, then use `codex --no-daemon resume` or `claude --resume` to pick the conversation.
- **Hermes and other agents** may also need manual recovery. Local hooks do not configure SSH hosts.

The [source build](app/README.md) includes **Experimental automatic resume** for Codex, Claude Code and available Hermes profiles in local Windows PowerShell terminals. Install the agent hook and your PowerShell profile integration in Session Restoration settings. The [bundled CLI](app/AUTOMATION.md#experimental-session-recovery) saves the conversation ID and working directory. If you switched chats or exited, the ID may be stale. Press **Esc** during the three-second countdown to skip it.

## Change the workspace while it’s running

Layouts control the shell, plugins add behavior, and themes set the colors. Edit a mod and Plug reloads it while your terminals stay connected. Mods run as trusted code, so review what you install.

### Bring a Herdr customization to Plug

Ask your coding agent to use [import-herdr-mod](app/skills/import-herdr-mod/SKILL.md) with a Herdr desktop plugin, layout or theme. The skill guides the agent through dependency discovery, native Plug implementation and isolated testing. It keeps the source intact and checks for existing user files before installation. In a Windows installation, point the agent at `resources/app/skills/import-herdr-mod/SKILL.md` beside Plug.exe.

### Create a plugin

Open **Settings > Plugins > Open authoring folder** and use that directory as your coding agent workspace. Plug supplies profile-local instructions, skills for Plugins, Layouts and Themes, and an offline SDK. See the [profile guide](app/authoring/docs/authoring.md). Run `plug mod guide --json` to locate the kit.

Start with the [plugin template](app/packages/mod-template/) and [authoring guide](app/MODDING.md), or use the [automation CLI](app/AUTOMATION.md) to create Spaces and split panes from scripts.

[Development and testing](app/README.md) · [Product spec](specs/README.md) · [Contributor instructions](AGENTS.md)
