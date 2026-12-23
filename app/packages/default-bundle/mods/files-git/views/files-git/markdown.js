import { markdownImages } from './markdown-images.js';
import { formCss } from '../../generated/bundled-ui.js';
import { lightSurface } from '../../content-theme.js';
import { styles } from './markdown-styles.js';

const isMarkdown = (path) => /\.(md|markdown)$/i.test(path);
const MAX_IMAGES = 24;
const MAX_NESTING = 5;
const MAX_EMBEDS = 20;
const MAX_TEXT = 800000;
// Constructed sheets belong to one document. Let closed windows release theirs.
const previewSheets = new WeakMap();

// Shiki and Mermaid output contains hidden styles and metadata. Only index prose
// and rendered labels, with the same offsets we will use to reveal each match.
function* visibleText(block) {
  const walker = block.ownerDocument.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  for (let node; (node = walker.nextNode());) {
    if (!node.parentElement.closest('style,script,defs,title,desc,[hidden]')) yield node;
  }
}

function missing(node, message) {
  const span = document.createElement('span');
  span.className = 'missing';
  span.textContent = message;
  node.replaceWith(span);
}

// Never highlight by source offsets. The search index and the matched range both use
// the final DOM text, including aliases, tables and nested notes.
function highlightMatch(article, match) {
  for (const mark of article.querySelectorAll('mark[data-match]')) mark.replaceWith(...mark.childNodes);
  if (!match) return;
  const block = article.children[match.id];
  if (!block) return;
  block.normalize();
  let offset = 0;
  const ranges = [];
  for (const node of visibleText(block)) {
    const from = Math.max(match.start - offset, 0);
    const to = Math.min(match.end - offset, node.length);
    if (from < to) {
      const range = article.ownerDocument.createRange();
      range.setStart(node, from);
      range.setEnd(node, to);
      ranges.push(range);
    }
    offset += node.length;
    if (offset >= match.end) break;
  }
  for (const range of ranges) {
    const mark = article.ownerDocument.createElement('mark');
    mark.dataset.match = '';
    range.surroundContents(mark);
  }
  block.querySelector('mark[data-match]')?.scrollIntoView({ block: 'nearest' });
}

async function codeBlocks(article) {
  for (const code of article.querySelectorAll('pre > code[class^="language-"]')) {
    const lang = code.classList[0].slice(9);
    if (code.textContent.length > 100000) continue;
    try {
      if (lang === 'mermaid') {
        const { diagram } = await import('../../generated/diagrams.js');
        const figure = document.createElement('div');
        figure.className = 'diagram';
        figure.innerHTML = await diagram(code.textContent);
        code.parentNode.replaceWith(figure);
      } else {
        const { highlight } = await import('../../generated/highlight.js');
        code.parentNode.outerHTML = await highlight(code.textContent.replace(/\n$/, ''), lang);
      }
    } catch {
      // Incomplete diagrams and unsupported grammars remain readable as source.
      code.dataset.fallback = 'plain';
    }
  }
}

export default function create(bindings) {
  const mountImages = markdownImages(bindings);
  const { React } = bindings.ctx;
  const h = React.createElement;
  const { openOverlay, readTextFile, notify, settings } = bindings.actions;
  const { openExternal } = bindings.openExternal;
  const { loadRevisionImage, loadWorkingImage } = bindings.imagePreview;
  const { imageTarget, revisionImagePath, workingImageResolver } = bindings.markdownAssets;

  async function prepareMarkdown(text, source, previous, publish, softBreaks = false) {
    if (previous?.input === text && !previous.incomplete && previous.softBreaks === softBreaks &&
        previous.source.on === source.on && previous.source.path === source.path &&
        previous.source.root === source.root && previous.source.revision === source.revision) {
      for (const check of previous.checks) check();
      return previous;
    }
    const { compile, css } = await import('../../generated/notes.js');
    const images = new Map(),
      links = [],
      pending = new Map();
    let remaining = MAX_TEXT,
      embeds = 0,
      incomplete = false;
    const index = (article) => ({
      article,
      css,
      input: text,
      source,
      softBreaks,
      images,
      attachments: pending,
      checks: new Set(),
      links,
      incomplete,
      entries: Array.from(article.children, (block, id) => ({
        id,
        text: block.querySelector('svg,style') ? Array.from(visibleText(block), n => n.data).join('') : block.textContent,
      })),
    });

    async function compileNote(content, file, ancestors) {
      const article = document.createElement('article');
      article.innerHTML = compile(content, softBreaks);
      const historical = file.revision != null;
      const resolve = historical ? null : workingImageResolver(file);
      const lineage = [...ancestors, file.path];
      const jobs = [];
      for (const node of article.querySelectorAll('[data-attachment],[data-wiki],a[href]')) {
        const wiki = node.hasAttribute('data-wiki');
        const path = node.dataset.attachment ?? node.dataset.wiki ?? node.getAttribute('href');
        const attachment = node.hasAttribute('data-attachment') || node.dataset.embed === 'yes';
        const relative = imageTarget(path, wiki);
        const label = node.textContent || path;
        if (attachment && relative) {
          const key = JSON.stringify([file.path, file.revision, file.on, wiki, relative, file.root]);
          if (!pending.has(key)) {
            if (pending.size >= MAX_IMAGES) {
              missing(node, 'Image limit reached');
              continue;
            }
            const load = async (cached, signal) => {
              if (historical) {
                const target = revisionImagePath(file.path, relative);
                return target && loadRevisionImage(target, file.revision, { ...file, signal }, cached);
              }
              const found = bindings.markdownAssets.directImage(file, relative, wiki) ?? await resolve(relative, wiki);
              signal.throwIfAborted();
              return found && loadWorkingImage(found.path, { root: found.root, on: file.on, signal }, cached);
            };
            pending.set(key, { load, on: file.on });
          }
          const slot = document.createElement('span');
          slot.dataset.imageSlot = key;
          slot.dataset.label = label;
          slot.dataset.loading = 'Loading ' + label + '…';
          node.replaceWith(slot);
          continue;
        }
        if (!wiki && !isMarkdown(path.split('#')[0])) {
          if (attachment) missing(node, label + ' · attachment unavailable');
          continue;
        }
        if (!wiki && /^(https?:|mailto:)/i.test(path)) continue;
        let [destination, section] = path.split('#');
        try {
          destination = wiki ? destination.trim() : decodeURIComponent(destination);
          if (!wiki && section) section = decodeURIComponent(section);
        } catch {
          missing(node, label);
          continue;
        }
        if (!destination) {
          node.href = '#' + encodeURIComponent(section || '');
          continue;
        }
        const note = isMarkdown(destination) ? destination : destination + '.md';
        if (/^[\\/]|[\\:\x00-\x1f\x7f]/.test(note)) {
          missing(node, label);
          continue;
        }
        const read = async () => {
          const found = historical ? { path: revisionImagePath(file.path, note) } : await resolve(note, wiki);
          if (!found?.path) throw Error('Note unavailable');
          if (attachment && lineage.includes(found.path)) throw Error('Circular embed');
          const raw = historical
            ? await file.repo.blob(file.revision, found.path)
            : await readTextFile(found.path, { on: file.on });
          if (raw == null || raw.includes('\0') || raw.length > MAX_TEXT) throw Error('Note unavailable');
          return { raw, next: { ...file, path: found.path } };
        };
        if (!attachment) {
          node.dataset.note = links.length;
          node.setAttribute('href', '#');
          links.push({ read, section });
          continue;
        }
        if (++embeds > MAX_EMBEDS || lineage.length >= MAX_NESTING) {
          missing(node, 'Embed limit reached');
          continue;
        }
        jobs.push(async () => {
          try {
            const { raw, next } = await read();
            remaining -= raw.length;
            if (remaining < 0) throw Error('Embed limit reached');
            const body = await compileNote(raw, next, lineage);
            body.className = 'embed';
            node.replaceWith(body);
          } catch (error) {
            incomplete = true;
            missing(node, label + ' · ' + error.message);
          }
        });
      }
      // Small prose-only files require one publish. Keep the previous model
      // visible during refresh, avoiding a flash of unresolved attachments.
      if (!ancestors.length && publish && !previous && (jobs.length || article.querySelector('pre > code[class]'))) {
        const initial = index(article.cloneNode(true));
        initial.incomplete = true;
        if (publish(initial) === false) return article;
      }
      await Promise.all([
        codeBlocks(article),
        ...Array.from({ length: Math.min(3, jobs.length) }, async () => {
          while (jobs.length) await jobs.shift()();
        }),
      ]);
      return article;
    }

    const model = index(await compileNote(text, source, []));
    publish?.(model);
    return model;
  }

  function Preview({ model, scroll, active, size, id }) {
    const host = React.useRef(null);
    const [pages, setPages] = React.useState([]);
    const request = React.useRef(0);
    const page = pages.at(-1) ?? model;
    // A background refresh can republish the same note while a link loads.
    // Invalidate navigation only when leaving its source or changing its text.
    const { path, root: folder, on, revision } = page.source;
    React.useLayoutEffect(() => () => {
      request.current++;
    }, [path, folder, on, revision, page.input, pages.length]);
    React.useLayoutEffect(() => {
      const el = host.current;
      const root = el.shadowRoot ?? el.attachShadow({ mode: 'open' });
      const doc = el.ownerDocument;
      let previewSheet = previewSheets.get(doc);
      if (!previewSheet) {
        previewSheet = new doc.defaultView.CSSStyleSheet();
        previewSheet.replaceSync(styles + page.css + formCss);
        previewSheets.set(doc, previewSheet);
      }
      root.adoptedStyleSheets = [previewSheet];
      const article = doc.importNode(page.article, true);
      root.replaceChildren(article);
      const headings = [...article.querySelectorAll('h1,h2,h3,h4,h5,h6')];
      if (headings.length > 1) {
        const outline = doc.createElement('select');
        outline.setAttribute('aria-label', 'Jump to heading');
        outline.className = 'plug-select';
        outline.style.cssText = 'display:block;position:sticky;top:0;z-index:2;max-width:100%';
        for (const heading of [null, ...headings]) {
          const option = doc.createElement('option');
          option.textContent = heading ? '\u00a0'.repeat(2 * (Number(heading.tagName[1]) - 1)) + heading.textContent : 'Headings';
          outline.append(option);
          if (heading) heading.style.scrollMarginTop = '34px';
        }
        outline.onchange = () => headings[outline.selectedIndex - 1]?.scrollIntoView({ block: 'start' });
        root.prepend(outline);
      }
      if (pages.length) {
        const back = doc.createElement('button');
        back.className = 'plug-btn small';
        back.textContent = '← Back';
        back.onclick = () => setPages((stack) => stack.slice(0, -1));
        article.prepend(back);
      }
      if (scroll) scroll.element = article;
      el.scrollTop = page.top ?? 0;
      const jump = (target) => {
        const heading = [...article.querySelectorAll('h1,h2,h3,h4,h5,h6')].find((h) => h.textContent === target);
        (root.getElementById(target) ?? heading)?.scrollIntoView({ block: 'start' });
      };
      if (page.section && page.top == null) jump(page.section);
      const stopImages = mountImages(page, article, el);
      const click = async (event) => {
        const target = event.target.closest('a, img[data-asset]');
        if (!target) return;
        event.preventDefault();
        if (target.dataset.asset) {
          const asset = page.images.get(target.dataset.asset);
          if (asset)
            openOverlay({
              mod: 'files-git-image',
              kind: 'dialog',
              frame: 'none',
              width: 1,
              height: 1,
              props: {
                ...asset,
                name: target.alt,
                fileName: JSON.parse(target.dataset.asset)[4].split('/').pop(),
              },
            });
          return;
        }
        const link = page.links[target.dataset.note];
        const href = target.getAttribute('href');
        if (link) {
          const token = ++request.current;
          try {
            const { raw, next } = await link.read();
            if (request.current !== token) return;
            const visit = {};
            let opened = false;
            await prepareMarkdown(raw, next, null, (model) => {
              if (!opened && request.current !== token) return false;
              const entry = { ...model, section: link.section, visit };
              if (!opened) setPages(stack => [...stack, entry]);
              else setPages(stack => stack.map(p => p.visit === visit ? { ...entry, top: p.top } : p));
              opened = true;
              return true;
            }, page.softBreaks);
          } catch {
            if (request.current === token) notify({ title: 'Note unavailable', body: target.textContent });
          }
        } else if (/^(https?:|mailto:)/i.test(href)) openExternal(href);
        else if (href?.startsWith('#')) {
          try {
            jump(decodeURIComponent(href.slice(1)));
          } catch {
            /* invalid fragment */
          }
        }
      };
      article.addEventListener('click', click);
      article.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && event.target.matches('img[data-asset]')) click(event);
      });
      return () => {
        stopImages();
        page.top = el.scrollTop;
        if (scroll?.element === article) scroll.element = null;
      };
    }, [page, scroll, pages.length]);
    React.useLayoutEffect(() => {
      const article = host.current.shadowRoot.querySelector('article');
      article.classList.toggle('light', lightSurface(host.current));
    });
    React.useLayoutEffect(() => {
      const article = host.current.shadowRoot.querySelector('article');
      if (!pages.length) highlightMatch(article, active);
    }, [page, active, pages.length]);
    return h('div', {
      'data-markdown': id,
      ref: host,
      style: { height: '100%', overflow: 'auto', fontSize: size },
    });
  }

  function markdownPreview(id, _text, _scroll, size, model, find) {
    const body = model
      ? h(Preview, {
          key: model.source.path,
          model,
          scroll: _scroll,
          active: find?.active,
          size: size || settings().font_size,
          id,
        })
      : 'Preparing preview…';
    return h(
      'div',
      { 'data-files-id': id + '-scroll', style: { minWidth: 0, minHeight: 0, flex: '1 1 0%', overflow: 'hidden' } },
      body,
    );
  }
  return {
    isMarkdown,
    prepareMarkdown,
    markdownPreview,
    buildMarkdownSearch: (_text, model) => model ?? { entries: [] },
  };
}
