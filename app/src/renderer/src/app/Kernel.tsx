import type React from 'react';
import type { ComponentType, ReactNode } from 'react';
import { Component, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { KernelContext, useKernel } from './context';
import type { Kernel, KernelState } from './store';
import { TerminalPane } from './TerminalPane';
import { themeCssVariables } from './theme';
import { listPanes, listSpaces, listTabs, paneAddress, statusTone } from './world-utils';

interface ErrorBoundaryProps {
  children?: ReactNode;
  renderFallback: (error: string) => ReactNode;
  onError?: (error: string) => void;
}

class LayoutErrorBoundary extends Component<ErrorBoundaryProps, { error: string | null }> {
  override state: { error: string | null } = { error: null };

  static getDerivedStateFromError(error: unknown): { error: string } {
    return { error: error instanceof Error ? error.message : String(error) };
  }

  override componentDidCatch(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    this.props.onError?.(message);
  }

  override render(): ReactNode {
    if (this.state.error) return this.props.renderFallback(this.state.error);
    return this.props.children;
  }
}

function useKernelState(): KernelState {
  const kernel = useKernel();
  return useSyncExternalStore(kernel.subscribe, () => kernel.getState());
}

function RecoveryShell({ kernel, error }: { kernel: Kernel; error: string }): React.ReactElement {
  const state = useSyncExternalStore(kernel.subscribe, () => kernel.getState());
  const [selectedAddress, setSelectedAddress] = useState<string | null>(null);
  const diagnostics = kernel.getDiagnosticsSummary();
  const layoutProblems = diagnostics.filter(
    (d) => /layout/i.test(d.message) || d.path === state.settings.layout,
  );
  const terminalCandidates = useMemo(() => {
    const out: Array<{ address: string; label: string; machine: string | null }> = [];
    for (const entry of listSpaces(state.world)) {
      for (const tab of listTabs(entry)) {
        for (const pane of listPanes(tab.tab.root)) {
          const address = paneAddress(entry.machine, pane);
          if (!address) continue;
          const terminal = state.world.terminals.find((t) => t.address === address);
          const label = `${entry.machine ? `${entry.machine} / ` : ''}${terminal?.title || terminal?.name || address}`;
          out.push({ address, label, machine: entry.machine });
        }
      }
    }
    return out;
  }, [state.world]);

  useEffect(() => {
    if (!selectedAddress && terminalCandidates[0]) setSelectedAddress(terminalCandidates[0].address);
  }, [terminalCandidates, selectedAddress]);

  useEffect(() => {
    if (!selectedAddress) return;
    const frame = window.requestAnimationFrame(() => kernel.manager.focus(selectedAddress));
    return () => window.cancelAnimationFrame(frame);
  }, [kernel, selectedAddress]);

  const switchToDefault = async () => {
    const disabled = state.settings.disabledMods.filter((x) => x !== 'layout:default' && x !== 'default');
    await kernel.setSettings({ layout: 'default', disabledMods: disabled });
  };
  const disableCurrent = async () => {
    await kernel.toggleMod('layout', state.settings.layout);
  };
  const copyDiagnostics = async () => {
    const payload = JSON.stringify(
      {
        appHome: state.info?.appHome,
        core: state.world.coreId,
        errors: diagnostics,
        logs: state.logs.slice(-40),
      },
      null,
      2,
    );
    await kernel.bridge.writeClipboardText(payload);
    kernel.addToast({ title: 'Diagnostics copied', tone: 'success' });
  };

  return (
    <div className="plug-recovery">
      <div className="plug-recovery-panel">
        <div className="plug-recovery-head">
          <div className="plug-recovery-brand">
            <img className="plug-brand-logo" src="./icon.png" alt="" />
            Plug recovery
          </div>
          <span className="plug-recovery-sub">
            {state.world.connected
              ? `herdr-core ${state.world.coreVersion ?? ''} · ${state.world.coreId?.slice(0, 8) ?? ''}`
              : `herdr-core disconnected${state.world.error ? ` · ${state.world.error}` : ''}`}
          </span>
        </div>
        <div className="plug-recovery-error" role="alert">
          {error}
        </div>
        {layoutProblems.length > 0 ? (
          <ul className="plug-recovery-list">
            {layoutProblems.slice(0, 5).map((p) => (
              <li key={`${p.path}:${p.message}`}>
                <code>{p.path}</code> {p.message}
              </li>
            ))}
          </ul>
        ) : null}
        <div className="plug-recovery-actions">
          <button type="button" onClick={() => void kernel.setSettings({ layout: 'default' })}>
            Use default layout
          </button>
          <button type="button" onClick={() => void kernel.refreshMods()}>
            Reload mods
          </button>
          <button type="button" onClick={() => void disableCurrent()}>
            Disable “{state.settings.layout}”
          </button>
          <button type="button" onClick={() => void switchToDefault()}>
            Reset layout selection
          </button>
          <button type="button" onClick={() => void kernel.bridge.openFolder('userLayouts')}>
            Open user layouts
          </button>
          <button type="button" onClick={() => void copyDiagnostics()}>
            Copy diagnostics
          </button>
        </div>
        <div className="plug-recovery-main">
          <div className="plug-recovery-terminal-list">
            <div className="plug-recovery-section">Terminals (kernel recovery surface)</div>
            {terminalCandidates.length === 0 ? (
              <div className="plug-recovery-empty">No terminals in the shared herdr-app document.</div>
            ) : (
              terminalCandidates.map((candidate) => {
                const terminal = state.world.terminals.find((t) => t.address === candidate.address);
                const tone = statusTone(terminal?.status);
                return (
                  <button
                    type="button"
                    key={candidate.address}
                    className={`plug-recovery-term ${selectedAddress === candidate.address ? 'active' : ''}`}
                    onClick={() => setSelectedAddress(candidate.address)}
                  >
                    <span className={`plug-status-dot ${tone}`} />
                    <span className="plug-recovery-term-label">{candidate.label}</span>
                    <code>{candidate.address}</code>
                  </button>
                );
              })
            )}
            <div className="plug-recovery-path">
              <div>
                <strong>App home</strong> <code>{state.info?.appHome}</code>
              </div>
              <div>
                <strong>User layouts</strong> <code>{`${state.info?.appHome}/layouts`}</code>
              </div>
              <div>
                <strong>Core</strong> <code>{state.info?.coreEndpoint}</code>
              </div>
            </div>
            {state.toasts.length > 0 ? <div className="plug-recovery-section">Last errors</div> : null}
            {state.toasts.slice(-4).map((toast) => (
              <div key={toast.id} className={`plug-recovery-toast ${toast.tone || 'info'}`}>
                <strong>{toast.title}</strong> {toast.body}
              </div>
            ))}
          </div>
          <div className="plug-recovery-terminal">
            {selectedAddress ? (
              <TerminalPane address={selectedAddress} active />
            ) : (
              <div className="plug-recovery-empty">Select a terminal to keep working.</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function ToastHost(): React.ReactElement | null {
  const kernel = useKernel();
  const state = useSyncExternalStore(kernel.subscribe, () => kernel.getState());
  if (!state.toasts.length) return null;
  return (
    <div className="plug-toasts" aria-live="polite">
      {state.toasts.map((toast) => {
        const activate = () => {
          if (!toast.terminalAddress) return;
          kernel.focusTerminalAddress(toast.terminalAddress);
          kernel.dismissToast(toast.id);
        };
        return (
          <div key={toast.id} className={`plug-toast ${toast.tone || 'info'}`}>
            {toast.terminalAddress ? (
              <button type="button" className="plug-toast-text plug-toast-action" onClick={activate}>
                <strong>{toast.title}</strong>
                {toast.body ? <span>{toast.body}</span> : null}
              </button>
            ) : (
              <div className="plug-toast-text">
                <strong>{toast.title}</strong>
                {toast.body ? <span>{toast.body}</span> : null}
              </div>
            )}
            <button
              type="button"
              className="plug-toast-close"
              aria-label="Dismiss notification"
              onClick={() => kernel.dismissToast(toast.id)}
            >
              ×
            </button>
          </div>
        );
      })}
    </div>
  );
}

function KeptOldBanner(): React.ReactElement | null {
  const kernel = useKernel();
  const state = useSyncExternalStore(kernel.subscribe, () => kernel.getState());
  const [hiddenFor, setHiddenFor] = useState<string | null>(null);
  const layout = state.layout;
  const bannerKey = `${layout?.url ?? ''}|${layout?.error ?? ''}`;
  if (!layout?.error || !layout.Component || hiddenFor === bannerKey) return null;
  return (
    <div className="plug-layout-banner" role="alert">
      <span>
        <strong>Layout error:</strong> {layout.error} — previous working version kept running.
      </span>
      <span className="plug-layout-banner-actions">
        <button type="button" onClick={() => void kernel.refreshMods()}>
          Reload mods
        </button>
        <button type="button" onClick={() => setHiddenFor(bannerKey)}>
          Hide
        </button>
      </span>
    </div>
  );
}

function LayoutHost(): React.ReactElement {
  const kernel = useKernel();
  const state = useSyncExternalStore(kernel.subscribe, () => kernel.getState());
  const layout = state.layout;
  if (state.fatalError) {
    return <RecoveryShell kernel={kernel} error={state.fatalError} />;
  }
  if (!state.ready) {
    return (
      <div className="plug-loading">
        <img className="plug-brand-logo" src="./icon.png" alt="" />
        Starting Plug…
      </div>
    );
  }
  if (!layout || !layout.Component) {
    return (
      <RecoveryShell
        kernel={kernel}
        error={layout?.error || 'No layout loaded. Install or enable a layout mod.'}
      />
    );
  }
  const Component = layout.Component as ComponentType<{ api: unknown }>;
  const api = kernel.getApi();
  return (
    <LayoutErrorBoundary
      key={`${layout.id}:${layout.nonce}`}
      onError={(message) => kernel.reportLayoutError(message)}
      renderFallback={(message) => <RecoveryShell kernel={kernel} error={message} />}
    >
      <Component api={api} />
    </LayoutErrorBoundary>
  );
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

function codeToKey(code: string, fallback: string): string {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (/^Numpad[0-9]$/.test(code)) return code.slice(6);
  const map: Record<string, string> = {
    Minus: 'minus',
    Equal: 'equal',
    Comma: 'comma',
    Period: 'period',
    Slash: 'slash',
    Backslash: 'backslash',
    Semicolon: 'semicolon',
    Quote: 'quote',
    BracketLeft: '[',
    BracketRight: ']',
    Backquote: '`',
    Space: 'space',
    Tab: 'tab',
    Enter: 'enter',
    Escape: 'esc',
    Backspace: 'backspace',
    Delete: 'delete',
    Insert: 'insert',
    Home: 'home',
    End: 'end',
    PageUp: 'pageup',
    PageDown: 'pagedown',
    ArrowUp: 'up',
    ArrowDown: 'down',
    ArrowLeft: 'left',
    ArrowRight: 'right',
  };
  if (map[code]) return map[code];
  if (/^F[0-9]{1,2}$/.test(code)) return code.toLowerCase();
  return fallback.length === 1 ? fallback.toLowerCase() : fallback.toLowerCase();
}

function isModifierKey(key: string): boolean {
  return (
    key === 'Shift' ||
    key === 'Control' ||
    key === 'Alt' ||
    key === 'Meta' ||
    key === 'CapsLock'
  );
}

function chordFromEvent(event: KeyboardEvent): string | null {
  const code = event.code || '';
  if (
    [
      'ControlLeft',
      'ControlRight',
      'AltLeft',
      'AltRight',
      'ShiftLeft',
      'ShiftRight',
      'MetaLeft',
      'MetaRight',
    ].includes(code)
  ) {
    return null;
  }
  const parts: string[] = [];
  if (event.ctrlKey) parts.push('ctrl');
  if (event.altKey) parts.push('alt');
  if (event.shiftKey) parts.push('shift');
  if (event.metaKey) parts.push('meta');
  const key = codeToKey(code, event.key);
  if (!key || ['ctrl', 'alt', 'shift', 'meta'].includes(key)) return null;
  parts.push(key);
  return parts.join('-');
}

function useGlobalKeys(kernel: Kernel): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const state = kernel.getState();
      if (!state.ready) return;
      if (state.overlay) {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          kernel.setOverlay(null);
        }
        return;
      }
      if (document.querySelector('.plug-overlay')) return;
      const target = event.target;
      const targetElement = target instanceof Element ? target : null;
      const inTerminal = !!targetElement?.closest('.terminal-surface');
      if (!inTerminal && isEditableTarget(target)) return;
      const selectionOwner = kernel.manager.getSelectionOwner();
      const terminalContext = inTerminal || !!selectionOwner;
      const plainEscape =
        event.key === 'Escape' &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !event.shiftKey;
      if (plainEscape) {
        if (selectionOwner && kernel.manager.hasSelection(selectionOwner)) {
          event.preventDefault();
          event.stopPropagation();
          kernel.manager.clearSelection(selectionOwner);
          if (!inTerminal) kernel.manager.focus(selectionOwner);
        }
        return;
      }
      const chord = chordFromEvent(event);
      const platform = typeof state.info?.platform === 'string' ? state.info.platform : '';
      const macSelectAll =
        terminalContext && platform.startsWith('darwin') && chord === 'meta-a';
      let action = chord
        ? terminalContext
          ? (state.keys.terminal?.[chord] ?? state.keys.global?.[chord])
          : state.keys.global?.[chord]
        : undefined;
      // Refocusing the hidden input first would collapse a native drag selection.
      if (!action && selectionOwner && chord === 'ctrl-c') action = 'terminal.copy';
      if (!action && macSelectAll) action = 'terminal.select_all';
      if (action) {
        event.preventDefault();
        event.stopPropagation();
        void kernel.dispatchAction(action);
        return;
      }
      if (selectionOwner && !inTerminal) {
        if (isModifierKey(event.key)) return;
        if (kernel.manager.restoreInputAndHandleKey(selectionOwner, event)) {
          // Default action inserts printable text into the now-focused input;
          // WTerm handles key sequences and suppresses their browser defaults.
          event.stopPropagation();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [kernel]);
}

function TitleBar(): React.ReactElement {
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    let alive = true;
    void window.plug
      .isWindowMaximized()
      .then((result) => {
        if (alive) setMaximized(result.maximized);
      })
      .catch(() => {});
    const unsubscribe = window.plug.onWindowMaximized((value) => {
      if (alive) setMaximized(value);
    });
    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);
  const toggleMaximize = () => {
    void window.plug
      .windowToggleMaximize()
      .then((result) => setMaximized(result.maximized))
      .catch(() => {});
  };
  return (
    <div className="plug-titlebar">
      <div className="plug-titlebar-controls">
        <button
          type="button"
          className="plug-titlebar-btn"
          aria-label="Minimize"
          title="Minimize"
          onClick={() => void window.plug.windowMinimize()}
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
          onClick={() => void window.plug.windowClose()}
        >
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <path d="M1 1l8 8M9 1L1 9" stroke="currentColor" strokeWidth="1" />
          </svg>
        </button>
      </div>
    </div>
  );
}

export function KernelRoot({ kernel }: { kernel: Kernel }): React.ReactElement {
  const state = useSyncExternalStore(kernel.subscribe, () => kernel.getState());
  const rootThemeStyle = useMemo(() => themeCssVariables(state.theme), [state.theme]);
  useGlobalKeys(kernel);
  useEffect(() => {
    if (!state.overlay) return;
    const active = document.activeElement;
    if (active instanceof HTMLElement) active.blur();
    const frame = window.requestAnimationFrame(() => {
      const target = document.querySelector(
        '.plug-settings-search-input, .plug-palette-input, .plug-overlay .plug-modal',
      );
      if (target instanceof HTMLElement) {
        if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
        target.focus({ preventScroll: true });
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [state.overlay]);
  return (
    <KernelContext.Provider value={kernel}>
      <div className="plug-root" data-theme={state.themeId} style={rootThemeStyle}>
        <TitleBar />
        <LayoutHost />
        <KeptOldBanner />
        <ToastHost />
      </div>
    </KernelContext.Provider>
  );
}
