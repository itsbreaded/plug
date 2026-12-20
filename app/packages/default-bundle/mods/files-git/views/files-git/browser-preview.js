const MAX_ASSETS = 32;
const MAX_BYTES = 12 * 1024 * 1024;

// Only resolve relative descendants of the HTML directory, on the document's own machine.
export function relativePath(url) {
  let path;
  try { path = decodeURIComponent(url.split(/[?#]/)[0]).replaceAll('\\', '/'); }
  catch { return null; }
  if (/^\/|[:\u0000-\u001f]/.test(path)) return null;
  const parts = path.split('/').filter(part => part && part !== '.');
  if (!parts.length || parts.some(part => part === '..' || /[ .]$/.test(part))) return null;
  return parts.join('/');
}

function asData(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export default function create(bindings) {
  const { ctx, paths: { parentDirectory, joinPath }, fileAccess: { pathIsContained } } = bindings;
  const R = ctx.React;
  const h = R.createElement;

  async function prepare(original, source, signal) {
    const { path, revision, on, repo } = source;
    const root = parentDirectory(path);
    // Parse off-window so source attributes never request assets from the host.
    const page = document.implementation.createHTMLDocument('');
    page.documentElement.innerHTML = original;
    page.querySelectorAll('base,meta[http-equiv],iframe,object,embed').forEach(node => node.remove());
    const assets = new Map();
    let bytes = 0, missing = 0;
    async function load(file, kind) {
      const full = root ? joinPath(root, file) : file;
      if (kind !== 'img') {
        let text;
        if (revision) text = await repo.blob(revision, full);
        else {
          if (!root || !await pathIsContained(full, root, on)) return;
          text = await bindings.actions.readTextFile(full, { on });
          if (!await pathIsContained(full, root, on)) return;
        }
        if (typeof text !== 'string' || text.includes('\0')) return;
        const size = new TextEncoder().encode(text).length;
        bytes += size;
        return size < 1024 * 1024 - 4 && bytes < MAX_BYTES ? text : null;
      }
      const ext = bindings.imageFormat.imageExtension(file);
      if (!ext) return;
      const consume = body => {
        signal.throwIfAborted();
        bytes += body.byteLength;
        const type = 'image/' + ({ jpg: 'jpeg', svg: 'svg+xml', ico: 'x-icon' }[ext] ?? ext);
        return bytes < MAX_BYTES ? asData(new Blob([body], { type })) : null;
      };
      return revision
        ? bindings.imagePreview.loadRevisionImage(full, revision, source, null, consume)
        : bindings.imagePreview.loadWorkingImage(full, { root, on }, null, consume);
    }
    for (const element of page.querySelectorAll('[href],[src],[srcset]')) {
      signal.throwIfAborted();
      const kind = element.localName;
      const raw = element.getAttribute(kind === 'link' ? 'href' : 'src') ?? '';
      if (kind === 'a' && element.getAttribute('href')?.startsWith('#')) continue;
      for (const name of ['href','src','srcset']) element.removeAttribute(name);
      if (kind === 'img' && raw.startsWith('data:image/')) {
        element.setAttribute('src', raw);
        continue;
      }
      const css = kind === 'link' && element.rel === 'stylesheet';
      if (!css && kind !== 'script' && kind !== 'img') continue;
      const file = relativePath(raw);
      const key = kind + ':' + file;
      if (file && (!css || /\.css$/i.test(file)) && (kind !== 'script' || /\.[cm]?js$/i.test(file))
          && !assets.has(key) && assets.size < MAX_ASSETS && bytes < MAX_BYTES) {
        assets.set(key, await load(file, kind).catch(() => null));
      }
      const value = assets.get(key);
      if (value == null) {
        missing++;
        if (kind === 'script') element.remove();
      } else if (css) {
        const style = page.createElement('style');
        style.textContent = value.replace(/<\/style/gi, '<\\/style');
        element.replaceWith(style);
      } else if (kind === 'script') {
        element.textContent = value.replace(/<\/script/gi, '<\\/script');
      } else element.setAttribute('src', value);
    }
    return { html: page.documentElement.outerHTML, missing };
  }

  function status(text, role = 'status') {
    return h('div', { role, className: 'plug-hint', style: { padding: '4px 8px' } }, text);
  }

  function Preview({ original, source, documentId }) {
    const [content, setContent] = R.useState(null);
    R.useEffect(() => {
      const abort = new AbortController();
      const timer = setTimeout(() => {
        prepare(original, source, abort.signal).then(
          next => { if (!abort.signal.aborted) setContent(next); },
          () => { if (!abort.signal.aborted) setContent({ error: 'Cannot prepare HTML preview.' }); },
        );
      }, 100);
      return () => { clearTimeout(timer); abort.abort(); };
    }, [original, documentId, source.refresh]);
    if (content?.error) return status(content.error, 'alert');
    if (!content) return status('Loading preview…');
    return h(R.Fragment, null,
      content.missing > 0 && status('Some HTML resources were unavailable or blocked.'),
      h(ctx.views.html.Preview, { documentId, html: content.html }));
  }

  function render(original, source) {
    const documentId = JSON.stringify([source.on, source.root, source.path, source.revision, source.side]);
    return h(Preview, { key: documentId, original, source, documentId });
  }
  return { render, browserPreviewMethods: {
    openBrowserPreview(doc, cx) {
      if (doc.external !== 'html' || doc.truncated || doc.conflict) return;
      this.htmlSource = false;
      this.closeFind(cx);
      this.focusReader(cx);
      cx.notify();
    },
    closeBrowserPreview(cx) {
      if (this.selected?.external !== 'html') return;
      this.htmlSource = true;
      this.focusReader(cx);
      cx.notify();
    },
  } };
}
