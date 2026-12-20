export default function create(plugBindings) {
  const UI = plugBindings.ui;
  const { localStorage } = plugBindings;
  // The Markdown tab: ticket cards from a vault folder, next to the code.
  // The card for the active space's ticket opens by itself; a card picked by
  // hand stays until the ticket changes, and Back returns to the diff.

  const checking = plugBindings.actions.checking;
  const exec = plugBindings.actions.exec;
  const readTextFile = plugBindings.actions.readTextFile;
  const spaces = plugBindings.actions.spaces;
  const watchFolder = plugBindings.actions.watchFolder;
  const window = plugBindings.actions.window;

  const FileEditor = plugBindings.fileEditor.FileEditor;

  const cardMatchesTicket = plugBindings.obsidianTicket.cardMatchesTicket;
  const ticketForSpace = plugBindings.obsidianTicket.ticketForSpace;

  const vaultFor = plugBindings.panelSettings.vaultFor;

  const joinPath = plugBindings.paths.joinPath;
  const leafName = plugBindings.paths.leafName;
  const normalizePath = plugBindings.paths.normalizePath;
  const pathIsUnder = plugBindings.paths.pathIsUnder;
  const pathKey = plugBindings.paths.pathKey;
  const slashPath = plugBindings.paths.slashPath;

  const psLiteral = plugBindings.psQuote.psLiteral;

  const button = plugBindings.widgets.button;
  const cleanLabel = plugBindings.widgets.cleanLabel;
  const field = plugBindings.widgets.field;
  const message = plugBindings.widgets.message;
  const tip = plugBindings.widgets.tip;

  const SELECT_KEY = 'files-git.obsidian';
  const MAX_CARDS = 2000;
  const MAX_TABS = 100;
  const ROW_HEIGHT = 24;

  const previewFile = path => /\.(md|html?)$/i.test(path);
  const ticketCard = (card, ticket) => /\.md$/i.test(card.path) && cardMatchesTicket(card.stem, ticket);

  function validFile(value) {
    return value === null || (typeof value === 'string' && value.length <= 4096 && !value.includes('\0'));
  }

  function validTicket(value) {
    return value === null || (typeof value === 'string' && /^[A-Z][A-Z0-9_]*-\d+$/.test(value));
  }

  // Vault selection per tab: `{ file, ticket, folder }`. A card picked while the
  // ticket was T sticks until the ticket changes. The folder keeps a same-named
  // note in another vault from being restored as if it were this one's card.
  function loadSelection() {
    const result = {};
    try {
      const value = JSON.parse(localStorage.getItem(SELECT_KEY) ?? '{}');
      if (!value || typeof value !== 'object' || Array.isArray(value)) return result;
      for (const [scope, row] of Object.entries(value)) {
        if (!scope || scope.length > 512 || !row || typeof row !== 'object' || Array.isArray(row)) continue;
        if (!validFile(row.file) || !validTicket(row.ticket)) continue;
        if (
          row.folder != null &&
          (typeof row.folder !== 'string' || row.folder.length > 4096 || row.folder.includes('\0'))
        )
          continue;
        result[scope] = { file: row.file, ticket: row.ticket, folder: row.folder ?? null };
      }
    } catch {}
    return result;
  }

  function rowsFrom(stdout, root, end = '\0') {
    const fields = stdout.split(end);
    // A cut short by the output cap leaves one partial path: keep whole names only.
    if (stdout && !stdout.endsWith(end)) fields.pop();
    const base = slashPath(root);
    const cards = [];
    for (const field of fields) {
      // find(1) prints absolute paths; PowerShell prints paths relative to the root.
      const path = normalizePath(field);
      if (!path) continue;
      const relative = path.startsWith(`${base}/`) ? path.slice(base.length + 1) : path;
      if (!relative || relative.split('/').some((part) => part === '..' || part === '.')) continue;
      if (!previewFile(relative)) continue;
      if (/^(?:^|\/)(?:\.obsidian|\.git|\.trash)(?:\/|$)/i.test(relative)) continue;
      cards.push(relative);
    }
    return cards;
  }

  // Relative Markdown and HTML paths under the folder, recursively, bounded. The folder is on
  // the pane's machine, so a remote pane lists (and later reads) there, exactly
  // like its explorer.
  async function listCards(folder, on, ticket = null) {
    const root = normalizePath(folder).replace(/\/+$/, '');
    const timeout = on ? 45000 : 30000;
    // A vault can hold more Markdown than the list cap; the ticket's own card is
    // found directly so a big folder can never hide it.
    const wantTicket = async () => {
      if (!ticket) return [];
      try {
        if (!on && window()?.platform === 'windows') {
          const script =
            '[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); ' +
            `$root = ${psLiteral(root)}; ` +
            `Get-ChildItem -LiteralPath $root -Filter ${psLiteral(`*${ticket}*.md`)} -File -Recurse -Depth 4 -Force -ErrorAction SilentlyContinue | ` +
            `Select-Object -First 50 | ` +
            "% { [Console]::Write($_.FullName.Substring($root.Length).TrimStart([char]92).Replace([char]92,'/') + [char]0) }";
          const result = await exec('powershell', ['-NoProfile', '-Command', script], { on, timeout });
          return result.code === 0 ? rowsFrom(result.stdout, root) : [];
        }
        const result = await exec(
          'sh',
          [
            '-c',
            'find "$1" -maxdepth 5 -type f -iname "$2" ! -path "*/.*" -print0 | head -c 200000',
            'vault',
            root,
            `*${ticket.toLowerCase()}*.md`,
          ],
          { on, timeout },
        );
        return result.code === 0 ? rowsFrom(result.stdout, root) : [];
      } catch {
        return [];
      }
    };
    const windowsCards = async () => {
      const script =
        '[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); ' +
        `$root = ${psLiteral(root)}; ` +
        `Get-ChildItem -LiteralPath $root -File -Recurse -Depth 4 -Force -ErrorAction Stop | ` +
        `Where-Object { $_.Extension -in @(".md",".htm",".html") -and $_.FullName -notmatch '[\\\\/]+\\.(obsidian|git|trash)[\\\\/]' } | ` +
        `Select-Object -First ${MAX_CARDS + 1} | ` +
        "% { [Console]::Write($_.FullName.Substring($root.Length).TrimStart([char]92).Replace([char]92,'/') + [char]0) }";
      const result = await exec('powershell', ['-NoProfile', '-Command', script], { on, timeout });
      if (result.code !== 0) throw new Error(result.stderr.trim() || 'Cannot list the vault folder');
      return rowsFrom(result.stdout, root);
    };
    const merge = async (listed) => [...new Set([...listed, ...(await wantTicket())])];
    if (!on && window()?.platform === 'windows') return merge(await windowsCards());
    let result;
    try {
      result = await exec(
        'sh',
        [
          '-c',
          '[ -d "$1" ] || { printf "%s" "Vault folder not found" >&2; exit 1; }; ' +
            'find "$1" -maxdepth 5 -type f \\( -iname "*.md" -o -iname "*.htm" -o -iname "*.html" \\) ! -path "*/.*" -print0 | head -c 1000000',
          'vault',
          root,
        ],
        { on, timeout },
      );
    } catch (error) {
      if (on && String(error).includes('cannot start sh: program not found')) return merge(await windowsCards());
      throw error;
    }
    if (result.code !== 0) throw new Error(result.stderr.trim() || 'Cannot list the vault folder');
    return merge(rowsFrom(result.stdout, root));
  }

  class Obsidian {
    folder = '';
    files = [];
    // The ticket whose direct card search ran for `files`.
    loadedTicket = null;
    loaded = false;
    loading = false;
    stale = false;
    error = null;
    limited = false;
    selected = null;
    ticket = null;
    scope = '';
    saved = loadSelection();
    watchToken = 0;
    watching = null;
    pendingWatch = null;
    cursor = null;
    listOpen = false;
    // The list stood in for a ticket card that did not exist yet; open the card
    // when it appears instead of leaving the list up.
    autoList = false;
    // Set when the panel closes; the next shown render re-activates the tab
    // (watch, reload, card) because a reveal does not call activate().
    needsActivate = false;
    missing = false;
    filter = '';
    filterFocused = false;
    editorContext = null;

    machine = '';
    machineLoaded = null;
    // One listing per [machine, vault], so switching spaces across machines is
    // instant instead of a fresh recursive find each way.
    vaults = new Map();
    // Latest load token per vault; a completion publishes into its own entry.
    loads = new Map();

    constructor(cx, { autoScroll, drafts, isVisible, onChooseVault, returnFocus }) {
      this.autoScroll = autoScroll;
      this.drafts = drafts;
      this.isVisible = isVisible;
      this.onChooseVault = onChooseVault;
      this.returnFocus = returnFocus;
      // Four editors keep the last few cards loaded: switching spaces and back
      // shows the card again without a blank read, like the rest of the panel.
      this.editorClock = 0;
      this.editors = Array.from({ length: 4 }, () => {
        const editor = new FileEditor(
          this.autoScroll,
          () => {},
          this.drafts,
          // The card is on screen only while it is the card in view: the list
          // covers it and a closed panel hides it.
          () => this.isVisible() && this.editor === editor && !!this.selected && !this.listOpen,
          () => {
            if (!this.focusList()) this.returnFocus();
          },
        );
        // Cards follow Obsidian: a single newline is a line break.
        editor.softBreaks = true;
        editor.rememberMode = false;
        editor.usedAt = 0;
        return editor;
      });
      this.editor = this.editors[0];
      this.listFocus = cx.focus_handle();
      this.scroll = UI.target();
      this.query = UI.fieldState({ placeholder: 'Filter files' });
      this.query.on('change', (_event, task) => {
        this.filter = this.query.value();
        this.cursor = null;
        task.notify();
      });
      this.query.on('focus', () => {
        this.filterFocused = true;
      });
      this.query.on('blur', () => {
        this.filterFocused = false;
      });
      // Enter in the filter opens the best match, like Enter in the list.
      this.query.on('submit', (_event, task) => {
        const rows = this.rows();
        const picked = rows[this.cursor ?? 0];
        if (picked) this.choose(picked.path, task);
      });
      // A remote vault cannot use watchFolder: poll while its tab is shown.
      cx.timer.every(8000, (task) => {
        if (!this.machine || !this.folder || this.loading || !this.isVisible() || window()?.visible === false)
          return;
        this.load(task);
        if (this.selected && this.editorContext) this.editor.refresh(this.editorContext, task);
      });
    }

    // The workspace context names the tab whose card choice is remembered.
    // The space that owns this tab, not whichever space is active: a cached
    // view or a slow switch must not borrow another ticket's card.
    spaceForContext() {
      const all = spaces();
      return (
        all.find((space) => (space.tabs ?? []).some((tab) => tab.id === this.context?.tab)) ??
        all.find((space) => space.active)
      );
    }

    useContext(context) {
      this.context = context;
      this.scope = context?.tab ?? '';
      this.machine = context?.on ?? '';
      this.ticket = ticketForSpace(this.spaceForContext(), context?.snapshot?.branch);
    }

    syncFolder(cx) {
      const folder = vaultFor(this.machine);
      if (folder === this.folder && this.machine === this.machineLoaded) return;
      // Park the outgoing vault's listing; returning shows its cards at once.
      if (this.machineLoaded !== null && this.folder) {
        this.vaults.set(`${this.machineLoaded}\u0000${this.folder}`, {
          files: this.files,
          loadedTicket: this.loadedTicket,
          loaded: this.loaded,
          limited: this.limited,
          error: this.error,
        });
        if (this.vaults.size > 6) this.vaults.delete(this.vaults.keys().next().value);
      }
      const key = folder ? `${this.machine}\u0000${folder}` : null;
      const cached = key ? this.vaults.get(key) : null;
      this.folder = folder;
      this.machineLoaded = this.machine;
      this.editorContext = folder ? { on: this.machine || null, cwd: folder, root: folder } : null;
      // An in-flight listing for this vault still owns the progress; join it
      // instead of starting a second find.
      const inflight = !!key && this.loads.has(key);
      this.loading = inflight;
      this.watchToken++;
      this.watching = null;
      this.pendingWatch?.cancel?.();
      this.pendingWatch = null;
      this.selected = null;
      this.autoList = false;
      this.filter = '';
      this.cursor = null;
      this.query.set_value('');
      // The vault changed: the card and its bar are gone with it.
      this.editor.closeFind(cx, false);
      this.editor.detach();
      if (cached) {
        this.files = cached.files;
        this.loadedTicket = cached.loadedTicket;
        this.loaded = cached.loaded;
        this.limited = cached.limited;
        this.error = cached.error;
        // A local vault can change while it is away and has no poll; show the
        // cached cards and refresh them in the background. Remote vaults keep
        // their 8 s poll instead, so a return is instant.
        this.stale = !this.machine;
      } else {
        this.files = [];
        this.loadedTicket = null;
        this.loaded = false;
        this.stale = false;
        this.error = null;
        this.limited = false;
        if (folder && !checking() && !inflight) this.load(cx);
      }
    }

    // Called when the tab is shown, from a tab switch or a view change.
    activate(context, cx) {
      this.needsActivate = false;
      this.useContext(context);
      this.syncFolder(cx);
      // Follow the ticket's card/list when the ticket changes; a space or mode
      // hop with the same ticket keeps the card list as the person left it.
      const ticketChanged = this.ticket !== this.lastActivatedTicket;
      this.lastActivatedTicket = this.ticket;
      // A ticket whose card is not in the cached list may still have one beyond
      // the list cap: the reload's direct search looks for it.
      const unseen =
        this.ticket &&
        this.loaded &&
        this.ticket !== this.loadedTicket &&
        !this.files.some((card) => ticketCard(card, this.ticket));
      if (this.folder && !checking() && (this.stale || !this.loaded)) this.load(cx, true);
      else {
        this.syncSelection(cx, true, ticketChanged);
        if (unseen && this.folder && !checking()) this.load(cx, true);
      }
      this.armWatch(cx);
    }

    // Another copy of the panel chose a folder: follow it.
    vaultChanged(cx) {
      this.syncFolder(cx);
      if (this.folder && !checking()) this.load(cx);
      cx.notify();
    }

    // The header's Reload: rescan the folder and re-read the open card.
    reload(cx) {
      this.load(cx, false, true);
      if (this.selected && this.editorContext) this.editor.refresh(this.editorContext, cx);
    }

    load(cx, follow = false, force = false) {
      const folder = this.folder;
      if (!folder || checking()) return;
      // A listing already running for this vault is the one that will publish.
      // Switching modes, repositories or spaces must not restart it; only the
      // explicit Reload forces a new token.
      if (this.loading && !force) return;
      const key = `${this.machine}\u0000${folder}`;
      const token = {};
      this.loads.set(key, token);
      this.armWatch(cx);
      this.loading = true;
      this.error = null;
      // The caller's context (a click, a timer, render) must not be used after an
      // await: read and resolve inside the task it starts.
      const machine = this.machine || null,
        ticket = this.ticket;
      const active = () => this.machineLoaded === this.machine && this.folder === folder;
      cx.spawn(async (task) => {
        try {
          const cards = await listCards(folder, machine, ticket);
          if (this.loads.get(key) !== token) return;
          const all = cards
            .map((path) => ({ path, stem: leafName(path).replace(/\.md$/i, '') }))
            .sort((a, b) => a.path.toLowerCase().localeCompare(b.path.toLowerCase()));
          // The ticket's cards stay in front of the cap, then the rest of the list.
          const mine = all.filter((card) => ticketCard(card, ticket));
          const rest = all.filter((card) => !ticketCard(card, ticket));
          const entry = {
            files: [...mine, ...rest].slice(0, MAX_CARDS),
            loadedTicket: ticket,
            loaded: true,
            limited: all.length > MAX_CARDS,
            error: null,
          };
          // The result belongs to its vault even if the panel moved on; the
          // person returning sees it without another find.
          this.vaults.set(key, entry);
          this.loads.delete(key);
          if (!active()) return;
          this.files = entry.files;
          this.loadedTicket = entry.loadedTicket;
          this.loaded = true;
          this.limited = entry.limited;
          this.stale = false;
          this.error = null;
          await this.checkDraftAbsence(folder, machine);
          if (!active()) return;
          this.syncSelection(task, false, follow);
        } catch (error) {
          if (this.loads.get(key) !== token) return;
          this.loads.delete(key);
          const failure = String(error);
          const previous = this.vaults.get(key);
          this.vaults.set(key, {
            ...(previous ?? { files: [], loadedTicket: null, loaded: false, limited: false }),
            error: failure,
          });
          if (active()) {
            this.error = failure;
            this.stale = false;
          }
        } finally {
          if (active() && !this.loads.has(key)) {
            this.loading = false;
            task.notify();
          }
        }
      });
    }

    // External edits: reload the list and the open card, coalescing bursts.
    // A remote vault cannot use watchFolder: its 8 s poll (visible copies only)
    // keeps it fresh.
    armWatch(cx) {
      if (this.machine || !this.folder || checking() || this.watching === this.folder) return;
      this.watching = this.folder;
      const token = ++this.watchToken;
      const folder = this.folder;
      cx.spawn(async (task) => {
        while (token === this.watchToken && this.folder === folder) {
          let pending;
          try {
            pending = watchFolder(folder);
            this.pendingWatch = pending;
            await pending;
          } catch {
            this.pendingWatch = null;
            if (token === this.watchToken) await task.sleep(2000);
            continue;
          }
          if (token !== this.watchToken || this.pendingWatch !== pending) return;
          this.pendingWatch = null;
          this.stale = true;
          if (this.isVisible()) {
            this.load(task);
            if (this.selected && this.editorContext) this.editor.refresh(this.editorContext, task);
          }
          await task.sleep(250);
        }
      });
    }

    syncTicket(cx) {
      const ticket = ticketForSpace(this.spaceForContext(), this.context?.snapshot?.branch);
      if (ticket === this.ticket) return;
      this.ticket = ticket;
      if (!this.loaded) return;
      this.syncSelection(cx, false, true);
      // The new key's card may be beyond the cached list (the direct search runs
      // in load), so look it up for the ticket that is now active.
      if (
        ticket &&
        ticket !== this.loadedTicket &&
        this.folder &&
        !checking() &&
        !this.files.some((card) => ticketCard(card, ticket))
      )
        this.load(cx);
    }

    // The ticket's card opens by itself. A manual pick is stored with the
    // ticket it was made for, so the next ticket starts from its own card.
    syncSelection(cx, notify, follow = false) {
      if (!this.loaded) return;
      const scope = this.scope;
      const folder = this.folder || null;
      const stored = this.saved[scope];
      // A card from another vault that happens to share this relative path is not
      // this vault's selection.
      const saved = stored && stored.folder === folder ? stored : undefined;
      const ticketChanged = (saved?.ticket ?? null) !== (this.ticket ?? null);
      // A different ticket (or vault) starts unfiltered; the ambiguous branch
      // below narrows to the new key.
      if (ticketChanged && this.filter) {
        this.filter = '';
        this.query.set_value('');
      }
      const available = (file) =>
        typeof file === 'string' && this.files.some((card) => pathKey(card.path) === pathKey(file));
      const matches = this.files.filter((card) => ticketCard(card, this.ticket));
      let file = null;
      if (this.ticket) {
        file = saved && saved.ticket === this.ticket && available(saved.file) ? saved.file : null;
        if (!file) {
          // More than one card carries the key: show them instead of guessing.
          if (matches.length > 1) {
            if (follow || ticketChanged) this.listOpen = true;
            // The list replaces the open card; its bar must not survive the switch.
            if (this.listOpen) this.editor.closeFind(cx, false);
            // A new ticket starts from its own matches, not the old filter.
            if (!this.filter || ticketChanged) {
              this.filter = this.ticket;
              this.query.set_value(this.ticket);
            }
            // The previous ticket's card must not come back on Escape.
            if (ticketChanged && this.selected) this.select(null, cx, false);
            if (!saved || saved.file !== null || saved.ticket !== this.ticket) {
              this.saved[scope] = { file: null, ticket: this.ticket, folder };
              this.saveSelection();
            }
            return;
          }
          file = matches[0]?.path ?? null;
        }
      } else if (saved && available(saved.file)) {
        file = saved.file;
      }
      // A renamed or deleted card keeps its dirty draft instead of vanishing.
      const document = this.editor.selected;
      const gone = this.selected && !this.files.some((card) => pathKey(card.path) === pathKey(this.selected));
      if (gone && this.editor.dirty(document) && saved?.ticket === (this.ticket ?? null)) {
        // Absence is claimed only after the file itself was read and found gone;
        // the capped card list says nothing about a path it never listed.
        this.missing = document?.absent === true;
        if (follow) this.listOpen = false;
        return;
      }
      this.missing = false;
      if (!saved || saved.file !== file || saved.ticket !== (this.ticket ?? null)) {
        this.saved[scope] = { file, ticket: this.ticket ?? null, folder };
        this.saveSelection();
      }
      if (file && this.autoList) {
        // The card the list was standing in for has appeared: show it.
        this.listOpen = false;
        this.autoList = false;
      }
      if (follow) {
        this.listOpen = !file;
        if (!file && this.ticket) this.autoList = true;
      } else if (!file && !this.selected) {
        this.listOpen = true;
        if (this.ticket) this.autoList = true;
      }
      this.select(file, cx, notify);
    }

    saveSelection() {
      try {
        localStorage.setItem(
          SELECT_KEY,
          JSON.stringify(Object.fromEntries(Object.entries(this.saved).slice(-MAX_TABS))),
        );
      } catch {}
    }

    choose(path, cx) {
      this.saved[this.scope] = { file: path, ticket: this.ticket ?? null, folder: this.folder || null };
      this.saveSelection();
      this.listOpen = false;
      this.autoList = false;
      // A draft row is one whose file was read and found gone: keep the banner
      // that explains the unsaved text.
      this.missing = this.draftCards().some((card) => pathKey(card.path) === pathKey(path));
      // The ticket's card can already be the selection when it appeared behind
      // the list; choosing it only has to show it.
      if (path === this.selected) {
        if (this.editor.selected) this.editor.focusEditor(this.editor.selected, cx);
        cx.notify();
        return;
      }
      this.select(path, cx, true, true);
    }

    select(file, cx, notify = false, focus = false) {
      if (file === this.selected) return;
      this.autoScroll.stop(cx);
      this.selected = file;
      this.cursor = null;
      if (file && this.editorContext) {
        const path = joinPath(this.folder, file),
          on = this.machine || null;
        // Reuse the editor that already holds this card: its buffer, Markdown
        // preview and reading position survive a space switch.
        let editor = this.editors.find(
          (candidate) =>
            candidate.selected &&
            candidate.selected.on === on &&
            pathKey(candidate.selected.path) === pathKey(path),
        );
        if (!editor) {
          editor = this.editors.reduce(
            (oldest, candidate) => (candidate.usedAt < oldest.usedAt ? candidate : oldest),
            this.editors[0],
          );
          if (editor !== this.editor) editor.detach();
          // A reused slot starts in Preview. Returning to a cached card keeps its mode.
          editor.mode = 'Preview';
        }
        // A card kept in a parked editor is re-read: it may have changed while
        // another card was open.
        const cached =
          pathKey(editor.selected?.path ?? '') === pathKey(path) && (editor.selected?.on ?? null) === on;
        editor.usedAt = ++this.editorClock;
        this.editor = editor;
        editor.open(this.editorContext, path, cx, focus);
        if (cached) editor.refresh(this.editorContext, cx);
      } else {
        // No card is shown; its bar must not outlive the surface.
        this.editor.closeFind(cx, false);
        this.editor.detach();
      }
      const index = this.rows().findIndex((card) => card.path === file);
      if (index >= 0) this.scroll.scroll_to_item(index);
      if (notify) cx.notify();
    }

    // Which dirty drafts have no file on disk. Reads the file: the capped card
    // list proves nothing about a path it never listed.
    async checkDraftAbsence(folder, on) {
      for (const document of this.drafts.values()) {
        if (!document?.editor || document.on !== on || !document.path) continue;
        if (document.editor.value() === document.savedValue) {
          document.absent = false;
          continue;
        }
        if (!previewFile(document.path) || !pathIsUnder(document.path, folder)) continue;
        if (this.files.some((card) => pathKey(joinPath(folder, card.path)) === pathKey(document.path))) {
          document.absent = false;
          continue;
        }
        try {
          document.absent = (await readTextFile(document.path, { on })) === null;
        } catch {
          document.absent = false;
        }
      }
    }

    // Cards whose file left the vault (deleted or renamed) while an unsaved edit
    // was open: keep them reachable from the list until they are saved or closed.
    draftCards() {
      const folder = this.folder;
      if (!folder) return [];
      const on = this.machine || null,
        root = slashPath(folder),
        cards = [];
      for (const document of this.drafts.values()) {
        if (!document?.editor || document.on !== on || !document.path) continue;
        if (document.editor.value() === document.savedValue) continue;
        if (!previewFile(document.path)) continue;
        if (!pathIsUnder(document.path, folder)) continue;
        // Set by checkDraftAbsence after reading the file: a path beyond the card
        // cap is not "missing" just because the list never showed it.
        if (document.absent !== true) continue;
        const path = slashPath(document.path).slice(root.length + 1);
        if (!path || path.split('/').some((part) => !part || part === '.' || part === '..')) continue;
        cards.push({ path, stem: leafName(path).replace(/\.md$/i, ''), draft: true });
      }
      return cards;
    }

    rows() {
      const query = this.filter.trim().toLowerCase();
      const drafts = this.draftCards();
      const all = drafts.length ? [...drafts, ...this.files] : this.files;
      if (!query) return all;
      return all.filter((card) => card.path.toLowerCase().includes(query));
    }

    key(event, cx) {
      const rows = this.rows();
      if (event.key === 'down' || event.key === 'up') {
        if (!rows.length) return;
        let index = this.cursor ?? rows.findIndex((card) => card.path === this.selected);
        index =
          index < 0
            ? event.key === 'down'
              ? 0
              : rows.length - 1
            : Math.min(rows.length - 1, Math.max(0, index + (event.key === 'down' ? 1 : -1)));
        this.cursor = index;
        this.scroll.scroll_to_item(index);
      } else if (event.key === 'enter') {
        // The highlighted row: the cursor, else the open card, else the first.
        const index = this.cursor ?? rows.findIndex((card) => card.path === this.selected);
        const picked = index >= 0 ? rows[index] : rows[0];
        if (picked) this.choose(picked.path, cx);
      } else if (event.key === 'escape') {
        if (this.filter) {
          this.filter = '';
          this.query.set_value('');
        } else if (this.listOpen) {
          this.listOpen = false;
          if (this.selected) this.editor.focusEditor(this.editor.selected, cx);
        } else return;
        cx.notify();
      } else return;
      cx.stop_propagation();
      cx.notify();
    }

    focusList() {
      // The list is the only surface without an open card.
      if (!this.listOpen && this.selected) return false;
      this.listFocus.focus();
      return true;
    }

    isFocused() {
      return (
        this.listFocus.is_focused() ||
        this.editor.isFocused() ||
        this.editor.find.isFocused() ||
        this.filterFocused
      );
    }

    deactivate() {
      this.watchToken++;
      this.watching = null;
      this.pendingWatch?.cancel?.();
      this.pendingWatch = null;
      this.selected = null;
      this.autoList = false;
      // Drop in-flight list scans instead of letting them re-select a card in
      // a panel that is closed.
      this.loads.clear();
      this.loading = false;
      // Changes that happen while the panel is closed are unseen.
      if (this.folder) this.stale = true;
      this.needsActivate = true;
      for (const editor of this.editors) editor.detach();
    }

    cardRow(card, palette, ticket, index) {
      const parts = card.path.split('/');
      const name = parts.pop();
      const selected = card.path === this.selected || index === this.cursor;
      return UI.decorate(
        UI.when(
          UI.h('div', {
            'data-files-id': `obsidian-${card.path}`,
            role: 'option', id: 'fg-card-' + index, 'aria-selected': card.path === this.selected,
            style: {
              display: 'flex',
              height: ROW_HEIGHT,
              flex: 'none',
              paddingLeft: 7,
              paddingRight: 8,
              gap: 6,
              alignItems: 'center',
              borderRadius: 4,
            },
          }),
          selected,
          (row) => UI.decorate(row, { style: { background: palette.selected } }),
        ),
        { style: { '--fg-hover-background': palette.hover } },
        UI.h(
          'div',
          {
            style: { flex: 'none', width: 13, height: 13, color: selected ? palette.foreground : palette.muted },
          },
          UI.icon('mods/workspace-chrome/file-text.svg'),
        ),
        parts.length > 0
          ? UI.h(
              'div',
              {
                style: {
                  flex: 'none',
                  minWidth: 0,
                  maxWidth: 80,
                  whiteSpace: 'nowrap',
                  textOverflow: 'ellipsis',
                  overflow: 'hidden',
                  fontSize: 10.5,
                  color: palette.dim,
                },
              },
              parts.join('/'),
            )
          : null,
        UI.decorate(
          tip(
            UI.h('div', {
              style: {
                flex: '1 1 0%',
                minWidth: 0,
                whiteSpace: 'nowrap',
                textOverflow: 'ellipsis',
                overflow: 'hidden',
              },
            }),
            card.path,
          ),
          {},
          cleanLabel(name),
        ),
        card.draft === true
          ? UI.h(
              'div',
              {
                style: {
                  flex: 'none',
                  paddingInline: 4,
                  borderRadius: 3,
                  background: palette.raised,
                  fontSize: 9.5,
                  color: palette.warning,
                },
              },
              'unsaved',
            )
          : null,
        ticketCard(card, ticket)
          ? UI.h('div', {
              style: { width: 5, height: 5, flex: 'none', borderRadius: 999, background: palette.accent },
            })
          : null,
      );
    }

    renderList(palette) {
      const rows = this.rows();
      const total = this.files.length + this.draftCards().length;
      const list = UI.h(UI.VirtualList, {
        'data-files-id': 'obsidian-cards',
        count: rows.length,
        height: ROW_HEIGHT,
        rowKey: (index) => rows[index].path,
        build: (range) =>
          rows
            .slice(range.start, range.end)
            .map((card, offset) => this.cardRow(card, palette, this.ticket, range.start + offset)),
        onItemClick: (path, task) => this.choose(path, task),
        ref: UI.attach(this.scroll),
        style: { width: '100%', height: '100%' },
      });
      return UI.h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', flex: '1 1 0%', minHeight: 0, minWidth: 0 } },
        Boolean(this.error)
          ? UI.h(
              'div',
              {
                style: {
                  display: 'flex',
                  paddingInline: 8,
                  paddingBlock: 6,
                  gap: 6,
                  alignItems: 'center',
                  flex: 'none',
                },
              },
              UI.h(
                'div',
                { style: { display: 'flex', flexDirection: 'column', flex: '1 1 0%', minWidth: 0, gap: 1 } },
                UI.decorate(
                  tip(
                    UI.h('div', {
                      style: {
                        fontSize: 11.5,
                        color: palette.danger,
                        whiteSpace: 'nowrap',
                        textOverflow: 'ellipsis',
                        overflow: 'hidden',
                      },
                    }),
                    this.error,
                  ),
                  {},
                  this.error,
                ),
                UI.decorate(
                  tip(
                    UI.h('div', {
                      style: {
                        fontSize: 10.5,
                        color: palette.dim,
                        whiteSpace: 'nowrap',
                        textOverflow: 'ellipsis',
                        overflow: 'hidden',
                      },
                    }),
                    this.folder,
                  ),
                  {},
                  `${this.folder} on ${this.machine || 'this computer'}`,
                ),
              ),
              button('obsidian-retry', 'Retry', palette, (_e, task) => this.load(task)),
              button('obsidian-change-folder', 'Change…', palette, (event, task) =>
                this.onChooseVault(task, event),
              ),
            )
          : null,
        UI.h(
          'div',
          {
            style: {
              display: 'flex',
              paddingInline: 6,
              paddingBlock: 4,
              gap: 4,
              alignItems: 'center',
              flex: 'none',
            },
          },
          field('obsidian-filter', this.query, palette),
          rows.length !== total
            ? UI.h('div', { style: { fontSize: 10.5, color: palette.dim } }, `${rows.length}/${total}`)
            : null,
        ),
        UI.h(
          'div',
          {
            'data-files-id': 'obsidian-scroll-region',
            style: { flex: '1 1 0%', minHeight: 0, position: 'relative' },
          },
          UI.h(
            'div',
            { style: { position: 'absolute', inset: 0 } },
            UI.h(
              'div',
              {
                'data-files-id': 'obsidian-list',
                tabIndex: 0,
                'aria-label': 'Markdown files', role: 'listbox',
                'aria-activedescendant': rows[this.cursor] ? 'fg-card-' + this.cursor : undefined,
                onKeyDown: UI.bind((event, task) => this.key(event, task)),
                ref: UI.attach(this.listFocus),
                style: { width: '100%', height: '100%', minHeight: 0 },
              },
              list,
            ),
          ),
        ),
        !rows.length
          ? message(
              this.loading
                ? 'Loading files…'
                : this.filter
                  ? 'No matching files'
                  : this.error
                    ? ''
                    : 'No Markdown files in this folder',
              palette,
            )
          : null,
        this.limited ? message(`Showing the first ${MAX_CARDS} files`, palette) : null,
      );
    }

    // The panel header above carries the card chip and the vault picker; this
    // tab is either the card itself or, on request, the card list.
    render(palette, expanded, cx, placeActions) {
      // A hidden-then-shown panel is not a tab switch: restart the tab here.
      if (this.needsActivate && this.context && this.isVisible()) {
        this.needsActivate = false;
        this.activate(this.context, cx);
      }
      this.syncFolder(cx);
      this.syncTicket(cx);
      if (!this.folder) {
        return UI.h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', flex: '1 1 0%', minHeight: 0, minWidth: 0 } },
          UI.h(
            'div',
            {
              style: { display: 'flex', flexDirection: 'column', padding: 12, gap: 6, alignItems: 'flex-start' },
            },
            UI.h(
              'div',
              { style: { color: palette.foreground } },
              'Choose a Markdown folder',
            ),
            UI.h(
              'div',
              { style: { fontSize: 11.5, color: palette.dim } },
              `For example Documents/Projects/Notes. Markdown files named after their ticket (DZ-4382.md) open for the space on ${this.machine || 'this computer'}.`,
            ),
            button('obsidian-choose-empty', 'Choose folder…', palette, (event, task) =>
              this.onChooseVault(task, event),
            ),
          ),
        );
      }
      if (this.listOpen || !this.selected)
        return UI.decorate(this.renderList(palette), { style: { flex: '1 1 0%' } });
      return UI.h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', flex: '1 1 0%', minHeight: 0, minWidth: 0 } },
        this.missing
          ? UI.h(
              'div',
              {
                style: {
                  display: 'flex',
                  paddingInline: 8,
                  paddingBlock: 5,
                  gap: 6,
                  alignItems: 'center',
                  flex: 'none',
                  background: palette.raised,
                },
              },
              UI.h(
                'div',
                { style: { flex: '1 1 0%', minWidth: 0, fontSize: 11.5, color: palette.warning } },
                'This file is no longer in the folder. Your draft is preserved.',
              ),
              button('obsidian-locate', 'Choose another…', palette, (_e, task) => this.toggleList(task)),
            )
          : null,
        this.editor.render(palette, expanded, { placeActions }),
      );
    }

    toggleList(cx) {
      this.listOpen = !this.listOpen;
      this.autoList = false;
      if (this.listOpen) {
        // The list hides the card and its Find bar; leaving the bar open would
        // bring it back, unopened, when the card is shown again.
        this.editor.closeFind(cx, false);
        cx.timer.after(0, (task) => {
          if (this.listOpen) this.listFocus.focus();
        });
      } else if (this.editor.selected) this.editor.focusEditor(this.editor.selected, cx);
      else if (!this.focusList()) this.returnFocus(cx);
      cx.notify();
    }
  }

  return { Obsidian: Obsidian };
}
