export default function create(plugBindings) {
const isWorkingTree = plugBindings.git.isWorkingTree;
const WORKING_TREE = plugBindings.git.WORKING_TREE;

const sameFileEntry = plugBindings.sourceControlState.sameFileEntry;


// Compare refs, commit history and comparison runs. Mixed into SourceControl.
const historyMethods = {
  loadRefs(cx, force = false) {
    const context = this.context, state = this.state;
    if (!context.repo || state.mode !== "Compare") return;
    // Mode and space switches re-enter Compare; the refs for this repository
    // and state are already loading or loaded. Only an explicit refresh (the
    // mode button, a repository change, or Fetch) starts another request.
    const current = this.refsRequest;
    if (!force && current && current.context === context && current.state === state) return;
    const request = this.refsRequest = { context, state };
    cx.spawn(async task => {
      try {
        const refs = await context.repo.refs();
        if (this.refsRequest !== request || this.context !== context || this.state !== state) return;
        if (refs.length !== this.picker.refs.length || refs.some((ref, i) => ref.value !== this.picker.refs[i].value)) {
          this.picker.refs = refs;
          if (this.picker.endpoint && this.isVisible()) task.notify();
        }
      } catch (error) {
        if (this.refsRequest !== request) return;
        // A failed load must not disable the retry that a mode re-entry
        // performs; keep the message, drop the request.
        this.refsRequest = null;
        if (this.context === context && this.state === state
          && this.problem !== String(error)) {
          this.problem = String(error);
          if (this.isVisible()) task.notify();
        }
      }
    });
  },

  fileHistory(path, cx) {
    this.state.history = { path, commits: [], loaded: false, loading: false };
    if (this.state.mode !== 'History') this.setMode('History', cx);
    else {
      this.clearFile(cx);
      this.loadHistory(cx);
    }
    cx.notify();
  },

  captureCheckpoint(cx) {
    const { state, context } = this;
    if (state.capturing || !context.repo) return;
    state.capturing = true;
    this.problem = null;
    cx.notify();
    cx.spawn(async task => {
      try {
        const id = await context.repo.checkpoint();
        if (this.state !== state || this.context !== context) return;
        const reviewing = state.checkpoint && state.base === state.checkpoint && isWorkingTree(state.target);
        state.checkpoint = id;
        state.checkpointTime = new Date().toLocaleTimeString();
        if (reviewing && state.mode === 'Compare' && this.picker.ref('base') === state.base && isWorkingTree(this.picker.ref('target'))) {
          this.picker.setRef('base', id);
          this.compare(task);
        }
      } catch (error) {
        if (this.state === state) this.problem = String(error);
      } finally {
        state.capturing = false;
        task.notify();
      }
    });
  },

  loadHistory(cx, force = false) {
    const context = this.context, history = this.state.history;
    if (!context.repo || history.loading || (history.loaded && !force)) return;
    const redrawStart = !!history.error || !history.commits.length;
    history.head = context.snapshot?.head;
    history.loading = true;
    history.error = null;
    const generation = history.loadGeneration = {};
    cx.spawn(async task => {
      try {
        const commits = await context.repo.history(200, history.path);
        if (this.context === context && this.state.history === history && history.loadGeneration === generation) {
          history.commits = commits;
          history.loaded = true;
          if (history.commit && !commits.some(commit => commit.sha === history.commit.sha)) {
            history.commit = null;
            history.files = null;
            this.clearFile(task);
          }
        }
      } catch (error) {
        if (this.context === context && this.state.history === history && history.loadGeneration === generation) history.error = String(error);
      } finally {
        if (history.loadGeneration === generation) history.loading = false;
        if (this.context === context && this.state.history === history && history.loadGeneration === generation && this.isVisible()) task.notify();
      }
    });
    if (redrawStart) cx.notify();
  },

  selectCommit(commit, cx) {
    const context = this.context, history = this.state.history, generation = history.generation = {};
    const hadError = !!history.error;
    history.error = null;
    cx.spawn(async task => {
      try {
        const parent = await context.repo.commitParent(commit.sha);
        const files = await context.repo.commitFiles(commit.sha, parent);
        if (this.context !== context || this.state.history !== history || history.generation !== generation || this.state.mode !== "History") return;
        history.commit = { ...commit, parent };
        history.files = files;
        this.cursor = null;
        this.clearFile(task);
      } catch (error) {
        if (this.context === context && this.state.history === history && history.generation === generation && this.state.mode === "History") {
          history.error = String(error);
          if (this.isVisible()) task.notify();
        }
      }
    });
    if (hadError) cx.notify();
  },

  backHistory(cx) {
    this.state.history.generation = {};
    this.state.history.commit = null;
    this.state.history.files = null;
    this.clearFile(cx);
    this.cursor = null;
    cx.notify();
  },

  fetchLabel() {
    const remotes = new Set();
    const upstream = String(this.context?.snapshot?.upstream ?? "").trim();
    const upstreamRemote = upstream.includes("/") ? upstream.split("/")[0] : null;
    for (const value of [this.picker.ref('base'), this.picker.ref('target'), this.state.base, this.state.target, upstream]) {
      const text = String(value ?? "").trim();
      if (!text || isWorkingTree(text)) continue;
      const full = /^refs\/remotes\/([^/]+)\//.exec(text);
      if (full) remotes.add(full[1]);
      else if (upstreamRemote && (text === upstream || text.startsWith(`${upstreamRemote}/`))) remotes.add(upstreamRemote);
    }
    return remotes.size === 1 ? `Fetch ${[...remotes][0]}` : "Fetch remotes";
  },

  remoteForRef(value, remotes) {
    const text = String(value ?? "").trim();
    if (!text || isWorkingTree(text)) return null;
    const full = /^refs\/remotes\/(.+)$/.exec(text);
    if (full) {
      const rest = full[1];
      const known = remotes.filter(remote => rest.startsWith(`${remote}/`)).sort((a, b) => b.length - a.length)[0];
      return known ?? rest.split("/")[0];
    }
    const known = remotes.filter(remote => text === remote || text.startsWith(`${remote}/`))
      .sort((a, b) => b.length - a.length)[0];
    return known ?? null;
  },

  fetchRemote(cx) {
    const context = this.context, repo = context?.repo;
    if (!repo || this.fetching || this.busy) return;
    this.fetching = true;
    this.problem = null;
    this.problemFile = null;
    if (this.isVisible()) cx.notify();
    const base = this.picker.ref('base'), target = this.picker.ref('target');
    cx.spawn(async task => {
      try {
        const known = await repo.remotes().catch(() => []);
        const wanted = new Set();
        for (const value of [base, target, this.state.base, this.state.target, context.snapshot?.upstream]) {
          const remote = this.remoteForRef(value, known);
          if (remote) wanted.add(remote);
        }
        await repo.fetch(wanted.size ? [...wanted] : null);
        if (this.context !== context) return;
        this.loadRefs(task, true);
        this.refresh(task);
      } catch (error) {
        if (this.context === context) {
          this.problem = String(error);
          this.problemFile = null;
        }
      } finally {
        this.fetching = false;
        if (this.context === context && this.isVisible()) task.notify();
      }
    });
  },

  compare(cx) {
    const missing = !this.picker.ref('target') ? 'target' : !this.picker.ref('base') ? 'base' : null;
    if (missing) {
      this.picker[missing].focus();
      this.picker.open(missing, cx);
      return;
    }
    this.picker.close();
    this.state.base = this.picker.ref('base');
    this.state.target = this.picker.ref('target');
    this.state.comparison = null;
    this.state.comparisonError = null;
    this.state.comparisonResolved = null;
    this.clearFile(cx);
    this.runComparison(this.state.base, this.state.target, cx, true);
  },

  runComparison(base, target, cx, manual, dirty = false) {
    const context = this.context, state = this.state, repo = context.repo, snapshot = context.snapshot;
    if (!repo || !snapshot) return;
    const ancestor = state.ancestor;
    const operation = { label: manual ? "Comparing…" : null };
    this.operation = operation;
    const current = () => this.context === context && this.state === state && this.operation === operation;
    if (manual) this.problem = null;
    cx.spawn(async task => {
      let changed = manual;
      try {
        // Use the resolved tips for the diff as well as the refresh baseline.
        const [baseOid, targetOid] = await Promise.all([
          isWorkingTree(base) ? null : repo.resolve(base),
          isWorkingTree(target) ? null : repo.resolve(target),
        ]);
        if (!current()) return;
        const resolved = state.comparisonResolved;
        // Switching between branches at the same commit still changes the HEAD label.
        const branch = base === "HEAD" || target === "HEAD" ? snapshot.branch : null;
        const tipsChanged = !resolved || resolved.base !== baseOid || resolved.target !== targetOid || resolved.branch !== branch;
        const working = !baseOid || !targetOid;
        if (!manual && !tipsChanged && (!working || !dirty) && !state.comparisonError) return;
        const comparison = await repo.compare(baseOid ?? WORKING_TREE, targetOid ?? WORKING_TREE, ancestor, snapshot, state.checkpoint);
        if (!current()) return;
        if (state.comparisonError && this.problem === state.comparisonError) {
          this.problem = null;
          changed = true;
        }
        state.comparisonError = null;
        const previous = state.comparison;
        const label = ref => ref === state.checkpoint ? 'Checkpoint ' + state.checkpointTime : ref === "HEAD" && snapshot.branch ? snapshot.branch
          : isWorkingTree(ref) ? WORKING_TREE : ref.replace(/^refs\/(heads|remotes|tags)\//, "");
        const from = ancestor && comparison.base && comparison.target ? `Common ancestor ${comparison.base.slice(0, 8)}` : label(base);
        comparison.label = `${from} → ${label(target)}`;
        comparison.summary = working ? comparison.label : label(target) + " into " + label(base);
        const sameEndpoints = previous && previous.base === comparison.base && previous.target === comparison.target;
        if (!sameEndpoints || previous.summary !== comparison.summary || previous.files.length !== comparison.files.length
          || comparison.files.some((file, i) => !sameFileEntry(previous.files[i], file))) {
          state.comparison = comparison;
          if (sameEndpoints && this.diff.request?.comparison === previous) this.diff.request.comparison = comparison;
          changed = true;
        }
        state.comparisonResolved = { base: baseOid, target: targetOid, branch };
        if (this.isVisible()) this.refreshSelection(task, working);
        else state.selectionDirty = true;
      } catch (error) {
        if (!current()) return;
        const text = String(error);
        if (this.problem !== text) changed = true;
        this.problem = state.comparisonError = text;
        this.problemFile = null;
      } finally {
        if (current()) {
          this.operation = null;
          if (changed && this.isVisible()) task.notify();
        }
      }
    });
    if (manual) cx.notify();
  },
};

return { historyMethods: historyMethods };
}
