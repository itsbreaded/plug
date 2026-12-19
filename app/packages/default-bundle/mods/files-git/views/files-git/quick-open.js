import { projectSources } from './exploration.js';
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
    flags = {};
    include = UI.fieldState({ placeholder: 'Include e.g. *.ts' });
    exclude = UI.fieldState({ placeholder: 'Exclude e.g. test/**' });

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
      for (const field of [this.input, this.include, this.exclude]) field.on('change', (_event, task) => {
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

    switchMode(content, cx) {
      if (this.content === content) return this.input.focus();
      const query = this.input.value();
      this.open(this.context, cx, content);
      this.input.set_value(query);
      this.search(cx);
    }

    open(context, cx, content = false) {
      if (!context?.cwd) return;
      this.content = content;
      this.input.options.placeholder = content === 'symbols' ? 'Search JS and TS symbols' : content ? 'Search text in repository' : 'Search files or enter a path';
      this.symbols = null;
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
      if (content) {
        this.loading = this.limited = false;
        this.files = [];
        cx.notify();
        return;
      }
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
      if (this.content) return this.search(cx);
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
      if (restoreFocus) this.returnFocus();
      this.onClosed?.();
      cx.notify();
    }

    stopSearch() {
      this.delay?.cancel();
      this.job = null;
      this.worker?.terminate();
      this.worker = this.indexed = null;
      this.matchesFound = null;
      this.pendingSubmit = false;
    }

    async search(cx) {
      if (this.content) {
        this.delay?.cancel();
        this.error = this.matchesFound = this.job = null;
        const query = this.input.value().trim();
        if (!query) return;
        const job = this.job = {};
        this.delay = cx.timer.after(250, async task => {
          try {
            let paths;
            if (this.content === 'symbols') {
              const { root, fileRevision } = this.context;
              if (this.symbols?.root !== root || this.symbols?.revision !== fileRevision || !this.symbols) {
                const sources = await projectSources(this.context, plugBindings.actions);
                if (this.job !== job || task.stopped) return;
                const engine = await import('../../generated/engine.js');
                const symbols = await engine.workspaceSymbols(sources);
                if (this.job !== job || task.stopped) return;
                // Remote polling increments the revision even when nothing changed.
                // Do not starve a slow query. The next input checks the new revision.
                if (this.context.root !== root || (!this.context.on && this.context.fileRevision !== fileRevision))
                  return this.search(task);
                this.symbols = { root, revision: fileRevision, items: symbols };
              }
              const needle = query.toLowerCase();
              paths = this.symbols.items.filter(item => item.snippet.toLowerCase().includes(needle));
            } else {
              paths = await this.context.repo.searchText(query, RESULT_LIMIT + 1, {
                ...this.flags,
                include: this.flags.filters ? this.include.value() : '',
                exclude: this.flags.filters ? this.exclude.value() : '',
              });
            }
            if (this.job !== job || task.stopped) return;
            this.matchesFound = { count: paths.length, paths: paths.slice(0, RESULT_LIMIT) };
          } catch (error) {
            if (this.job !== job || task.stopped) return;
            this.error = String(error);
          }
          this.job = null;
          if (this.pendingSubmit) this.submit(task);
          task.notify();
        });
        return;
      }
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

    choose(match, cx) {
      const path = this.content ? match.path : match;
      const location = this.content ? match : undefined;
      const context = this.context;
      const full = /^(\/|[A-Z]:[\\/]|\\\\)/i.test(path) ? path : joinPath(this.root, path);
      this.close(cx, false);
      this.openFile(context, full, cx, location);
    }

    submit(cx) {
      if (this.job || this.loading) {
        this.pendingSubmit = true;
        return;
      }
      const path = this.matches()[this.selected] || (!this.content && this.input.value().trim());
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
          onMouseDown: e => e.stopPropagation(),
          onWheel: e => e.stopPropagation(),
          ref: UI.attach(this.focus),
          style: plugBindings.widgets.pickerStyle(palette, placement),
        },
        UI.h(
          'div',
          { style: { display: 'flex', gap: 4, alignItems: 'center' } },
          field('quick-open-query', this.input, palette),
          this.context.repo && button('quick-open-mode', this.content ? 'Files' : 'Text', palette,
            (_event, task) => this.switchMode(!this.content, task), false,
            this.content ? 'Find a file' : 'Search repository text (Ctrl+Shift+F)'),
          this.context.repo && this.content !== 'symbols' && button('quick-open-symbols', '@', palette,
            (_, task) => this.switchMode('symbols', task), false, 'Find a JavaScript or TypeScript symbol'),
          button('quick-open-close', 'Esc', palette, (_event, cx) => this.close(cx), false, 'Close Go to File'),
        ),
        this.content === true && UI.h('div', { style: { display: 'flex', gap: 3, alignItems: 'center' } },
          ...[['caseSensitive', 'Aa', 'Match case'], ['word', 'ab', 'Whole word'], ['regex', '.*', 'Extended regular expression'],
            ['filters', 'Paths', 'Include or exclude globs']].map(([key, label, title]) =>
            UI.decorate(button('search-' + key, label, palette, (_, task) => {
              this.flags[key] = !this.flags[key];
              this.selected = 0;
              this.pendingSubmit = false;
              this.search(task);
              this.input.focus();
              task.notify();
            }, !!this.flags[key], title), { 'aria-pressed': !!this.flags[key] }))),
        this.content === true && this.flags.filters && UI.h('div', { style: { display: 'flex', gap: 4 } },
          field('search-include', this.include, palette), field('search-exclude', this.exclude, palette)),
        this.limited ? message(`Showing files from the first ${FILE_LIMIT} paths`, palette) : null,
        total > RESULT_LIMIT ? message(this.content === 'symbols' ? 'Showing the first 100 symbols' : this.content ? 'Showing the first 100 matching lines' : `Showing the first ${RESULT_LIMIT} of ${total} matches`, palette) : null,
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
                this.content ? 'Search again' : 'List this folder again',
              ),
            )
          : null,
        !this.error && !matches.length
          ? message(
              this.content === 'symbols' ? (this.job ? 'Indexing...' : this.input.value().trim() ? 'No matching symbols' : 'Find a symbol in up to 256 saved JS and TS files') :
              this.content ? (this.job ? 'Searching...' : this.input.value().trim() ? 'No matching lines' : 'Search saved files, including untracked files') :
              this.loading || this.job ? 'Finding files…' : 'No matching files · Enter opens the typed path',
              palette,
            )
          : null,
        !!matches.length
          ? UI.h(UI.VirtualList, {
              'data-files-id': 'quick-open-list', ref: UI.attach(this.scroll), count: matches.length, height: 25,
              style: { height: matches.length * 25, maxHeight: 240, minHeight: 25, flexShrink: 1 },
              rowKey: index => this.content ? JSON.stringify([matches[index].path, matches[index].lineNumber, matches[index].column]) : matches[index],
              build: ({ start, end }) => matches.slice(start, end).map((match, index) => {
                const path = this.content ? match.path + ':' + match.lineNumber : match;
                const slash = this.content ? -1 : path.lastIndexOf('/');
                const clip = { minWidth: 0, whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' };
                return activate(UI.h('div', {
                  'data-files-id': 'quick-file-' + path, title: path,
                  style: { display: 'flex', paddingInline: 8, gap: 6, alignItems: 'center', borderRadius: 4,
                    cursor: 'pointer', background: this.selected === start + index ? palette.selected : 'transparent',
                    '--fg-hover-background': palette.hover },
                }, UI.h('span', { style: clip }, path.slice(slash + 1)),
                this.content && UI.h('span', { style: { ...clip, flex: '1 1 0%', color: palette.dim } }, match.snippet),
                slash >= 0 && UI.h('span', { style: { ...clip, flex: '1 1 0%', color: palette.dim } }, path.slice(0, slash))),
                path, (_event, cx) => this.choose(match, cx));
              }),
            })
          : null,
      );
    }
  }

  return { QuickOpen: QuickOpen };
}
