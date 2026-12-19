export default function create(plugBindings) {
// HTML in a real browser pane inside Herdr.
//
// Mods cannot host a WebView; the vendored herdr-web-browser host renders a
// real Chromium through terminal graphics in a Herdr pane. The page and its
// relative assets are served by a local proxy, so the same flow works for a
// local folder or a space on another machine without truncating files.
const agents = plugBindings.actions.agents;
const appHome = plugBindings.actions.appHome;
const exec = plugBindings.actions.exec;
const notify = plugBindings.actions.notify;
const panes = plugBindings.actions.panes;
const readTextFile = plugBindings.actions.readTextFile;
const run = plugBindings.actions.run;
const spaces = plugBindings.actions.spaces;
const window = plugBindings.actions.window;
const writeTextFile = plugBindings.actions.writeTextFile;

const leafName = plugBindings.module1.leafName;
const parentDirectory = plugBindings.module1.parentDirectory;

const psLiteral = plugBindings.module8.psLiteral;


const BUNDLE = "mods/multiagent-git/browser";
let activeBrowser = null;
let browserRequestSeq = 0;

function bundlePath(name) {
  return `${appHome().replace(/[\\/]+$/, "")}/${BUNDLE}/${name}`;
}

function available() {
  return window()?.platform === "windows";
}

function launcher() {
  return bundlePath("launch.cmd");
}

function removeFile(path) {
  if (!path) return Promise.resolve();
  return exec("powershell", ["-NoProfile", "-Command",
    `Remove-Item -LiteralPath ${psLiteral(path)} -Force -ErrorAction SilentlyContinue`]).catch(() => {});
}

async function startTerminal(argv) {
  const result = await exec("hc", ["run", "--bg", "--json", "--keep", "--", ...argv]);
  if (result.code !== 0) throw new Error(result.stderr.trim() || "hc run failed");
  const address = JSON.parse(result.stdout).address;
  if (!address) throw new Error("The browser terminal returned no address");
  return address;
}

function sameDir(a, b) {
  return typeof a === "string" && typeof b === "string"
    && a.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase()
      === b.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
}

async function waitForPane(task, marker, before) {
  for (let attempt = 0; attempt < 60; attempt++) {
    const found = panes().find(item => item.terminal && sameDir(item.cwd, marker))
      // The marker folder can be normalized or not applied yet; a pane that
      // did not exist before the launch is the one we opened.
      ?? panes().find(item => item.terminal && !before.has(item.pane));
    if (found) return found;
    await new Promise(resolve => task.timer.after(100, resolve));
  }
  return null;
}

async function waitForPort(task, path) {
  for (let attempt = 0; attempt < 80; attempt++) {
    const text = await readTextFile(path);
    if (text && /^\d+$/.test(text.trim())) return Number(text.trim());
    await new Promise(resolve => task.timer.after(100, resolve));
  }
  throw new Error("The local browser server did not start");
}

// Every agent pane in the active space, for the Notes panel's picker. The
// default is the focused/ready agent in the active tab; the person can choose
// another pane before sending.
function deliveryTargets(hostTerminal, sourcePane = null) {
  const space = spaces().find(item => item.active);
  const tab = space?.tabs.find(item => item.active)?.id;
  const available = agents().filter(agent =>
    agent.space === space?.id
    && agent.address !== hostTerminal
    && agent.app !== "herdr-web-browser");
  const sourceAgent = sourcePane && available.find(agent =>
    agent.pane === sourcePane.pane || agent.address === sourcePane.terminal);
  const rank = agent => (agent.focused ? 0 : 4)
    + (agent.status === "idle" || agent.status === "done" ? 0 : 2)
    + (agent.tab === tab ? 0 : 1);
  return available.sort((a, b) => a === sourceAgent ? -1 : b === sourceAgent ? 1 : rank(a) - rank(b)).map(agent => {
    const label = agent.pane_name || agent.title || agent.app || agent.address;
    const detail = [
      agent.app || "agent",
      `${agent.space_name || "space"}/${agent.tab_name || "tab"}${agent.tab === tab ? " (active)" : ""}`,
      agent.status,
      agent.address,
    ].join(" · ");
    return { address: agent.address, label, detail };
  });
}

async function deliverAnnotations(raw, document, allowedTargets, task) {
  let payload;
  try { payload = JSON.parse(raw); } catch { return; }
  const notes = Array.isArray(payload?.annotations)
    ? payload.annotations.filter(n => n && typeof n.quote === "string" && typeof n.comment === "string" && n.quote.trim() && n.comment.trim()).slice(0, 200)
    : [];
  if (!notes.length) return;
  // Notes can contain private review comments. The picker sends one deliberate
  // target; accept only an address offered for this preview and still present.
  const allowed = new Set(Array.isArray(allowedTargets) ? allowedTargets.map(item => item.address) : []);
  const targetAddress = typeof payload?.target === "string" ? payload.target : "";
  const target = targetAddress && allowed.has(targetAddress)
    && agents().find(agent => agent.address === targetAddress);
  if (!target) {
    notify({ title: "Notes not sent", body: "Choose an agent pane in the Notes panel, then send again.", level: "warning" });
    return;
  }
  // Keep the host's own Send actions pointed at the chosen pane too.
  try {
    const pointed = await exec(bundlePath("herdr-web-browser.exe"), ["target", target.address]);
    if (pointed.code !== 0) throw new Error(pointed.stderr.trim() || "target command failed");
  } catch (error) {
    notify({ title: "Browser target not updated", body: String(error), level: "warning" });
  }
  const where = document.on ? `${document.path} on ${document.on}` : document.path;
  const message = [`Review notes for ${where}:`, ...notes.map((note, index) => `${index + 1}. "${note.quote.slice(0, 2000)}" - ${note.comment.slice(0, 2000)}`)].join("\n");
  const result = await exec("hc", ["send", target.address, message]);
  if (result.code !== 0) {
    notify({ title: "Could not send notes", body: result.stderr.trim() || "hc send failed", level: "error" });
    return;
  }
  notify({ title: "Notes sent", body: `${notes.length} note${notes.length === 1 ? "" : "s"} to ${target.app || target.address}.`, level: "success" });
  task.notify();
}

const browserPreviewMethods = {
  async openBrowserPreview(document, cx) {
    if (!document || this.selected !== document || this.access) return;
    if (activeBrowser?.document === document) {
      notify({ title: "Preview is open", body: "Close its pane, or run Close HTML preview.", level: "info" });
      return;
    }
    if (!available()) {
      notify({ title: "Browser pane unavailable", body: "The bundled browser host is Windows x64.", level: "warning" });
      return;
    }
    if (this.dirty(document)) {
      notify({ title: "Unsaved changes", body: "Save the file before previewing it in the browser.", level: "warning" });
      return;
    }
    if (document.conflict) {
      notify({ title: "Conflict", body: "Resolve the file conflict before previewing it.", level: "warning" });
      return;
    }
    // The browser preview opens directly; the sandbox protects the local
    // proxy, and the system-browser action keeps its own confirmation.
    // Close the previous preview first; that also cancels any pending launch.
    this.closeBrowserPreview(cx);
    const request = ++browserRequestSeq;
    this.browserStatus = document.on ? `Opening preview from ${document.on}…` : "Opening preview…";
    cx.notify();
    cx.spawn(async task => {
      let serverTerminal = null, hostTerminal = null, hostPane = null, port = null, marker = null;
      const beforePanes = new Set(panes().map(item => item.pane));
      const slash = value => value.replace(/\\/g, "/").replace(/\/+$/, "");
      const folder = parentDirectory(document.path) || document.path;
      const filePath = slash(document.path);
      const repoRoot = this.root && slash(this.root);
      // Keep ../assets and root-relative /assets working when the repository
      // is the trusted root; otherwise the file's own folder is the root.
      const under = repoRoot && (filePath.toLowerCase() === repoRoot.toLowerCase()
        || filePath.toLowerCase().startsWith(`${repoRoot.toLowerCase()}/`));
      const dir = under ? this.root : folder;
      const rel = under ? filePath.slice(repoRoot.length).replace(/^\/+/, "") : leafName(document.path);
      const stamp = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      const portFile = `${appHome().replace(/[\\/]+$/, "")}/.html-browser-${stamp}.port`;
      const resultFile = `${appHome().replace(/[\\/]+$/, "")}/.html-browser-${stamp}.json`;
      const targetsFile = `${appHome().replace(/[\\/]+$/, "")}/.html-browser-${stamp}.targets.json`;
      try {
        // The pane the preview is split from is the default note target.
        const space = spaces().find(item => item.active);
        const tab = space?.tabs.find(item => item.active)?.id;
        const targetPane = panes().find(item => item.tab === tab && item.focused)
          ?? panes().find(item => item.tab === tab);
        const targets = deliveryTargets(null, targetPane);
        await writeTextFile(targetsFile, JSON.stringify(targets)).catch(() => {});
        serverTerminal = await startTerminal([
          "node", bundlePath("server.js"),
          "--machine", document.on || "",
          "--dir", dir,
          "--file", rel,
          "--port-file", portFile,
          "--result-file", resultFile,
          "--targets", JSON.stringify(targets),
          "--targets-file", targetsFile,
        ]);
        port = await waitForPort(task, portFile);
        if (request !== browserRequestSeq) {
          run("terminal.kill", { terminal: serverTerminal });
          await removeFile(portFile);
          return;
        }
        const url = `http://127.0.0.1:${port}/view?doc=${encodeURIComponent(rel)}`;
        // Open the host in a pane in the active tab. The pane header's close
        // button is Herdr's own, so the preview no longer depends on a custom
        // window-titlebar signal.
        marker = `${appHome().replace(/[\\/]+$/, "")}/.html-browser-${stamp}`;
        const made = await exec("node", ["-e", `require("fs").mkdirSync(${JSON.stringify(marker)},{recursive:true})`]);
        if (made.code !== 0) throw new Error(made.stderr.trim() || "could not create the browser pane folder");
        // The Preview control is often clicked while the Files & Git mod block
        // has focus, where an implicit split has no pane. Target the active
        // tab's own pane explicitly first.
        const argv = ["cmd", "/c", launcher(), url];
        if (targetPane) {
          run("pane.focus", { pane: targetPane.pane });
          run("terminal.open", { argv, folder: marker, place: "right" });
        } else {
          run("tab.new", { argv, folder: marker, focus: true });
        }
        const opened = await waitForPane(task, marker, beforePanes);
        if (!opened) throw new Error("The browser pane did not open");
        const pane = opened.pane;
        hostPane = pane;
        hostTerminal = opened.terminal;
        run("pane.rename", { pane, name: leafName(document.path) });
        // The live view handles left clicks and scrolling only. Keep Herdr's
        // terminal right-click menu available instead of routing it to a view
        // that ignores it.
        run("terminal.right_click", { terminal: hostTerminal, to: "menu" });
        // The host's own Send actions target its sticky agent. Point that at a
        // real ready agent, not the browser terminal itself.
        const target = targets[0] ? agents().find(agent => agent.address === targets[0].address) : null;
        if (target) {
          try {
            const pointed = await exec(bundlePath("herdr-web-browser.exe"), ["target", target.address]);
            if (pointed.code !== 0) throw new Error(pointed.stderr.trim() || "target command failed");
          } catch (error) {
            notify({ title: "Browser target not set", body: `The host's own Send actions will not reach an agent: ${String(error)}`, level: "warning" });
          }
        } else {
          notify({ title: "No agent target", body: "No ready agent in the active tab or space; the browser host's own Send actions will not reach one.", level: "warning" });
        }
        if (request !== browserRequestSeq) {
          run("pane.close", { pane: hostPane });
          run("terminal.kill", { terminal: serverTerminal });
          await removeFile(portFile);
          return;
        }
        activeBrowser = { pane, hostTerminal, serverTerminal, portFile, resultFile, targetsFile, marker, document, request, target, targets };
        this.browserStatus = null;
        task.notify();
        // Collect notes while the pane exists. Closing the pane (its header
        // button, tab close or pane.close) ends the host; this loop then stops
        // the hidden proxy and removes its files.
        for (;;) {
          if (activeBrowser?.request !== request) return;
          if (!panes().some(item => item.pane === pane)) {
            this.closeBrowserPreview(task);
            return;
          }
          const liveTargets = deliveryTargets(hostTerminal, targetPane);
          if (JSON.stringify(liveTargets) !== JSON.stringify(activeBrowser?.targets ?? [])) {
            activeBrowser.targets = liveTargets;
            await writeTextFile(targetsFile, JSON.stringify(liveTargets)).catch(() => {});
          }
          const raw = await readTextFile(resultFile);
          if (raw) {
            await removeFile(resultFile);
            await deliverAnnotations(raw, document, activeBrowser?.targets ?? [], task);
          }
          await new Promise(resolve => task.timer.after(500, resolve));
        }
      } catch (error) {
        // A failure before the pane is recorded must not leave the launched
        // browser pane behind. Close the new pane (or the one we found), then
        // the hidden proxy.
        const stray = hostPane
          ? panes().find(item => item.pane === hostPane)
          : panes().find(item => item.terminal && !beforePanes.has(item.pane));
        if (stray) run("pane.close", { pane: stray.pane });
        else if (hostTerminal) run("terminal.kill", { terminal: hostTerminal });
        if (serverTerminal) run("terminal.kill", { terminal: serverTerminal });
        await removeFile(portFile);
        await removeFile(resultFile);
        await removeFile(targetsFile);
        if (marker) await exec("powershell", ["-NoProfile", "-Command", `Remove-Item -LiteralPath ${psLiteral(marker)} -Recurse -Force -ErrorAction SilentlyContinue`]).catch(() => {});
        this.browserStatus = `Could not open the preview: ${String(error)}`;
        task.notify();
        notify({ title: "Could not open the browser", body: String(error), level: "error" });
      }
    });
  },

  closeBrowserPreview(cx) {
    browserRequestSeq++;
    this.browserStatus = null;
    const live = activeBrowser;
    activeBrowser = null;
    if (!live) return;
    if (live.pane && panes().some(item => item.pane === live.pane)) {
      run("pane.close", { pane: live.pane });
    }
    run("terminal.kill", { terminal: live.serverTerminal });
    removeFile(live.portFile);
    removeFile(live.resultFile);
    removeFile(live.targetsFile);
    if (live.marker) {
      exec("powershell", ["-NoProfile", "-Command",
        `Remove-Item -LiteralPath ${psLiteral(live.marker)} -Recurse -Force -ErrorAction SilentlyContinue`]).catch(() => {});
    }
  },
};

return { browserPreviewMethods: browserPreviewMethods };
}
