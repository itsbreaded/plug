import { installTooltips } from './tooltip';

export function installWindowInteractions(win: Window): () => void {
  const disposeTooltips = installTooltips(win);
  const timers = new Map<Element, number>();
  function reveal(event: Event) {
    // Elements from another document do not pass the opener's instanceof check.
    const target = event.target as Element | Document;
    const element = target.nodeType === 1 ? target as Element : win.document.documentElement;
    // Output moves every live terminal. Hover already reveals the thumb in
    // CSS, so only the focused terminal needs a timed scroll indicator.
    if (element.matches('.terminal-surface:not(:focus-within)')) return;
    element.classList.add('plug-scrolling');
    win.clearTimeout(timers.get(element));
    timers.set(element, win.setTimeout(() => {
      element.classList.remove('plug-scrolling');
      timers.delete(element);
    }, 800));
  }
  win.addEventListener('scroll', reveal, true);
  return () => {
    win.removeEventListener('scroll', reveal, true);
    for (const [element, timer] of timers) {
      win.clearTimeout(timer);
      element.classList.remove('plug-scrolling');
    }
    timers.clear();
    disposeTooltips();
  };
}
