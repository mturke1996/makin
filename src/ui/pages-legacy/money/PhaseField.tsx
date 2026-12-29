import { useEffect, useRef } from 'react';
import { Select } from '../../../design-system/primitives';
import { NO_PHASE_LABEL, PHASE_STATUS_LABELS, resolvePhaseId, type PhaseChoice, type PhaseOption } from '../../../core/finance/projectPhases';

interface PhaseFieldProps {
  choice: PhaseChoice;
  /** null until the person touches the field: it then shows the default. */
  value: string | null;
  onChange: (phaseId: string) => void;
  error?: string;
  disabled?: boolean;
  label?: string;
  /** What «no phase» means here. Work that covers the whole project says so. */
  noneLabel?: string;
  hint?: string;
}

const optionText = (p: PhaseOption, withStatus: boolean) => (withStatus ? `${p.name} (${PHASE_STATUS_LABELS[p.status]})` : p.name);

/**
 * The project phase of a record, the same field in every form.
 *
 * With more than one phase open there is no «without a phase» option and nothing is picked for the person: they
 * choose, and the form does not save until they do. With one open phase it is already picked.
 */
export function PhaseField({ choice, value, onChange, error, disabled, label = 'مرحلة المشروع', noneLabel = NO_PHASE_LABEL, hint }: PhaseFieldProps) {
  const box = useRef<HTMLDivElement>(null);
  const failed = !!error;
  // The form may be scrolled past this field when it is refused: bring the reader to what stopped the save.
  useEffect(() => {
    if (!failed) return;
    box.current?.scrollIntoView?.({ block: 'center' });
    box.current?.querySelector('select')?.focus({ preventScroll: true });
  }, [failed]);
  if (!choice.visible) return null;
  const selected = resolvePhaseId(choice, value);
  const { open, others, closed, required } = choice;
  return (
    <div ref={box}>
      <Select
        label={label}
        required={required}
        value={selected}
        onChange={(e) => onChange(e.target.value)}
        error={error}
        hint={disabled ? undefined : (hint ?? choice.hint) || undefined}
        disabled={disabled}
      >
        {required ? (
          // Shown until a phase is chosen; it cannot be chosen again.
          <option value="" disabled={!!selected}>
            اختر المرحلة
          </option>
        ) : (
          <option value="">{noneLabel}</option>
        )}
        {open.length > 0 && (
          <optgroup label="المراحل المفتوحة">
            {open.map((p) => (
              <option key={p.id} value={p.id}>
                {optionText(p, false)}
              </option>
            ))}
          </optgroup>
        )}
        {others.length > 0 && (
          <optgroup label="لم تبدأ أو متوقفة">
            {others.map((p) => (
              <option key={p.id} value={p.id}>
                {optionText(p, true)}
              </option>
            ))}
          </optgroup>
        )}
        {closed.length > 0 && (
          <optgroup label="المغلقة">
            {closed.map((p) => (
              <option key={p.id} value={p.id}>
                {optionText(p, true)}
              </option>
            ))}
          </optgroup>
        )}
      </Select>
    </div>
  );
}

/** «No phase» on work that may cover the whole project: a worker's agreement, an invoice, an instalment, a site report. */
export const WHOLE_PROJECT_LABEL = 'المشروع كله';
