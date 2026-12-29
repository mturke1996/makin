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
}

const optionText = (p: PhaseOption, withStatus: boolean) => (withStatus ? `${p.name} (${PHASE_STATUS_LABELS[p.status]})` : p.name);

/**
 * The project phase of an expense or a payment, the same field in every form.
 *
 * With more than one phase open there is no «without a phase» option and nothing is picked for the person: they
 * choose, and the form does not save until they do. With one open phase it is already picked.
 */
export function PhaseField({ choice, value, onChange, error, disabled, label = 'مرحلة المشروع' }: PhaseFieldProps) {
  if (!choice.visible) return null;
  const selected = resolvePhaseId(choice, value);
  const { open, others, closedCurrent, required } = choice;
  return (
    <Select
      label={label}
      required={required}
      value={selected}
      onChange={(e) => onChange(e.target.value)}
      error={error}
      hint={disabled ? undefined : choice.hint || undefined}
      disabled={disabled}
    >
      {required ? (
        // Shown until a phase is chosen; it cannot be chosen again.
        <option value="" disabled={!!selected}>
          اختر المرحلة
        </option>
      ) : (
        <option value="">{NO_PHASE_LABEL}</option>
      )}
      {closedCurrent && <option value={closedCurrent.id}>{optionText(closedCurrent, true)}</option>}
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
    </Select>
  );
}
