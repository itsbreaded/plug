import { imageTransfer } from './image-queue.js';
export default function create(plugBindings) {
  const UI = plugBindings.ui;

  const readTextFile = plugBindings.actions.readTextFile;
  const settings = plugBindings.actions.settings;

  const pathIsContained = plugBindings.fileAccess.pathIsContained;
  const writeWorkingFile = plugBindings.fileAccess.writeWorkingFile;

  const pathKey = plugBindings.paths.pathKey;

  const imageKind = plugBindings.imageFormat.imageKind;

  const loadWorkingImage = plugBindings.imagePreview.loadWorkingImage;

  const isMarkdown = plugBindings.markdown.isMarkdown;
  const prepareMarkdown = plugBindings.markdown.prepareMarkdown;

  const workingExternalKind = plugBindings.openExternal.workingExternalKind;

  const tableDelimiter = plugBindings.tableData.tableDelimiter;

  const TableViewport = plugBindings.tablePreview.TableViewport;

  const utf8Length = plugBindings.textUtils.utf8Length;

  const PREVIEW_LIMIT = 400000;
  const READ_LIMIT = 1024 * 1024;
  const languages = {
    ts: 'typescript',
    tsx: 'typescript',
    jsx: 'js',
    jsonc: 'json',
    svelte: 'html',
    vue: 'html',
    svg: 'html',
    toml: 'yaml',
  };

  function key(context, path) {
    return path ? JSON.stringify([context.on ?? null, pathKey(path)]) : null;
  }

  async function readSource(document, root, authorized = false) {
    if (root && !authorized && !(await pathIsContained(document.path, root, document.on))) {
      throw new Error('Refusing to access a path outside the repository');
    }
    const source = await readTextFile(document.path, { on: document.on });
    if (source === null) throw new Error('File unavailable or not UTF-8 text');
    if (source.includes('\0')) throw new Error('Binary file · no text preview');
    return source;
  }

  function savedText(document, value) {
    return document.bom + (document.crlf ? value.replace(/\r?\n/g, '\r\n') : value);
  }

  function createTextEditor(path, value, readonly) {
    const ext = path.split('.').pop().toLowerCase();
    const markdown = isMarkdown(path);
    return UI.fieldState({
      language: markdown ? 'markdown' : (languages[ext] ?? ext),
      value,
      readonly,
      soft_wrap: markdown,
      font_family: settings().font_family,
    });
  }

  // Open/attach, disk reads, editor creation, save and reload. Mixed into
  // FileEditor; the render surface stays in file-editor.js.
  // A draft is dirty when it is editable and its buffer differs from disk. The
  // repository strip uses the same rule as Save/Stage, so a root never shows a
  // draft dot for a document that would save as a no-op.
  function isDirty(document) {
    return !!(document?.editable && document.editor && document.editor.value() !== document.savedValue);
  }

  const fileEditorLoadMethods = {
    workingRoot(context) {
      // Keep the last repo boundary for this view if a refresh temporarily
      // cannot find it. Non-Git Explorer selections are scoped to their folder.
      if (this.context !== context) {
        this.context = context;
        this.repositoryRoot = null;
      }
      if (context.root) this.repositoryRoot = context.root;
      return this.repositoryRoot ?? context.cwd ?? null;
    },

    open(context, path, cx, focus = false, line = null, sourceOnly = false) {
      const id = key(context, path),
        root = this.workingRoot(context);
      const sourceChanged = this.sourceOnly !== sourceOnly && this.selected?.imageKind === 'svg';
      const scopeChanged = id !== this.selected?.id || root !== this.root || this.sourceOnly !== sourceOnly;
      if (scopeChanged || focus) this.closeFind(cx, false);
      if (scopeChanged) this.find.reset();
      if (scopeChanged || line != null) this.htmlSource = line != null;
      this.sourceOnly = sourceOnly;
      if (!id) {
        if (this.selected || this.access) {
          this.detach();
          cx.notify();
        }
        return;
      }
      if (id === this.selected?.id && root === this.root && !this.access) {
        const document = this.selected;
        if (sourceChanged || (this.displaysImage(document) && document.preview?.error && !document.loading)) {
          cx.spawn((task) => this.read(document, task, root));
          if (this.isVisible()) cx.notify();
        }
        if (focus) this.focusEditor(document, cx, line);
        return;
      }
      const saved = this.drafts.get(id);
      if (root && saved?.roots.has(root)) {
        this.attach(id, context.on, path, root, cx, focus, line);
        return;
      }
      // Drafts belong to the file; a different Git root must authorize access
      // before its view can display the shared buffer, even when already loaded.
      const previous = this.access;
      const same = previous?.path === path && previous.root === root && previous.on === context.on;
      if (same && previous.checking) {
        // A second open (for example from Go to File) carries the newest intent.
        if (focus) previous.focus = true;
        if (line != null) previous.line = line;
        return;
      }
      const request = (this.access = {
        on: context.on,
        path,
        root,
        checking: true,
        focus,
        line,
        error: same ? previous.error : null,
      });
      cx.spawn(async (task) => {
        try {
          if (!(await pathIsContained(path, root, request.on)))
            throw new Error('Refusing to access a path outside the repository');
          if (this.access === request)
            this.attach(id, request.on, path, root, task, request.focus, request.line, true);
        } catch (error) {
          if (this.access === request) {
            request.checking = false;
            const text = String(error);
            if (request.error !== text) {
              request.error = text;
              if (this.isVisible()) task.notify();
            }
          }
        }
      });
      if (!request.error) cx.notify();
    },

    attach(id, on, path, root, cx, focus, line, checked = false) {
      this.access = null;
      const document = this.drafts.get(id) ?? {
        id,
        path,
        on,
        markdown: isMarkdown(path),
        imageKind: imageKind(path),
        delimiter: tableDelimiter(path),
        external: workingExternalKind(path),
        roots: new Set(),
        views: new Set(),
      };
      const scopeChanged = this.selected === document && this.root !== root;
      if (this.selected !== document) {
        this.detach();
        this.previewScroll.scroll_to_item(0);
        this.imageViewport.setActual(false);
        this.svgSource = false;
        this.selected = document;
        document.views.add(this);
      }
      if (document.delimiter) this.tableViewport ??= new TableViewport();
      if (document.editor) this.watchEditorFocus(document);
      this.root = root;
      document.roots.add(root);
      this.drafts.set(id, document);
      if (scopeChanged || (!document.loading && !document.saving && !document.reloading)) {
        // Another view may have kept the file while nobody watched it.
        cx.spawn((task) => this.read(document, task, root, checked));
      }
      if (focus) this.focusEditor(document, cx, line);
      if (this.isVisible()) cx.notify();
    },

    detach() {
      this.access = null;
      const document = this.selected;
      if (!document) return;
      this.selected = null;
      // The editor (if any) leaves this view's surface; releasing is not a blur.
      this.editorFocused = false;
      this.tableViewport = null;
      this.preparedMarkdown = this.markdownNext = null;
      this.markdownSearch = null;
      this.caret = null;
      document.views.delete(this);
      if (!document.views.size) document.imageRead?.abort();
      if (document.focusWhenReady?.view === this) document.focusWhenReady = null;
      this.releaseUnused(document);
    },

    rememberCaret() {
      const editor = this.selected?.editor;
      this.caret = editor ? editor.selected_range() : null;
    },

    restoreCaret() {
      const document = this.selected,
        range = this.caret;
      if (!document?.editor || !range || this.access) return;
      const current = document.editor.selected_range();
      if (current.start === range.start && current.end === range.end) return;
      const length = document.editor.value().length;
      document.editor.set_selected_range({
        start: Math.min(range.start, length),
        end: Math.min(range.end, length),
      });
    },

    // Keep the reading position across a rewrite; the new buffer may be shorter.
    restoreRange(document, range) {
      const editor = document.editor;
      if (!editor || !range) return;
      const current = editor.selected_range();
      if (current.start === range.start && current.end === range.end) return;
      const length = editor.value().length;
      editor.set_selected_range({ start: Math.min(range.start, length), end: Math.min(range.end, length) });
    },

    releaseUnused(document) {
      if (
        document.views.size ||
        document.loading ||
        document.saving ||
        document.reloading ||
        this.dirty(document)
      )
        return;
      if (this.drafts.get(document.id) !== document) return;
      document.editor?.release();
      this.drafts.delete(document.id);
    },

    notifyDocument(document, cx) {
      for (const view of document.views) {
        if (!view.access && view.isVisible()) {
          cx.notify();
          break;
        }
      }
    },

    dirty(document) {
      return isDirty(document);
    },

    draft(context, path) {
      // The buffer belongs to the file, not to the Git root it was first opened
      // through: a nested repository must see (and save) the same draft. Access
      // is revalidated when the draft is saved or staged.
      const document = this.drafts.get(key(context, path));
      return this.dirty(document) ? document : null;
    },

    dirtyPaths(context) {
      return new Set(
        [...this.drafts.values()]
          .filter((document) => document.on === context.on && this.dirty(document))
          .map((document) => document.path),
      );
    },

    wantsMarkdown(document) {
      return (
        !this.access &&
        this.selected === document &&
        !!document.markdown &&
        !!document.editor &&
        this.mode !== 'Source'
      );
    },

    prepareWorkingMarkdown(document, cx, refresh = false) {
      if (!this.wantsMarkdown(document)) return;
      const root = this.root,
        text = document.editor.value();
      let item = this.preparedMarkdown;
      if (item?.document !== document || item.root !== root || item.text !== text) {
        item = this.preparedMarkdown = { document, root, text, model: null };
      } else if (!refresh) return;
      this.markdownNext = item;
      if (this.markdownBusy) return;
      // Do not make the text editor wait for images, or start one load per
      // keystroke. Only the newest text/scope may publish a prepared preview.
      this.markdownBusy = true;
      cx.spawn(async (task) => {
        try {
          while (this.markdownNext) {
            const next = this.markdownNext;
            this.markdownNext = null;
            if (this.preparedMarkdown !== next || !this.wantsMarkdown(next.document) || this.root !== next.root)
              continue;
            const { path, on } = next.document;
            const repo = this.context.root === next.root ? this.context.repo : undefined;
            const publish = (model) => {
              if (
                this.preparedMarkdown !== next ||
                !this.wantsMarkdown(next.document) ||
                this.root !== next.root ||
                next.document.editor?.value() !== next.text
              )
                return false;
              const changed = next.model !== model;
              next.model = model;
              if (this.isVisible()) {
                if (changed) this.find.refresh(task);
                task.notify();
              }
              return true;
            };
            await prepareMarkdown(
              next.text,
              { path, root: next.root, on, repo },
              next.model,
              publish,
              this.softBreaks === true,
            );
          }
        } finally {
          this.markdownBusy = false;
        }
      });
    },

    async readImage(document, root) {
      const previous = document.preview;
      const controller = document.imageRead = new AbortController();
      const { signal } = controller;
      try {
        const source = { root, on: document.on, signal };
        document.preview = await imageTransfer(document.on, () => loadWorkingImage(document.path, source, previous), { signal });
      } catch (error) {
        if (!signal.aborted && previous?.error !== error.message) document.preview = { error: error.message };
      } finally {
        document.imageRead = null;
        if (signal.aborted && document.views.size) document.readAgain ??= { root, authorized: false };
      }
    },

    async read(document, cx, root, authorized = false) {
      if (!document.views.size || (document.external && document.external !== 'html')) return;
      if (document.saving || document.reloading || document.loading) {
        document.readAgain = { root, authorized };
        return;
      }
      document.loading = true;
      // Renders reset a scrolled Markdown preview while the TextView is measured
      // again. A refresh that changes nothing visible therefore must not notify.
      const before = {
        error: document.error,
        original: document.original,
        conflict: document.conflict,
        diskText: document.diskView?.text,
        confirmReload: document.confirmReload,
        editor: !!document.editor,
        preview: document.preview,
      };
      try {
        if (this.displaysImage(document)) await this.readImage(document, root);
        else {
          const source = await readSource(document, root, authorized);
          if (!document.views.size) return;
          document.error = null;
          if (document.editor) {
            if (this.dirty(document)) {
              document.conflict = source !== document.original;
              if (!document.conflict) {
                document.diskView = null;
                document.confirmReload = false;
              } else if (document.diskView) {
                document.diskView.text = source;
              }
            } else if (document.original !== source) {
              // A rewrite by another program (an agent appending to the file, a
              // formatter) must not move the reader to the top.
              const surface = document.editor.element;
              const live = surface?.refreshText && !document.truncated && source.length <= PREVIEW_LIMIT &&
                utf8Length(source) < READ_LIMIT - 4 && !source.replace(/\r\n/g, '').includes('\r') &&
                !(source.includes('\r\n') && /(^|[^\r])\n/.test(source));
              if (live) {
                this.createEditor(document, source, cx, surface);
              } else {
                const range = document.editor.selected_range();
                document.editor.release();
                this.createEditor(document, source, cx);
                this.restoreRange(document, range);
              }
            }
          } else {
            this.createEditor(document, source, cx);
          }
        }
      } catch (error) {
        if (document.views.size) {
          document.error = String(error);
          if (document.editor && this.dirty(document)) document.conflict = true;
          // The error message takes the editor surface (and the Find bar over
          // it). Close the bar so state and render agree, and put the keyboard
          // on the panel instead of losing it with the unmounted surface.
          const hadFind = this.find.isFocused();
          if (!this.dirty(document) && this.find.visible) this.closeFind(cx, false);
          if (
            this.selected === document &&
            !this.dirty(document) &&
            (document.focusWhenReady?.view === this || this.editorFocused || hadFind)
          ) {
            document.focusWhenReady = null;
            this.editorFocused = false;
            if (this.isVisible()) this.returnFocus(cx);
          }
        }
      } finally {
        document.loading = false;
        this.releaseUnused(document);
        const changed =
          before.error !== document.error ||
          before.original !== document.original ||
          before.conflict !== document.conflict ||
          before.diskText !== document.diskView?.text ||
          before.confirmReload !== document.confirmReload ||
          before.editor !== !!document.editor ||
          before.preview !== document.preview;
        // An unchanged HTML file may reference changed assets.
        if (document.external === 'html') document.assetRefresh = (document.assetRefresh ?? 0) + 1;
        if (changed || document.external === 'html') this.notifyDocument(document, cx);
        if (!document.error && document.markdown) {
          for (const view of document.views) view.prepareWorkingMarkdown(document, cx, true);
        }
      }
      await this.readPending(document, cx);
    },

    readPending(document, cx) {
      const pending = document.readAgain;
      if (!pending) return;
      document.readAgain = null;
      return this.read(document, cx, pending.root, pending.authorized);
    },

    // The native editor reports focus; the view keeps the flag so Ctrl+F can
    // tell its own keyboard focus from a terminal's. Registered once per editor.
    watchEditorFocus(document) {
      if (!document?.editor) return;
      if (!document.focusViews) document.focusViews = new Map();
      if (document.focusViews.get(this) === document.editor) return;
      document.focusViews.set(this, document.editor);
      // A released state never reports blur, so a new one starts unfocused here.
      this.editorFocused = false;
      document.editor.on('focus', () => {
        this.editorFocused = true;
      });
      document.editor.on('blur', () => {
        this.editorFocused = false;
      });
    },

    createEditor(document, source, cx, surface) {
      document.original = source;
      document.conflict = false;
      document.diskView = null;
      document.confirmReload = false;
      document.error = null;
      document.saveError = null;
      // A truncated buffer cannot be saved back without losing the rest.
      // readTextFile is capped at 1 MiB on every machine, so this rules out a
      // lossy save of a remote file too.
      document.truncated = source.length > PREVIEW_LIMIT || utf8Length(source) >= READ_LIMIT - 4;
      document.editable = !document.truncated;
      document.bom = source.startsWith('\uFEFF') ? '\uFEFF' : '';
      const text = source.slice(document.bom.length);
      // The editor inserts LF. Keep uniform CRLF files in that format on save.
      // Mixed files keep the line endings already present in the editor buffer.
      document.crlf = text.includes('\r\n') && !/(^|[^\r])\n/.test(text);
      const value = document.crlf ? text.replace(/\r\n/g, '\n') : text;
      if (surface) {
        surface.refreshText(value);
        document.savedValue = value;
        if (document.markdown) this.prepareWorkingMarkdown(document, cx, true);
        return;
      }
      document.editor = createTextEditor(
        document.path,
        document.truncated ? value.slice(0, PREVIEW_LIMIT) : value,
        !document.editable,
      );
      document.savedValue = document.editor.value();
      for (const view of document.views) view.watchEditorFocus(document);
      document.editor.on('change', (_event, task) => {
        if (document.markdown) {
          for (const view of document.views) view.prepareWorkingMarkdown(document, task);
        }
        task.notify();
      });
      const focus = document.focusWhenReady;
      if (focus?.view.isVisible()) focus.view.focusEditor(document, cx, focus.line);
    },

    refresh(context, cx) {
      const root = this.workingRoot(context),
        pending = this.access;
      if (pending) {
        if (pending.on === context.on && (pending.root !== root || (!pending.checking && pending.error))) {
          return this.open(context, pending.path, cx, false, null, this.sourceOnly);
        }
        return;
      }
      const document = this.selected;
      if (!document || document.on !== context.on) return;
      if (this.root !== root) return this.open(context, document.path, cx, false, null, this.sourceOnly);
      return this.read(document, cx, root);
    },

    save(cx) {
      if (this.access) return;
      const document = this.selected,
        root = this.root;
      cx.spawn((task) => this.saveDocument(document, task, root));
    },

    async saveDocument(document, cx, root) {
      if (!this.dirty(document) || document.saving || document.reloading) return null;
      const value = document.editor.value();
      const contents = savedText(document, value);
      document.saving = true;
      document.error = null;
      document.saveError = null;
      this.notifyDocument(document, cx);
      try {
        // A link created after open must not redirect the save outside the repo.
        if (root && !(await pathIsContained(document.path, root, document.on))) {
          throw new Error('Refusing to save outside the repository');
        }
        await writeWorkingFile(document.path, contents, document.original, document.on, { recreate: true });
        document.roots.add(root ?? null);
        document.original = contents;
        document.savedValue = value;
        document.conflict = false;
        document.diskView = null;
        document.confirmReload = false;
        this.onSave(document, cx);
        return contents;
      } catch (error) {
        // A failed save is not a failed read: keep it until the next attempt, so
        // the periodic refresh cannot wipe it with an unrelated successful read.
        document.saveError = `Couldn't finish saving${document.on ? ` on ${document.on}` : ''}. ${error?.message || error}`;
        await this.checkConflict(document, root);
        return null;
      } finally {
        document.saving = false;
        this.notifyDocument(document, cx);
        this.releaseUnused(document);
        await this.readPending(document, cx);
      }
    },

    async checkConflict(document, root) {
      try {
        document.conflict = (await readSource(document, root)) !== document.original;
      } catch {
        // The disk could not be read (an unreachable machine, a permission), so
        // no change is proven. The save error already shows why it failed.
        document.conflict = false;
      }
    },

    compareDisk(document, cx) {
      const root = this.root;
      const view = (document.diskView = {});
      this.closeFind(cx);
      // The draft editor (and the keyboard) leaves the screen for the disk diff.
      if (this.isVisible()) this.returnFocus(cx);
      cx.spawn(async (task) => {
        try {
          view.text = await readSource(document, root);
        } catch (error) {
          view.error = String(error);
        } finally {
          if (document.diskView === view) this.notifyDocument(document, task);
        }
      });
      cx.notify();
    },

    reloadDisk(document, cx) {
      if (this.access || !document.confirmReload || document.reloading || document.saving) return;
      document.reloading = true;
      const draft = document.editor.value(),
        root = this.root;
      cx.spawn(async (task) => {
        try {
          const source = await readSource(document, root);
          if (this.selected !== document || this.access || this.root !== root || !document.confirmReload) return;
          if (draft !== document.editor.value())
            throw new Error('The draft changed while reloading. Confirm again to discard it.');
          this.closeFind(task, false);
          document.editor.release();
          this.createEditor(document, source, task);
          this.mode = 'Source';
          // The confirm row that held the keyboard is gone; the fresh draft is
          // the surface to continue in.
          this.focusEditor(document, task);
          if (document.markdown) {
            for (const view of document.views) view.prepareWorkingMarkdown(document, task);
          }
        } catch (error) {
          document.error = String(error);
        } finally {
          document.reloading = false;
          this.notifyDocument(document, task);
          this.releaseUnused(document);
          await this.readPending(document, task);
        }
      });
      cx.notify();
    },
  };

  return { savedText: savedText, isDirty: isDirty, fileEditorLoadMethods: fileEditorLoadMethods };
}
