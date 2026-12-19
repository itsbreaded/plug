import { DOMPurify } from '../../generated/media.js';

const policy = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'";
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
  const { ctx, preview, paths: { parentDirectory, joinPath }, fileAccess: { pathIsContained } } = bindings;
  const R = ctx.React;
  const h = R.createElement;

  async function prepare(original, path, on, signal) {
    const root = parentDirectory(path);
    const clean = DOMPurify.sanitize(original, {
      WHOLE_DOCUMENT: true, RETURN_DOM: true, USE_PROFILES: { html: true },
      ADD_TAGS: ['link'], FORBID_TAGS: ['base', 'form', 'iframe', 'object', 'embed', 'meta', 'script'],
      FORBID_ATTR: ['srcset', 'action', 'formaction', 'target', 'ping', 'poster', 'autofocus'],
    });
    const assets = new Map();
    let bytes = 0;
    async function load(file, css) {
      const full = joinPath(root, file);
      if (css) {
        if (!await pathIsContained(full, root, on)) return;
        const text = await bindings.actions.readTextFile(full, { on });
        if (typeof text !== 'string' || !await pathIsContained(full, root, on)) return;
        bytes += text.length;
        return bytes < MAX_BYTES ? text : null;
      }
      const ext = bindings.imageFormat.imageExtension(file);
      if (!ext) return;
      return bindings.imagePreview.loadWorkingImage(full, { root, on }, null, body => {
        signal.throwIfAborted();
        bytes += body.byteLength;
        const type = 'image/' + ({ jpg: 'jpeg', svg: 'svg+xml', ico: 'x-icon' }[ext] ?? ext);
        return bytes < MAX_BYTES ? asData(new Blob([body], { type })) : null;
      });
    }
    for (const element of clean.querySelectorAll('[href],[src]')) {
      signal.throwIfAborted();
      const css = element.tagName === 'LINK' && element.rel === 'stylesheet';
      const img = element.tagName === 'IMG';
      const raw = element.getAttribute(css ? 'href' : 'src') ?? '';
      element.removeAttribute('href');
      element.removeAttribute('src');
      if (img && raw.startsWith('data:image/')) {
        element.setAttribute('src', raw);
        continue;
      }
      if (!root || (!css && !img)) continue;
      const file = relativePath(raw);
      if (!file || (css && !/\.css$/i.test(file)) || bytes >= MAX_BYTES) continue;
      if (!assets.has(file) && assets.size < MAX_ASSETS) {
        assets.set(file, await load(file, css).catch(() => null));
      }
      const value = assets.get(file);
      if (!value) continue;
      if (css) {
        const style = clean.ownerDocument.createElement('style');
        style.textContent = value.replace(/<\/style/gi, '<\\/style');
        element.replaceWith(style);
      } else element.setAttribute('src', value);
    }
    const meta = clean.ownerDocument.createElement('meta');
    meta.httpEquiv = 'Content-Security-Policy';
    meta.content = policy;
    clean.querySelector('head').prepend(meta);
    return '<!doctype html>' + clean.outerHTML;
  }

  function Preview({ original, path, on }) {
    const [content, setContent] = R.useState(null);
    const [failed, setFailed] = R.useState(false);
    R.useEffect(() => {
      const abort = new AbortController();
      prepare(original, path, on, abort.signal).then(
        html => { if (!abort.signal.aborted) setContent(html); },
        () => { if (!abort.signal.aborted) setFailed(true); },
      );
      return () => abort.abort();
    }, [original, path, on]);
    if (failed) return h('p', { role: 'alert' }, 'Cannot prepare HTML preview.');
    if (!content) return h('p', null, 'Loading preview…');
    return h('iframe', { sandbox: '', title: 'Static HTML preview', referrerPolicy: 'no-referrer',
      style: { border: 0, width: '100%', height: '80%', background: 'white' }, srcDoc: content });
  }

  return { browserPreviewMethods: {
    openBrowserPreview(doc) {
      if (doc.conflict || this.dirty(doc)) return preview.error(Error('Resolve conflicts and save before previewing.'));
      if (typeof doc.original !== 'string') return preview.error(Error('Wait for the HTML file to load.'));
      preview.show('Static HTML preview · Scripts and external resources disabled',
        h(Preview, { original: doc.original, path: doc.path, on: doc.on }));
    },
    closeBrowserPreview() { preview.close(); },
  } };
}
