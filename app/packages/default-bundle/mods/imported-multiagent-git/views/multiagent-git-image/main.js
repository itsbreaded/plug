export default function create(plugBindings) {
const View = plugBindings.kit.View;
const div = plugBindings.kit.div;
const image = plugBindings.kit.image;

const h_flex = plugBindings.base.h_flex;

const appHome = plugBindings.actions.appHome;
const closeOverlay = plugBindings.actions.closeOverlay;
const exec = plugBindings.actions.exec;
const notify = plugBindings.actions.notify;
const props = () => plugBindings.props;
const settings = plugBindings.actions.settings;
const theme = plugBindings.actions.theme;
const window = plugBindings.actions.window;


const MIN_ZOOM = 0.05;
const MAX_ZOOM = 8;
const TOOLBAR_HEIGHT = 36;

const quote = value => `'${String(value ?? "").replace(/'/g, "''")}'`;
const appleQuote = value => `"${String(value ?? "").replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

function platform() {
  return window()?.platform ?? "linux";
}

function sanitizeName(value) {
  return String(value ?? "").replace(/[\\/:*?"<>|\x00-\x1f\x7f]/g, "_").trim().slice(0, 160);
}

function saveParts(path, fileName) {
  const name = sanitizeName(fileName) || "image";
  const fromPath = /\.[a-z0-9]{1,8}$/i.exec(String(path ?? ""))?.[0] ?? ".png";
  const ext = /\.[a-z0-9]{1,8}$/i.exec(name)?.[0] ?? fromPath;
  const base = (name.replace(/\.[^.]*$/, "") || "image").slice(0, 120) || "image";
  return { base, ext: ext.toLowerCase() };
}

const CLIPBOARD_MIMES = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
  ".svg": "image/svg+xml",
};

function clipboardMime(path) {
  const ext = /\.[a-z0-9]+$/i.exec(String(path ?? ""))?.[0]?.toLowerCase();
  return CLIPBOARD_MIMES[ext] ?? "image/png";
}

async function copyImage(source, name, cx) {
  const p = platform();
  try {
    let result;
    if (p === "windows") {
      result = await exec("powershell", ["-NoProfile", "-STA", "-Command",
        "Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing; " +
        `$img = [System.Drawing.Image]::FromFile(${quote(source)}); try { ` +
        "[System.Windows.Forms.Clipboard]::SetImage($img) } finally { $img.Dispose() }"], { timeout: 20000 });
    } else if (p === "macos") {
      result = await exec("osascript", ["-e",
        `set the clipboard to (read (POSIX file ${appleQuote(source)}) as picture)`], { timeout: 20000 });
    } else {
      const mime = clipboardMime(source);
      try {
        result = await exec("sh", ["-c",
          `if command -v wl-copy >/dev/null 2>&1; then wl-copy --type ${mime} < "$1"; ` +
          `else xclip -selection clipboard -t ${mime} -i "$1"; fi`, "copy-image", source], { timeout: 20000 });
      } catch (error) {
        result = await exec("sh", ["-c", 'xclip -selection clipboard -t image/png -i "$1"', "copy-image", source],
          { timeout: 20000 });
      }
    }
    if (result?.code !== 0) throw new Error(result?.stderr?.trim() || "The clipboard command failed");
    notify({ title: "Image copied", body: name });
  } catch {
    // A platform without an image clipboard still gets something usable.
    try { cx.write_to_clipboard(source); } catch {}
    notify({ title: "Copied the file path", body: "The image could not be placed on the clipboard.", level: "warning" });
  }
}

async function downloadImage(source, name) {
  const { base, ext } = saveParts(source, name);
  const p = platform();
  let result;
  try {
    if (p === "windows") {
      result = await exec("powershell", ["-NoProfile", "-Command",
        "$ErrorActionPreference = 'Stop'; " +
        "$dir = Join-Path $env:USERPROFILE 'Downloads'; " +
        "if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir | Out-Null }; " +
        `$src = ${quote(source)}; $base = ${quote(base)}; $ext = ${quote(ext)}; ` +
        "$dest = Join-Path $dir ($base + $ext); $i = 2; " +
        "while (Test-Path -LiteralPath $dest) { $dest = Join-Path $dir ($base + ' (' + $i + ')' + $ext); $i++ }; " +
        "Copy-Item -LiteralPath $src -Destination $dest; " +
        "[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); [Console]::Write($dest)"], { timeout: 20000 });
    } else {
      result = await exec("sh", ["-c",
        'dir="$HOME/Downloads"; mkdir -p "$dir"; base="$1"; ext="$2"; src="$3"; dest="$dir/$base$ext"; i=2; ' +
        'while [ -e "$dest" ]; do dest="$dir/$base ($i)$ext"; i=$((i+1)); done; ' +
        'cp "$src" "$dest" && printf "%s" "$dest"',
        "download-image", base, ext, source], { timeout: 20000 });
    }
    if (result?.code !== 0) throw new Error(result?.stderr?.trim() || "The copy failed");
    notify({ title: "Image downloaded", body: result?.stdout?.trim() || "Downloads" });
  } catch (error) {
    notify({ title: "Cannot download image", body: String(error), level: "warning" });
  }
}

// Full-window transparent lightbox for a Markdown preview image.
class ImageViewer extends View {
  init(_imageProps, cx) {
    this.zoom = null;
    this.pan = { x: 0, y: 0 };
    this.size = null;
    this.imagePath = null;
    this.dragging = null;
    this.handle = cx.focus_handle();
    this.handle.focus();
  }

  fitScale(width, height) {
    if (!this.size || !(width > 0) || !(height > 0)) return 0;
    return Math.max(0.01, Math.min(1, (this.size.width - 64) / width, (this.size.height - 128) / height));
  }

  scaleFor(width, height) {
    return this.zoom ?? this.fitScale(width, height);
  }

  clampPan(width, height, scale) {
    if (!this.size) return;
    const x = Math.max(0, (width * scale - this.size.width) / 2);
    const y = Math.max(0, (height * scale - this.size.height) / 2);
    this.pan.x = Math.max(-x, Math.min(x, this.pan.x));
    this.pan.y = Math.max(-y, Math.min(y, this.pan.y));
  }

  anchor(event) {
    const point = event?.local_position;
    if (!point) return null;
    const zoom = settings().zoom || 1;
    return { x: point.x / zoom, y: point.y / zoom };
  }

  zoomBy(factor, where, width, height, cx) {
    const current = this.scaleFor(width, height);
    if (!(current > 0)) return;
    const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, current * factor));
    if (Math.abs(next - current) < 1e-4) return;
    if (this.size) {
      const x = where?.x ?? this.size.width / 2;
      const y = where?.y ?? this.size.height / 2;
      const px = x - this.size.width / 2;
      const py = y - this.size.height / 2;
      const u = (px - this.pan.x) / current;
      const v = (py - this.pan.y) / current;
      this.pan.x = px - u * next;
      this.pan.y = py - v * next;
    }
    this.zoom = next;
    this.clampPan(width, height, next);
    cx.notify();
  }

  fit(cx) {
    this.zoom = null;
    this.pan = { x: 0, y: 0 };
    cx.notify();
  }

  actual(cx) {
    this.zoom = 1;
    this.pan = { x: 0, y: 0 };
    cx.notify();
  }

  dismiss(overlay) {
    if (overlay) closeOverlay(overlay);
  }

  button(id, label, action, t, active = false) {
    return div().id(id).px(8).py(3).rounded(4).cursor_pointer().text_size(11)
      .bg(active ? t.selected : t.raised).text_color(active ? t.foreground : t.muted)
      .hover(element => element.bg(t.hover))
      .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
      .on_click(action)
      .child(label);
  }

  render(cx) {
    const t = theme();
    const imageProps = props();
    const { path, width = 0, height = 0, name = "", fileName = "", overlay } = imageProps ?? {};
    const zoom = settings().zoom || 1;
    const naturalWidth = Number(width) > 0 ? Number(width) : 0;
    const naturalHeight = Number(height) > 0 ? Number(height) : 0;
    if (this.imagePath !== path) {
      this.imagePath = path;
      this.zoom = null;
      this.pan = { x: 0, y: 0 };
      this.size = null;
    }
    const scale = this.scaleFor(naturalWidth, naturalHeight);
    const percent = Math.round(scale * 100);
    const title = `${name || fileName || "Image"}${scale > 0 ? ` · ${percent}%` : ""}`;
    const source = path ? `${appHome()}/${path}` : "";
    const controls = div().absolute().top(12).left(0).right(0).flex().justify_center()
      .child(h_flex().id("multiagent-git-image-toolbar").items_center().gap(6).px(10).py(6).rounded(9)
        .bg(t.popover).border_1().border_color(t.border)
        .on_mouse_down("left", (_event, task) => task.stop_propagation())
        .child(div().min_w(0).max_w(360).truncate().text_size(11.5).text_color(t.muted).child(title))
        .child(this.button("multiagent-git-image-zoom-out", "−",
          (_event, task) => this.zoomBy(1 / 1.25, null, naturalWidth, naturalHeight, task), t))
        .child(this.button("multiagent-git-image-fit", "Fit",
          (_event, task) => this.fit(task), t, this.zoom === null))
        .child(this.button("multiagent-git-image-zoom-in", "+",
          (_event, task) => this.zoomBy(1.25, null, naturalWidth, naturalHeight, task), t))
        .child(this.button("multiagent-git-image-actual", "1:1",
          (_event, task) => this.actual(task), t, this.zoom === 1))
        .child(this.button("multiagent-git-image-copy", "Copy",
          (_event, task) => task.spawn(async () => { if (source) await copyImage(source, fileName || name, task); }), t))
        .child(this.button("multiagent-git-image-download", "Download",
          (_event, task) => task.spawn(async () => { if (source) await downloadImage(source, fileName || name); }), t))
        .child(this.button("multiagent-git-image-close", "Close", () => this.dismiss(overlay), t)));
    const root = div().id("multiagent-git-image-overlay").size_full().relative().bg("#00000000")
      .track_focus(this.handle)
      .on_size_change((size, task) => {
        const next = { width: Math.round(size.width / zoom), height: Math.round(size.height / zoom) };
        if (this.size?.width === next.width && this.size.height === next.height) return;
        this.size = next;
        if (this.zoom === null) this.pan = { x: 0, y: 0 };
        else this.clampPan(naturalWidth || 1, naturalHeight || 1, this.zoom);
        task.notify();
      })
      .on_scroll_wheel((event, task) => {
        const delta = event.delta?.y ?? 0;
        if (!delta) return;
        const factor = Math.max(0.5, Math.min(2, Math.exp(delta * 0.002)));
        this.zoomBy(factor, this.anchor(event), naturalWidth, naturalHeight, task);
        task.stop_propagation();
      })
      .on_pinch((event, task) => {
        const factor = Math.max(0.5, Math.min(2, 1 + (event.delta ?? 0)));
        this.zoomBy(factor, this.anchor(event), naturalWidth, naturalHeight, task);
        task.stop_propagation();
      })
      .on_mouse_down("left", (_event, task) => { this.dismiss(overlay); task.stop_propagation(); })
      .on_key_down((event, task) => {
        const key = event.key;
        if (key === "escape") { this.dismiss(overlay); task.stop_propagation(); }
        else if (key === "+" || key === "=") { this.zoomBy(1.25, null, naturalWidth, naturalHeight, task); task.stop_propagation(); }
        else if (key === "-") { this.zoomBy(1 / 1.25, null, naturalWidth, naturalHeight, task); task.stop_propagation(); }
        else if (key === "0") { this.fit(task); task.stop_propagation(); }
        else if (key === "1") { this.actual(task); task.stop_propagation(); }
      })
      .on_window_mouse_move((event, task) => {
        if (!this.dragging) return;
        if (event.pressed_button !== "left") { this.dragging = null; return; }
        const scaling = settings().zoom || 1;
        this.pan.x = this.dragging.panX + (event.position.x - this.dragging.x) / scaling;
        this.pan.y = this.dragging.panY + (event.position.y - this.dragging.y) / scaling;
        this.clampPan(naturalWidth || 1, naturalHeight || 1, scale);
        task.notify();
      })
      .on_window_mouse_up("left", () => { this.dragging = null; })
      .child(controls);
    if (!path || !naturalWidth || !naturalHeight || scale <= 0) return root;
    const displayWidth = naturalWidth * scale;
    const displayHeight = naturalHeight * scale;
    const left = this.size ? this.size.width / 2 + this.pan.x - displayWidth / 2 : 0;
    const top = this.size ? this.size.height / 2 + this.pan.y - displayHeight / 2 : 0;
    const picture = div().id("multiagent-git-image-picture")
      .absolute().left(left).top(top).w(displayWidth).h(displayHeight).flex_none()
      .cursor_pointer()
      .on_mouse_down("left", (event, task) => {
        this.handle.focus();
        this.dragging = { x: event.position.x, y: event.position.y, panX: this.pan.x, panY: this.pan.y };
        task.stop_propagation();
      })
      .on_click((event, task) => {
        if (event.click_count !== 2) return;
        if (this.zoom === null) this.actual(task);
        else this.fit(task);
      })
      .child(image(path).size_full().flex_none().accessibility_label(name || fileName || "Image"));
    return root.child(picture);
  }
}

return { default: ImageViewer };
}
