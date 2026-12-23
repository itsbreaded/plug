import { useContext, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { resolveBackground, SharedBackdrop, TerminalBackdrop } from './TerminalBackdrop';
import { useKernel } from './context';

export interface TerminalPaneProps {
  address: string;
  active?: boolean;
  transient?: boolean;
  autoFocus?: boolean;
  className?: string;
  renderStatus?: (status: { kind: 'error' | 'finished' | 'missing'; message: string; exitCode?: number }) => React.ReactNode;
}

export function TerminalPane({ address, active = false, transient = false, autoFocus = false, className = '', renderStatus }: TerminalPaneProps) {
  const kernel = useKernel();
  const manager = kernel.manager;
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const state = useSyncExternalStore(kernel.subscribe, () => kernel.getState());

  // Mount before the focus frame and capture scroll state before React removes the host.
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let alive = true;
    setError(null);
    manager.mount(address, host, {
      onError: (message) => {
        if (alive) setError(message);
      },
    });
    return () => {
      alive = false;
      manager.unmount(address, host, transient);
    };
  }, [manager, address, transient]);

  useLayoutEffect(() => {
    if (!autoFocus) return;
    const frame = requestAnimationFrame(() => manager.focus(address));
    return () => cancelAnimationFrame(frame);
  }, [manager, address, autoFocus]);

  const terminal = state.world.terminals.find((t) => t.address === address);
  const background = useContext(SharedBackdrop) ? undefined : resolveBackground(state);
  const finished = terminal?.state === 'finished';
  const suspended = manager.isSuspended(address);
  const missing = state.world.connected && !terminal && !suspended;

  return (
    <div
      className={`plug-terminal-wrap ${className}`}
      data-plug-terminal-address={address}
      data-plug-transient={transient || undefined}
      data-active={active ? 'true' : 'false'}
    >
      {background && <TerminalBackdrop value={background} />}
      <div className="plug-terminal-host" ref={hostRef} inert={suspended} />
      {error && !suspended ? renderStatus?.({ kind: 'error', message: error }) ?? (
        <div className="plug-terminal-overlay plug-terminal-error" role="alert">
          <strong>Terminal error</strong>
          <span>{error}</span>
        </div>
      ) : null}
      {finished ? renderStatus?.({ kind: 'finished', message: terminal.reason || 'Program exited',
        exitCode: terminal.exit_code ?? undefined }) ?? (
        <div className="plug-terminal-overlay plug-terminal-finished" role="status">
          <strong>Terminal ended</strong>
          <span>
            {terminal?.reason ? `Reason: ${terminal.reason}` : 'Program exited'}
            {typeof terminal?.exit_code === 'number' ? ` · exit ${terminal.exit_code}` : ''}
          </span>
        </div>
      ) : null}
      {missing ? renderStatus?.({ kind: 'missing', message: 'Terminal unavailable' }) ?? (
        <div className="plug-terminal-overlay plug-terminal-missing" role="status">
          Terminal {address} is not present in herdr-core.
        </div>
      ) : null}
    </div>
  );
}
