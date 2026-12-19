import { createWorker } from '../../workers.js';
export default function create(plugBindings) {
  const UI = plugBindings.ui;

  const joinPath = plugBindings.paths.joinPath;

  const findFolderFiles = plugBindings.fileAccess.findFolderFiles;

  const activate = plugBindings.widgets.activate;
  const button = plugBindings.widgets.button;
  const field = plugBindings.widgets.field;
  const message = plugBindings.widgets.message;
  const moveIndex = plugBindings.widgets.moveIndex;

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
      ? 'The machine took too long to list this folder.'
      : text;
  }

  class QuickOpen {
    input = UI.fieldState({ placeholder: 'Search files or enter a path' });
    scroll = UI.target();
    context = null;
    cache = null;

    constructor(cx, openFile, returnFocus, onClosed) {
      this.focus = cx.focus_handle();
      const cleanup = cx.cleanup;
      cx.cleanup = () => {
        this.request = null;
        this.stopSearch();
        cleanup?.();
      };
      this.openFile = openFile;
      this.returnFocus = returnFocus;
      this.onClosed = onClosed;
      this.input.on('submit', (_event, task) => this.submit(task));
      this.input.on('change', (_event, task) => {
        // A queued Enter applies only to the query that was submitted.
        this.pendingSubmit = false;
        this.selected = 0;
        this.scroll.scroll_to_item(0);
        this.search(task);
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
      this.stopSearch();
      this.input.set_value('');
      this.input.focus();
      const key = this.key(context);
      const cached = this.cache?.key === key ? this.cache : null;
      const request = (this.request = {});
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
      const request = (this.request = {});
      this.loading = true;
      this.error = null;
      this.load(context, cx, request, true);
      cx.notify();
    }

    load(context, cx, request, retry) {
      cx.spawn(async (task) => {
        try {
          const timeout = listTimeout(context, retry);
          const files = context.repo
            ? await context.repo.listFiles(timeout)
            : await findFolderFiles(context.cwd, context.on, { timeout });
          if (this.request !== request) return;
          const removed = new Set(
            context.snapshot?.changes.filter((file) => file.status === 'D').map((file) => file.path),
          );
          const visible = files.filter((file) => !removed.has(file));
          const limited = visible.length > FILE_LIMIT;
          this.files = visible.slice(0, FILE_LIMIT);
          this.limited = limited;
          this.search(task);
          this.cache = { key: this.key(context), files: this.files, limited };
        } catch (error) {
          if (this.request === request) this.error = listError(error);
        } finally {
          if (this.request === request) {
            this.loading = false;
            if (this.pendingSubmit && !this.error && !this.job) this.submit(task);
            task.notify();
          }
        }
      });
    }

    close(cx, restoreFocus = true) {
      this.stopSearch();
      this.request = null;
      this.context = null;
      this.input.blur();
      this.onClosed?.();
      if (restoreFocus) this.returnFocus();
      cx.notify();
    }

    stopSearch() {
      this.job = null;
      this.worker?.terminate();
      this.worker = this.indexed = null;
      this.matchesFound = null;
      this.pendingSubmit = false;
    }

    async search(cx) {
      const query = this.input.value().trim().replace(/\\/g, '/');
      const job = (this.job = {});
      this.matchesFound = null;
      if (!query || !this.files.length) {
        this.job = null;
        return;
      }
      try {
        const worker = this.worker ?? (await createWorker('search'));
        if (job !== this.job || cx.stopped) {
          if (worker !== this.worker) worker.terminate();
          return;
        }
        this.worker = worker;
        const request = (this.sequence = (this.sequence ?? 0) + 1);
        worker.onmessage = ({ data }) => {
          if (this.job !== job || data.request !== request || cx.stopped) return;
          this.job = null;
          this.matchesFound = data;
          if (this.pendingSubmit) this.submit(cx);
          cx.notify();
        };
        worker.onerror = () => {
          if (this.job !== job) return;
          this.stopSearch();
          this.error = 'File search failed. Retry to rebuild the index.';
          cx.notify();
        };
        worker.postMessage({
          query,
          request,
          limit: RESULT_LIMIT,
          files: this.indexed === this.files ? undefined : this.files,
        });
        this.indexed = this.files;
      } catch (error) {
        if (this.job !== job) return;
        this.stopSearch();
        this.error = String(error);
        cx.notify();
      }
    }

    matches() {
      return this.input.value().trim() ? (this.matchesFound?.paths ?? []) : this.files.slice(0, RESULT_LIMIT);
    }

    choose(path, cx) {
      const context = this.context;
      const full = /^(\/|[A-Z]:[\\/]|\\\\)/i.test(path) ? path : joinPath(this.root, path);
      this.close(cx, false);
      this.openFile(context, full, cx);
    }

    submit(cx) {
      if (this.job || this.loading) {
        this.pendingSubmit = true;
        return;
      }
      const path = this.matches()[this.selected] || this.input.value().trim();
      if (this.context && path) this.choose(path, cx);
    }

    keyCommand(event, cx) {
      if (event.key === 'escape') this.close(cx);
      else if (['up', 'down'].includes(event.key)) {
        const next = moveIndex(this.selected, event.key, this.matches().length);
        if (next >= 0) this.scroll.scroll_to_item(next);
        this.selected = next;
        cx.notify();
      } else return;
      cx.stop_propagation();
    }

    render(palette, placement) {
      const matches = this.matches();
      const total = this.input.value().trim() ? (this.matchesFound?.count ?? 0) : this.files.length;
      return UI.h(
        'div',
        {
          'data-files-id': 'quick-open',
          tabIndex: -1,
          onKeyDown: UI.bind((event, cx) => this.keyCommand(event, cx)),
          onMouseDown: UI.bind((_event, cx) => cx.stop_propagation(), 'left'),
          onWheel: UI.bind((_e, cx) => cx.stop_propagation()),
          ref: UI.attach(this.focus),
          style: {
            display: 'flex',
            flexDirection: 'column',
            position: 'absolute',
            left: placement.left,
            top: placement.top,
            width: placement.width,
            maxHeight: 340,
            border: '1px solid',
            borderColor: palette.accent,
            borderRadius: 6,
            background: palette.popover,
            padding: 8,
            gap: 4,
          },
        },
        UI.h(
          'div',
          { style: { display: 'flex', gap: 4, alignItems: 'center' } },
          field('quick-open-query', this.input, palette),
          button('quick-open-close', 'Esc', palette, (_event, cx) => this.close(cx), false, 'Close Go to File'),
        ),
        this.limited ? message(`Showing files from the first ${FILE_LIMIT} paths`, palette) : null,
        total > RESULT_LIMIT ? message(`Showing the first ${RESULT_LIMIT} of ${total} matches`, palette) : null,
        !!this.error && !matches.length
          ? UI.h(
              'div',
              { style: { display: 'flex', gap: 6, alignItems: 'center' } },
              UI.h(
                'div',
                { style: { flex: '1 1 0%', minWidth: 0, fontSize: 11.5, color: palette.dim } },
                this.error,
              ),
              button(
                'quick-open-retry',
                'Retry',
                palette,
                (_event, cx) => this.retry(cx),
                false,
                'List this folder again',
              ),
            )
          : null,
        !this.error && !matches.length
          ? message(
              this.loading || this.job ? 'Finding files…' : 'No matching files · Enter opens the typed path',
              palette,
            )
          : null,
        !!matches.length
          ? UI.h(
              'div',
              { style: { position: 'relative' } },
              UI.h(
                'div',
                {
                  'data-files-id': 'quick-open-list',
                  ref: UI.attach(this.scroll),
                  style: { display: 'flex', flexDirection: 'column', maxHeight: 240, overflowY: 'auto' },
                },
                matches.map((path, index) =>
                  activate(
                    UI.decorate(
                      UI.when(
                        UI.h('div', {
                          'data-files-id': `quick-file-${path}`,
                          style: {
                            display: 'flex',
                            paddingInline: 6,
                            height: 24,
                            gap: 6,
                            alignItems: 'center',
                            cursor: 'pointer',
                          },
                        }),
                        this.selected === index,
                        (row) => UI.decorate(row, { style: { background: palette.selected } }),
                      ),
                      { title: path, style: { '--fg-hover-background': palette.hover } },
                      UI.h(
                        'div',
                        {
                          style: {
                            minWidth: 0,
                            whiteSpace: 'nowrap',
                            textOverflow: 'ellipsis',
                            overflow: 'hidden',
                          },
                        },
                        path.split('/').pop(),
                      ),
                      path.includes('/')
                        ? UI.h(
                            'div',
                            {
                              style: {
                                flex: '1 1 0%',
                                minWidth: 0,
                                whiteSpace: 'nowrap',
                                textOverflow: 'ellipsis',
                                overflow: 'hidden',
                                color: palette.dim,
                              },
                            },
                            path.slice(0, path.lastIndexOf('/')),
                          )
                        : null,
                    ),
                    path,
                    (_event, cx) => this.choose(path, cx),
                  ),
                ),
              ),
            )
          : null,
      );
    }
  }

  return { QuickOpen: QuickOpen };
}
