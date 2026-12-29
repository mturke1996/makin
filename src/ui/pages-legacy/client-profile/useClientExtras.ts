import { useMemo } from 'react';
import { useDataStore } from '../../../stores/useDataStore';
import { selectClientInvoices } from './invoices/clientInvoices';
import { selectClientLetters } from './letters/clientLetters';
import { inPhaseScope } from '../../../core/finance/projectPhases';
import type { ProjectPhase } from '../../../types';
import type { ClientProfileCaps } from './types';

/**
 * The client's invoices and letters, read from the stores. Each list is filled only when the
 * permission that governs it is held (`caps.invoices`, `caps.letters`): without it the store holds none
 * of them anyway, and an empty list must never be mistaken for "this client has none".
 * With a phase chosen on the page, the invoices are the ones billed for it; letters are written to the client, not to a
 * phase, so they always stay. Invoices come newest first; the invoices sheet re-sorts them by what needs chasing.
 */
export function useClientExtras(clientId: string | undefined, caps: Pick<ClientProfileCaps, 'invoices' | 'letters'>, scope: { phaseKey: string; phases: readonly ProjectPhase[] }) {
  const { phaseKey, phases } = scope;
  const invoices = useDataStore((s) => s.invoices);
  const letters = useDataStore((s) => s.letters);

  const projectInvoices = useMemo(
    () => (caps.invoices ? selectClientInvoices(invoices, clientId) : []),
    [caps.invoices, invoices, clientId],
  );
  const clientInvoices = useMemo(() => projectInvoices.filter((i) => inPhaseScope(i, phaseKey, phases)), [projectInvoices, phaseKey, phases]);
  const clientLetters = useMemo(
    () => (caps.letters ? selectClientLetters(letters, clientId) : []),
    [caps.letters, letters, clientId],
  );

  return { clientInvoices, projectInvoices, clientLetters };
}
