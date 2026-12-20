import { useLayoutEffect, useRef, useState } from 'react';
import type { PluginContext, ThemeTokens } from '@plug/sdk';
import type { KernelState } from './store';
import { resolveBackground } from './TerminalBackdrop';
import { applyWindowTheme } from './theme';
import { mountWindowChrome } from './TitleBar';
import { zoomShortcut } from './shortcut';
import { installWindowInteractions } from './window-interactions';
import windowCss from './window.css?inline';

export function pluginWindows(
  pluginId: string,
  signal: AbortSignal,
  getState: () => KernelState,
  subscribe: (sync: () => void) => () => void,
  dispatch: (action: string) => void,
): Pick<PluginContext, 'openWindow' | 'useDetachedWindow'> {
  const openWindow: PluginContext['openWindow'] = ({ title = pluginId, width = 800, height = 600, placementKey, onResize } = {}) => {
    signal.throwIfAborted();
    // Keep the per-opening frame unique. Only the placement key survives a restart.
    const placement = placementKey ? ':' + Array.from(
      new TextEncoder().encode(JSON.stringify([pluginId, placementKey])),
      byte => byte.toString(16).padStart(2, '0'),
    ).join('') : '';
    const frame = 'plug-panel-' + crypto.randomUUID() + placement;
    const child = window.open('about:blank', frame, 'popup,width=' + Math.round(width) + ',height=' + Math.round(height));
    if (!child) throw new Error('Could not open plugin window');
    const doc = child.document;
    doc.title = title;
    const style = doc.createElement('style');
    style.textContent = windowCss;
    doc.head.append(style);
    const chrome = mountWindowChrome(child, frame);
    let current: ThemeTokens | undefined;
    function syncTheme() {
      const state = getState();
      const art = state.settings.spanDetachedWindows === true && resolveBackground(state);
      chrome.setBackground(art && art.kind === 'image' && art.fit === 'app' ? art : undefined);
      const next = state.theme;
      if (current === next) return;
      current = next;
      applyWindowTheme(doc, next);
    }
    syncTheme();
    // Only interface zoom crosses the window boundary. A shortcut here must
    // never act on a terminal selected in the main window.
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || signal.aborted) return;
      const action = zoomShortcut(event, getState().keys.global);
      if (!action) return;
      event.preventDefault();
      event.stopPropagation();
      dispatch(action);
    };
    child.addEventListener('keydown', onKey, true);
    const disposeInteractions = installWindowInteractions(child);
    const unsubscribe = subscribe(syncTheme);
    const stopSize = onResize && window.plug.onWindowSize(frame, size => {
      if (!signal.aborted && !child.closed) onResize(size);
    });
    const close = () => child.close();
    signal.addEventListener('abort', close, { once: true });
    child.addEventListener('pagehide', () => {
      signal.removeEventListener('abort', close);
      child.removeEventListener('keydown', onKey, true);
      unsubscribe();
      stopSize?.();
      chrome.dispose();
      disposeInteractions();
    }, { once: true });
    return child;
  };

  return {
    openWindow,
    useDetachedWindow({ onNativeClose, onResize, ...options } = {}) {
      const [child, setChild] = useState<Window | null>(null);
      const [visible, updateVisible] = useState(false);
      const current = useRef<Window | null>(null);
      const notify = useRef({ onNativeClose, onResize });
      useLayoutEffect(() => { notify.current = { onNativeClose, onResize }; });
      function setVisible(value: boolean) {
        const popup = current.current;
        if (!popup || popup.closed || signal.aborted) return;
        void window.plug.setWindowVisible(popup.name, value).then(result => {
          if (current.current === popup && result.ok) updateVisible(!!result.visible);
        });
      }
      function release() {
        const popup = current.current;
        current.current = null;
        popup?.close();
      }
      useLayoutEffect(() => release, []);
      return {
        child, visible: !!child && visible, setVisible,
        open() {
          if (current.current && !current.current.closed) {
            setVisible(true);
            return current.current;
          }
          const popup = openWindow({
            placementKey: 'panel',
            ...options,
            onResize(size) {
              if (current.current === popup) notify.current.onResize?.(size);
            },
          });
          current.current = popup;
          updateVisible(true);
          const off = window.plug.onWindowVisible(popup.name, value => {
            if (current.current === popup) updateVisible(value);
          });
          popup.addEventListener('pagehide', () => {
            off();
            if (current.current !== popup || signal.aborted) return;
            current.current = null;
            setChild(null);
            notify.current.onNativeClose?.();
          }, { once: true });
          setChild(popup);
          return popup;
        },
        close() {
          release();
          setChild(null);
        },
      };
    },
  };
}
