import { createContext, useContext } from 'react';
import type { Kernel } from './store';

export const KernelContext = createContext<Kernel | null>(null);

export function useKernel(): Kernel {
  const kernel = useContext(KernelContext);
  if (!kernel) throw new Error('Plug kernel context is unavailable');
  return kernel;
}
