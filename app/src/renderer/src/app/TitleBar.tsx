import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { TerminalBackground } from '@plug/sdk';
import { TerminalBackdrop } from './TerminalBackdrop';
import styles from './titlebar.css?inline';

export function TitleBar({ frame, title }: { frame?: string; title?: string }): React.ReactElement {
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    let alive = true;
    void window.plug
      .isWindowMaximized(frame)
      .then((result) => {
        if (alive) setMaximized(result.maximized);
      })
      .catch(() => {});
    const unsubscribe = window.plug.onWindowMaximized((value) => {
      if (alive) setMaximized(value);
    }, frame);
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [frame]);
  const toggleMaximize = () => {
    void window.plug
      .windowToggleMaximize(frame)
      .then((result) => setMaximized(result.maximized))
      .catch(() => {});
  };
  return (
    <div className="plug-titlebar">
      {frame && <div className="plug-window-caption">
        <img src={new URL('./icon.png', document.baseURI).href} alt="" />
        <span>{title}</span>
      </div>}
      <div className="plug-titlebar-controls">
        <button
          type="button"
          className="plug-titlebar-btn"
          aria-label="Minimize"
          title="Minimize"
          onClick={() => void window.plug.windowMinimize(frame)}
        >
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <path d="M1 5h8" stroke="currentColor" strokeWidth="1" />
          </svg>
        </button>
        <button
          type="button"
          className="plug-titlebar-btn"
          aria-label={maximized ? 'Restore' : 'Maximize'}
          title={maximized ? 'Restore' : 'Maximize'}
          onClick={toggleMaximize}
        >
          {maximized ? (
            <svg
              width="10"
              height="10"
              viewBox="0 0 10 10"
              fill="none"
              stroke="currentColor"
              strokeWidth="1"
              aria-hidden="true"
            >
              <rect x="1" y="3" width="6" height="6" />
              <path d="M3 3V1h6v6H7" />
            </svg>
          ) : (
            <svg
              width="10"
              height="10"
              viewBox="0 0 10 10"
              fill="none"
              stroke="currentColor"
              strokeWidth="1"
              aria-hidden="true"
            >
              <rect x="1.5" y="1.5" width="7" height="7" />
            </svg>
          )}
        </button>
        <button
          type="button"
          className="plug-titlebar-btn close"
          aria-label="Close"
          title="Close"
          onClick={() => void window.plug.windowClose(frame)}
        >
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <path d="M1 1l8 8M9 1L1 9" stroke="currentColor" strokeWidth="1" />
          </svg>
        </button>
      </div>
    </div>
  );
}

// Leave the light DOM available for plugin portals and direct body updates.
export function mountWindowChrome(child: Window, frame: string) {
  let background: TerminalBackground | undefined;
  const doc = child.document;
  const root = createRoot(doc.body.attachShadow({ mode: 'open' }));
  const render = () => root.render(<>
    <style>{styles}</style>
    {background && <TerminalBackdrop value={background} />}
    <TitleBar frame={frame} title={doc.title} />
    <slot />
  </>);
  render();
  const observer = new MutationObserver(render);
  observer.observe(doc.head, { subtree: true, childList: true, characterData: true });
  return {
    setBackground(next: TerminalBackground | undefined) {
      if (next === background) return;
      background = next;
      render();
    },
    dispose() {
      observer.disconnect();
      root.unmount();
    },
  };
}
