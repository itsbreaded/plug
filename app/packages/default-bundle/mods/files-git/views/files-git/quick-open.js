export default function create(plugBindings) {
const div = plugBindings.kit.div;

const h_flex = plugBindings.base.h_flex;
const InputState = plugBindings.base.InputState;
const Scrollbar = plugBindings.base.Scrollbar;
const ScrollHandle = plugBindings.base.ScrollHandle;
const v_flex = plugBindings.base.v_flex;

const joinPath = plugBindings.module1.joinPath;

const findFolderFiles = plugBindings.module9.findFolderFiles;

const activate = plugBindings.module3.activate;
const button = plugBindings.module3.button;
const field = plugBindings.module3.field;
const message = plugBindings.module3.message;
const moveIndex = plugBindings.module3.moveIndex;


const FILE_LIMIT = 5000;
const RESULT_LIMIT = 100;
// A remote folder listing goes through a shell on the other machine; through a
// jump host the first process alone can take several seconds. Give it room, and
// more room when the person asks for another try.
const REMOTE_TIMEOUT = 45_000;
const RETRY_TIMEOUT = 180_000;

function listTimeout(context, retry) {
  if (!context.on) return retry ? 30_000 : 10_000;
  return retry ? RETRY_TIMEOUT : REMOTE_TIMEOUT;
}

function listError(error) {
  const text = String(error);
  return /took longer than|timed out|timeout/i.test(text)
    ? "The machine took too long to list this folder."
    : text;
}

class QuickOpen {
  input = InputState.new({ placeholder: "Search files or enter a path" });
  scroll = ScrollHandle.new();
  context = null;
  cache = null;

  constructor(cx, openFile, returnFocus, onClosed) {
    this.focus = cx.focus_handle();
    this.openFile = openFile;
    this.returnFocus = returnFocus;
    this.onClosed = onClosed;
    this.input.on("submit", (_event, task) => this.submit(task));
    this.input.on("change", (_event, task) => {
      this.selected = 0;
      this.scroll.scroll_to_item(0);
      task.notify();
    });
  }

  // The listing belongs to the folder, not to a poll: a remote folder's file
  // revision advances on every refresh, so keying on it would never hit.
  key(context) {
    return JSON.stringify([context.on ?? null, context.root ?? null, context.cwd]);
  }

  open(context, cx) {
    if (!context?.cwd) return;
    this.context = context;
    this.root = context.root || context.cwd;
    this.selected = 0;
    this.error = null;
    this.input.set_value("");
    this.input.focus();
    const key = this.key(context);
    const cached = this.cache?.key === key ? this.cache : null;
    const request = this.request = {};
    if (cached) {
      this.files = cached.files;
      this.limited = cached.limited;
      this.loading = false;
    } else {
      this.files = [];
      this.limited = false;
      this.loading = true;
    }
    // Show the last listing at once, but always list the folder again: files
    // added since the previous open must show up.
    this.load(context, cx, request, false);
    cx.notify();
  }

  retry(cx) {
    if (!this.context || this.loading) return;
    const context = this.context;
    const request = this.request = {};
    this.loading = true;
    this.error = null;
    this.load(context, cx, request, true);
    cx.notify();
  }

  load(context, cx, request, retry) {
    cx.spawn(async task => {
      try {
        const timeout = listTimeout(context, retry);
        const files = context.repo
          ? await context.repo.listFiles(timeout)
          : await findFolderFiles(context.cwd, context.on, { timeout });
        if (this.request !== request) return;
        const removed = new Set(context.snapshot?.changes.filter(file => file.status === "D").map(file => file.path));
        const visible = files.filter(file => !removed.has(file));
        const limited = visible.length > FILE_LIMIT;
        this.files = visible.slice(0, FILE_LIMIT);
        this.limited = limited;
        this.cache = { key: this.key(context), files: this.files, limited };
      } catch (error) {
        if (this.request === request) this.error = listError(error);
      } finally {
        if (this.request === request) {
          this.loading = false;
          task.notify();
        }
      }
    });
  }

  close(cx, restoreFocus = true) {
    this.request = null;
    this.context = null;
    this.input.blur();
    this.onClosed?.();
    if (restoreFocus) this.returnFocus();
    cx.notify();
  }

  filtered() {
    const query = this.input.value().trim().toLowerCase().replace(/\\/g, "/");
    if (!query) return this.files;
    const words = query.split(/\s+/);
    return this.files.filter(path => words.every(word => path.toLowerCase().includes(word)))
      .sort((a, b) => Number(b.split("/").pop().toLowerCase().startsWith(query)) - Number(a.split("/").pop().toLowerCase().startsWith(query)));
  }

  matches() {
    return this.filtered().slice(0, RESULT_LIMIT);
  }

  choose(path, cx) {
    const context = this.context;
    const full = /^(\/|[A-Z]:[\\/]|\\\\)/i.test(path) ? path : joinPath(this.root, path);
    this.close(cx, false);
    this.openFile(context, full, cx);
  }

  submit(cx) {
    const path = this.matches()[this.selected] || this.input.value().trim();
    if (this.context && path) this.choose(path, cx);
  }

  keyCommand(event, cx) {
    if (event.key === "escape") this.close(cx);
    else if (["up", "down"].includes(event.key)) {
      const next = moveIndex(this.selected, event.key, this.matches().length);
      if (next >= 0) this.scroll.scroll_to_item(next);
      this.selected = next;
      cx.notify();
    } else return;
    cx.stop_propagation();
  }

  render(palette, placement) {
    const all = this.filtered();
    const matches = all.slice(0, RESULT_LIMIT);
    return v_flex().id("quick-open").track_focus(this.focus).on_key_down((event, cx) => this.keyCommand(event, cx))
      .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
      .on_scroll_wheel((_e, cx) => cx.stop_propagation())
      .absolute().left(placement.left).top(placement.top).w(placement.width).max_h(340)
      .border_1().border_color(palette.accent).rounded(6).bg(palette.popover).p(8).gap(4)
      .child(h_flex().gap(4).items_center().child(field("quick-open-query", this.input, palette))
        .child(button("quick-open-close", "Esc", palette, (_event, cx) => this.close(cx), false, "Close Go to File")))
      .when(this.limited, node => node.child(message(`Showing files from the first ${FILE_LIMIT} paths`, palette)))
      .when(all.length > RESULT_LIMIT, node => node.child(message(`Showing the first ${RESULT_LIMIT} of ${all.length} matches`, palette)))
      .when(!!this.error && !matches.length, node => node.child(h_flex().gap(6).items_center()
        .child(div().flex_1().min_w(0).text_size(11.5).text_color(palette.dim).child(this.error))
        .child(button("quick-open-retry", "Retry", palette, (_event, cx) => this.retry(cx), false, "List this folder again"))))
      .when(!this.error && !matches.length, node => node.child(message(this.loading ? "Finding files…" : "No matching files · Enter opens the typed path", palette)))
      .when(!!matches.length, node => node.child(div().relative()
        .child(v_flex().id("quick-open-list").max_h(240).overflow_y_scroll().track_scroll(this.scroll)
          .children(matches.map((path, index) => activate(h_flex().id(`quick-file-${path}`).px(6).h(24).gap(6).items_center().cursor_pointer()
            .when(this.selected === index, row => row.bg(palette.selected)).hover(style => style.bg(palette.hover)).tooltip(path)
            .child(div().min_w(0).truncate().child(path.split("/").pop()))
            .when(path.includes("/"), row => row.child(div().flex_1().min_w(0).truncate().text_color(palette.dim).child(path.slice(0, path.lastIndexOf("/"))))),
          path, (_event, cx) => this.choose(path, cx)))))
        .child(Scrollbar.vertical("quick-open-list").mode("always").absolute().inset_0())));
  }
}

return { QuickOpen: QuickOpen };
}
