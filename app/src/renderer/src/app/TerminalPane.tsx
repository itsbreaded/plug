import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useKernel } from './context';

export interface TerminalPaneProps {
  address: string;
  active?: boolean;
  className?: string;
}

export function TerminalPane({ address, active = false, className = '' }: TerminalPaneProps) {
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
  const finished = terminal?.state === 'finished';
  const missing = state.world.connected && !terminal;

  return (
    <div
      className={`plug-terminal-wrap ${className}`}
      data-plug-terminal-address={address}
      data-active={active ? 'true' : 'false'}
    >
      <div className="plug-terminal-host" ref={hostRef} />
      {error ? (
        <div className="plug-terminal-overlay plug-terminal-error" role="alert">
          <strong>Terminal error</strong>
          <span>{error}</span>
        </div>
      ) : null}
      {finished ? (
        <div className="plug-terminal-overlay plug-terminal-finished" role="status">
          <strong>Terminal ended</strong>
          <span>
            {terminal?.reason ? `Reason: ${terminal.reason}` : 'Program exited'}
            {typeof terminal?.exit_code === 'number' ? ` · exit ${terminal.exit_code}` : ''}
          </span>
        </div>
      ) : null}
      {missing && state.world.connected ? (
        <div className="plug-terminal-overlay plug-terminal-missing" role="status">
          Terminal {address} is not present in herdr-core.
        </div>
      ) : null}
    </div>
  );
}
