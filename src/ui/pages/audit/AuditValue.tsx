import type { AuditValue as Value } from '../../../types';
import { auditFieldOf, auditOptionText } from '../../../core/audit/auditFields';
import { formatDecimalNumber } from '../../../core/utils-formatters';
import { formatDayDMY } from '../../../core/finance/clientActivity';
import { Amount } from '../../../design-system/primitives';

/** One recorded value, drawn by what it is: money in the figures font, dates and phones left to right, the rest as text. */
export function AuditValue({ entity, field, value, className }: { entity: string; field: string; value: Value; className?: string }) {
  const def = auditFieldOf(entity, field);
  if (def?.kind === 'money') return <Amount amount={Number(value)} className={className} />;
  if (def?.kind === 'number') return <bdi dir="ltr" className={className}>{formatDecimalNumber(Number(value))}</bdi>;
  if (def?.kind === 'percent') return <bdi dir="ltr" className={className}>{formatDecimalNumber(Number(value))}%</bdi>;
  if (def?.kind === 'date') return <bdi dir="ltr" className={className}>{formatDayDMY(String(value))}</bdi>;
  if (def?.kind === 'phone') return <bdi dir="ltr" className={className}>{String(value)}</bdi>;
  return <bdi className={className}>{auditOptionText(def, value)}</bdi>;
}
