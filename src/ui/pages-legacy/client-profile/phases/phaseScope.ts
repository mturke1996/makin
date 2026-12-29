import { createContext, useContext } from 'react';

/** What the client page shows right now: the whole project (`key` empty), one phase, or what has no phase. */
export interface PhaseScope {
  key: string;
  /** The name to say next to the client's on every section, empty for the whole project. */
  label: string;
}

export const WHOLE_PROJECT: PhaseScope = { key: '', label: '' };

export const PhaseScopeContext = createContext<PhaseScope>(WHOLE_PROJECT);

export const usePhaseScope = (): PhaseScope => useContext(PhaseScopeContext);

/** «اسم العميل» للمشروع كله، و«اسم العميل · المرحلة» حين تكون الصفحة لمرحلة: كل قسم يقول لمن أرقامه. */
export function useScopedName(clientName: string | undefined): string {
  const { label } = usePhaseScope();
  return [clientName, label].filter(Boolean).join(' · ');
}
