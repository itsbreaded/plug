import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { findPaneByAddress } from './world-utils';
import { resolveBackground, TerminalBackdrop } from './TerminalBackdrop';
import { useKernel } from './context';

export interface TerminalPaneProps {
  address: string;
  active?: boolean;
  className?: string;
  renderStatus?: (status: { kind: 'error' | 'finished' | 'missing'; message: string; exitCode?: number }) => React.ReactNode;
}

export function TerminalPane({ address, active = false, className = '', renderStatus }: TerminalPaneProps) {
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
      manager.unmount(address, host);
    };
  }, [manager, address]);

  const terminal = state.world.terminals.find((t) => t.address === address);
  const backgrounds = state.previewBackgrounds ?? state.settings.terminalBackgrounds;
  const pane = backgrounds && findPaneByAddress(state.world, address);
  const background = resolveBackground(backgrounds, pane?.machine ?? terminal?.machine ?? null, pane?.spaceKey)
    ?? state.layoutBackground ?? state.theme.terminalBackground;
  const finished = terminal?.state === 'finished';
  const missing = state.world.connected && !terminal;

  return (
    <div
      className={`plug-terminal-wrap ${className}`}
      data-plug-terminal-address={address}
      data-active={active ? 'true' : 'false'}
    >
      {background && <TerminalBackdrop value={background} />}
      <div className="plug-terminal-host" ref={hostRef} />
      {error ? renderStatus?.({ kind: 'error', message: error }) ?? (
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
