import '@wterm/dom/src/terminal.css';
import './app/kernel.css';
import { createRoot } from 'react-dom/client';
import { createLayoutApi } from './app/api';
import { KernelRoot } from './app/Kernel';
import { Kernel } from './app/store';

// Modern overlay scrollbars: the thumb is painted only while the pointer is over the scroll area
// (:hover in CSS) or briefly after a scroll event adds .plug-scrolling.
const scrollTimers = new WeakMap<Element, number>();
window.addEventListener(
  'scroll',
  (event) => {
    const target = event.target;
    const element = target instanceof Element ? target : document.documentElement;
    element.classList.add('plug-scrolling');
    const previous = scrollTimers.get(element);
    if (previous !== undefined) window.clearTimeout(previous);
    scrollTimers.set(
      element,
      window.setTimeout(() => {
        element.classList.remove('plug-scrolling');
        scrollTimers.delete(element);
      }, 800),
    );
  },
  true,
);

const container = document.getElementById('root');
if (!container) throw new Error('missing #root container');

const kernel = new Kernel();
kernel.setApi(createLayoutApi(kernel));

// Narrow diagnostics/debug bridge for the isolated UI runner and support.
const debugBridge = {
  kernel,
  getState: () => kernel.getState(),
  terminalStates: () => kernel.manager.debugState(),
  action: (name: string, args?: Record<string, unknown>) => kernel.bridge.action(name, args ?? {}),
  dispatchAction: (action: string, args?: unknown) => kernel.dispatchAction(action, args),
  setSettings: (patch: Record<string, unknown>) => kernel.setSettings(patch),
  refreshMods: () => kernel.refreshMods(),
  reloadPlugin: (id: string) => kernel.reloadPlugin(id),
  focusTerminalAddress: (address: string) => kernel.focusTerminalAddress(address),
  openFolder: (kind: string) =>
    kernel.bridge.openFolder(kind as Parameters<typeof kernel.bridge.openFolder>[0]),
  diagnostics: () => kernel.bridge.diagnostics(),
};
const debugWindow = window as unknown as { __plug?: typeof debugBridge };
if (window.plugTest) debugWindow.__plug = debugBridge;

window.addEventListener('pagehide', () => kernel.dispose(), { once: true });
void kernel.boot();

createRoot(container).render(<KernelRoot kernel={kernel} />);
