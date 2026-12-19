import tooltipCss from './tooltip.css?inline';

const hoverDelay = 500;
const viewportMargin = 8;

export function installTooltips(win: Window): () => void {
  const doc = win.document;
  const sheet = doc.createElement('style');
  sheet.textContent = tooltipCss;
  doc.head.append(sheet);

  const tooltip = doc.createElement('div');
  tooltip.className = 'plug-tooltip';
  tooltip.popover = 'manual';
  tooltip.setAttribute('role', 'tooltip');
  tooltip.id = 'plug-hover-tooltip';
  doc.body.append(tooltip);

  let target: Element | null = null;
  let label = '';
  let temporaryName = false;
  let addedDescription = false;
  let timer: number | undefined;
  let x = 0;
  let y = 0;
  let positionFrame = 0;

  // An empty title suppresses Chromium's native tooltip, including inherited
  // titles. Keep it empty only while we own this hover.
  function dismiss(): void {
    win.clearTimeout(timer);
    win.cancelAnimationFrame(positionFrame);
    positionFrame = 0;
    if (tooltip.matches(':popover-open')) tooltip.hidePopover();
    if (target && addedDescription) {
      const ids = (target.getAttribute('aria-describedby') ?? '').split(/\s+/)
        .filter((id) => id && id !== tooltip.id);
      if (ids.length) target.setAttribute('aria-describedby', ids.join(' '));
      else target.removeAttribute('aria-describedby');
    }
    addedDescription = false;
  }

  const observer = new MutationObserver(() => {
    if (!target?.isConnected || !target.checkVisibility()) {
      clearHover();
      return;
    }
    const next = target.getAttribute('title');
    if (next === '') return;
    if (!next) {
      clearHover();
      return;
    }
    if (temporaryName && target.getAttribute('aria-label') === label) target.setAttribute('aria-label', next);
    label = next;
    tooltip.textContent = label;
    target.setAttribute('title', '');
    if (tooltip.matches(':popover-open')) position();
  });

  function clearHover(): void {
    dismiss();
    observer.disconnect();
    if (target?.getAttribute('title') === '') target.setAttribute('title', label);
    if (temporaryName && target?.getAttribute('aria-label') === label) target.removeAttribute('aria-label');
    temporaryName = false;
    target = null;
    label = '';
  }

  function position(): void {
    const rect = tooltip.getBoundingClientRect();
    const near = target?.getAttribute('data-plug-tooltip-anchor') === 'near';
    const below = y + (near ? 9 : 18);
    const left = Math.max(viewportMargin, Math.min(x + (near ? 5 : 10), win.innerWidth - rect.width - viewportMargin));
    const top = Math.max(viewportMargin,
      below + rect.height + viewportMargin <= win.innerHeight ? below : y - rect.height - viewportMargin);
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${top}px`;
  }

  function show(): void {
    if (!target?.isConnected || !target.checkVisibility()) {
      clearHover();
      return;
    }
    tooltip.textContent = label;
    tooltip.showPopover();
    position();
    const existing = target.getAttribute('aria-describedby');
    if (!existing?.split(/\s+/).includes(tooltip.id)) {
      target.setAttribute('aria-describedby', existing ? `${existing} ${tooltip.id}` : tooltip.id);
      addedDescription = true;
    }
  }

  function titledElement(node: EventTarget | null): Element | null {
    // Use structural detection across plugin window realms.
    return (node as Element | null)?.closest?.('[title]') ?? null;
  }

  function enter(event: PointerEvent): void {
    if (event.pointerType === 'touch' || event.buttons) return;
    // Detached window controls live inside the body's shadow root.
    const next = titledElement(event.target === doc.body ? event.composedPath()[0] ?? null : event.target);
    if (next === target) return;
    clearHover();
    const title = next?.getAttribute('title');
    if (!next || !title?.trim()) return;
    target = next;
    label = title;
    x = event.clientX;
    y = event.clientY;
    temporaryName = next.matches('button, [role="button"], a[href], input') &&
      !next.hasAttribute('aria-label') && !next.hasAttribute('aria-labelledby') &&
      !next.textContent?.trim() && !next.querySelector('img[alt]:not([alt=""])');
    if (temporaryName) next.setAttribute('aria-label', label);
    next.setAttribute('title', '');
    observer.observe(next, { attributes: true, attributeFilter: ['title'] });
    observer.observe(doc.body, { childList: true, subtree: true });
    timer = win.setTimeout(show, hoverDelay);
  }

  function move(event: PointerEvent): void {
    if (!target || event.pointerType === 'touch') return;
    x = event.clientX;
    y = event.clientY;
    if (positionFrame || !tooltip.matches(':popover-open')) return;
    positionFrame = win.requestAnimationFrame(() => {
      positionFrame = 0;
      position();
    });
  }

  function leave(event: PointerEvent): void {
    if (target && titledElement(event.relatedTarget) !== target) clearHover();
  }

  function onKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') dismiss();
  }

  const listeners = new AbortController();
  const options = { capture: true, signal: listeners.signal };
  doc.addEventListener('pointerover', enter, options);
  doc.addEventListener('pointermove', move, options);
  doc.addEventListener('pointerout', leave, options);
  doc.addEventListener('pointerdown', dismiss, options);
  doc.addEventListener('keydown', onKey, options);
  doc.addEventListener('scroll', dismiss, options);
  win.addEventListener('blur', clearHover, options);
  win.addEventListener('resize', dismiss, options);

  return () => {
    listeners.abort();
    clearHover();
    tooltip.remove();
    sheet.remove();
  };
}
