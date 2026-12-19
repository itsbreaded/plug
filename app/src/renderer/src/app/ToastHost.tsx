import type React from 'react';
import { useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useKernel } from './context';
import type { UiToast } from './store';
import { applyWindowTheme } from './theme';
import toastCss from './toasts.css?inline';

const toastIcons = {
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5m0-9v.2" /></>,
  success: <path d="m5 12 4.5 4.5L19 7" />,
  warning: <path d="M10.3 4a2 2 0 0 1 3.4 0l8 14a2 2 0 0 1-1.7 3H4a2 2 0 0 1-1.7-3zM12 10v4m0 3v.2" />,
  error: <><circle cx="12" cy="12" r="9" /><path d="m9 9 6 6m0-6-6 6" /></>,
};

function sizePopup(child: Window) {
  if (child.closed) return;
  const stack = child.document.body.firstElementChild;
  if (stack) void window.plug.sizeNoteWindow(stack.getBoundingClientRect().height, !!stack.querySelector('[data-preview]'));
}

export function ToastHost(): React.ReactElement | null {
  const kernel = useKernel();
  const { toasts, theme, settings } = useSyncExternalStore(kernel.subscribe, () => kernel.getState());
  const [popup, setPopup] = useState<Window | null>(null);
  const background = toasts.some(t => t.desktop);
  useLayoutEffect(() => {
    if (!background) return;
    const child = window.open('about:blank', 'plug-notes-' + crypto.randomUUID(), 'popup,width=380,height=80');
    if (!child) return;
    const doc = child.document;
    doc.title = 'Plug notifications';
    doc.body.style.cssText = 'margin:0;overflow-x:hidden;scrollbar-width:none';
    const style = doc.createElement('style');
    style.textContent = toastCss;
    doc.head.append(style);
    const resize = () => sizePopup(child);
    child.addEventListener('resize', resize);
    const closed = () => setPopup(null);
    child.addEventListener('pagehide', closed);
    setPopup(child);
    return () => {
      child.removeEventListener('resize', resize);
      child.removeEventListener('pagehide', closed);
      child.close();
      setPopup(null);
    };
  }, [background]);
  useLayoutEffect(() => {
    if (!popup || popup.closed || !background) return;
    applyWindowTheme(popup.document, theme);
    // The opener may be minimized, so do not wait for its next animation frame.
    sizePopup(popup);
  }, [popup, theme, toasts, background, settings.notifications]);

  if (!toasts.length) return null;
  const target = background && popup && !popup.closed ? popup.document.body : null;
  return <>
    <ToastStack toasts={target ? toasts.filter(t => !t.desktop) : toasts} />
    {target && createPortal(<ToastStack desktop toasts={toasts.filter(t => t.desktop)} />, target)}
  </>;
}

function ToastStack({ toasts, desktop = false }: { toasts: UiToast[]; desktop?: boolean }) {
  const kernel = useKernel();
  const prefs = kernel.getState().settings.notifications;
  const visible = toasts.slice(-prefs.limit);

  if (!toasts.length) return null;
  async function activate(toast: UiToast) {
    if (desktop && !await window.plug.activateDesktopNote(toast)) {
      kernel.dismissToast(toast.id);
      return;
    }
    kernel.activateNote(toast);
  }
  return (
    <div className={desktop ? 'plug-toasts desktop' : 'plug-toasts'} aria-live="polite"
      data-size={prefs.size} data-animation={prefs.animation} data-position={visible[0]?.position || prefs.position}>
      {visible.map((toast) => {
        const actionable = desktop || Boolean(toast.terminalAddress);
        const tone = toast.tone || 'info';
        const hidden = (toast.delivered || toast.preview) && prefs.private;
        const content = <>
          <strong>{hidden ? 'Plug notification' : toast.title}
            {toast.count && <small className="plug-toast-count">×{toast.count}</small>}
          </strong>
          {!hidden && toast.body ? <span>{toast.body}</span> : null}
        </>;
        return (
          <div key={toast.id} data-terminal-event={toast.terminalEvent}
            data-preview={toast.preview || undefined}
            onMouseEnter={() => prefs.pauseHover && kernel.pauseToast(toast.id, true)}
            onMouseLeave={() => kernel.pauseToast(toast.id, false)} className={`plug-toast ${tone}`}
            onClick={actionable ? () => void activate(toast) : undefined}>
            <svg className="plug-toast-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              {toastIcons[tone]}
            </svg>
            {actionable ? (
              <button type="button" className="plug-toast-text plug-toast-action">{content}</button>
            ) : (
              <div className="plug-toast-text">{content}</div>
            )}
            <button
              type="button"
              className="plug-toast-close"
              aria-label="Dismiss notification"
              onClick={(event) => { event.stopPropagation(); kernel.dismissToast(toast.id); }}
            >
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none">
                <path d="m4 4 8 8m0-8-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            </button>
          </div>
        );
      })}
    </div>
  );
}
