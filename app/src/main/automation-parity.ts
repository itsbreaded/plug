import inventory from '../shared/automation-parity.json';
import { AutomationError } from '../shared/automation-error';

export const parity = inventory;

// Keep missing operations out of the callable schema. Accept Herdr's workspace
// spelling and Plug's space spelling when explaining the same gap.
export function capabilityGap(method: string): AutomationError | undefined {
  const operation = method.replace(/^space\./, 'workspace.');
  if (!Object.hasOwn(parity, operation)) return;
  const row = parity[operation as keyof typeof parity];
  if ('unavailable' in row) {
    const { message, reason } = row.unavailable;
    return new AutomationError('unavailable', message, { operation, reason });
  }
}
