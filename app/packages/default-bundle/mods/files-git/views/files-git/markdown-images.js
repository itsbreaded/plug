import { imageTransfer } from './image-queue.js';

// Keep the compiled article immutable. Each mounted preview owns its requests,
// so a detached window, a linked page and the original note can come and go.
export function markdownImages(bindings) {
  const recent = new Map();

  return function mount(page, article, scroller) {
    const controller = new AbortController();
    const { signal } = controller;
    const doc = article.ownerDocument;
    const groups = new Map();
    for (const node of article.querySelectorAll('[data-image-slot]')) {
      const key = node.dataset.imageSlot;
      if (!page.attachments.has(key)) continue;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(node);
    }

    function replace(slot, child) {
      // A late image above the viewport must not move the line being read.
      const above = slot.getBoundingClientRect().bottom <= scroller.getBoundingClientRect().top;
      const height = above && article.offsetHeight;
      const top = scroller.scrollTop;
      slot.replaceChildren(child);
      // An inline span's own box excludes its image. Measure the article's
      // change in flow, including wrapping, rather than the span's height.
      if (above) scroller.scrollTop = top + article.offsetHeight - height;
    }

    for (const [key, slots] of groups) {
      const { load, on } = page.attachments.get(key);
      const peer = on && bindings.peerId(on);
      const id = JSON.stringify([peer, key]);
      const current = () => !signal.aborted && (!on || (peer && peer === bindings.peerId(on)));
      const priority = () => {
        const view = scroller.getBoundingClientRect();
        let distance = Number.MAX_SAFE_INTEGER;
        for (const node of slots) {
          const box = node.getBoundingClientRect();
          distance = Math.min(distance, Math.max(0, box.top - view.bottom, view.top - box.bottom));
        }
        return distance;
      };

      async function show(asset) {
        const url = asset && bindings.imageUrl(asset.path);
        if (!url) throw Error('Missing image');
        if (slots.every(slot => slot.firstChild?.src === url)) return;
        const picture = doc.createElement('img');
        picture.src = url;
        const pictures = slots.map(() => picture.cloneNode());
        await Promise.all(pictures.map(img => img.decode()));
        if (!current()) return;
        page.images.set(key, asset);
        recent.delete(id);
        recent.set(id, asset);
        if (recent.size > 64) recent.delete(recent.keys().next().value);
        for (const slot of slots) {
          if (slot.firstChild?.src === url) continue;
          const img = pictures.pop();
          img.alt = slot.dataset.label;
          img.dataset.asset = key;
          img.tabIndex = 0;
          img.setAttribute('role', 'button');
          const size = /^(\d+)(?:x(\d+))?$/.exec(img.alt);
          if (size) img.width = Number(size[1]);
          if (size?.[2]) img.height = Number(size[2]);
          replace(slot, img);
        }
      }

      let busy = false;
      async function refresh(retry = false) {
        if (busy || !current()) return;
        busy = true;
        const cached = !retry && recent.get(id);
        try {
          if (cached && bindings.imageUrl(cached.path)) await show(cached);
          if (!current()) return;
          const asset = await imageTransfer(on, () => load(cached || undefined, signal), { priority, signal });
          if (current() && (asset !== cached || !page.images.has(key))) await show(asset);
        } catch {
          if (!current()) return;
          page.images.delete(key);
          recent.delete(id);
          for (const slot of slots) {
            const button = doc.createElement('button');
            button.type = 'button';
            button.className = 'plug-btn small';
            button.dataset.retry = slot.dataset.label + ' · Retry image';
            button.setAttribute('aria-label', button.dataset.retry);
            button.onclick = () => {
              for (const node of slots) node.replaceChildren();
              void refresh(true);
            };
            replace(slot, button);
          }
        } finally { busy = false; }
      }
      const check = () => { if (on && page.images.has(key)) void refresh(); };
      page.checks.add(check);
      signal.addEventListener('abort', () => page.checks.delete(check), { once: true });
      void refresh();
    }
    return () => controller.abort();
  };
}
