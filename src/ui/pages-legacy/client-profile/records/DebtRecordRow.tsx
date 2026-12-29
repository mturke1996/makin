import { memo } from 'react';
import { Payment, Visibility } from '../../../../design-system/icons';
import { Amount, Avatar, Badge, Button, ProgressBar } from '../../../../design-system/primitives';
import { debtStateOf, formatDayText, type DebtState } from '../../../../core/finance/clientRecords';
import type { StandaloneDebt } from '../../../../types';
import { PhaseBadge } from '../../money/PhaseBadge';
import { LedgerRow } from '../LedgerParts';

const STATE: Record<DebtState, { label: string; tone: 'success' | 'warning' | 'danger' }> = {
  settled: { label: 'مسدد', tone: 'success' },
  overdue: { label: 'متأخر', tone: 'danger' },
  partial: { label: 'مسدد جزئياً', tone: 'warning' },
  unpaid: { label: 'غير مسدد', tone: 'warning' },
};

interface DebtRecordRowProps {
  debt: StandaloneDebt;
  /** The project phase it is filed under, when it has one. */
  phaseName?: string;
  /** Its phase is closed: it opens to be read and cannot be deleted, but can still be paid off. */
  locked: boolean;
  onEdit?: (debt: StandaloneDebt) => void;
  onPay?: (debt: StandaloneDebt) => void;
  onDelete?: (debt: StandaloneDebt) => void;
}

/** One debt on the project: who it is owed to, what is left of it, how much is settled, and «تسديد». */
export const DebtRecordRow = memo(function DebtRecordRow({ debt: d, phaseName, locked, onEdit, onPay, onDelete }: DebtRecordRowProps) {
  const stateKey = debtStateOf(d);
  const state = STATE[stateKey];
  const pct = d.amount > 0 ? Math.min(100, ((d.paidAmount || 0) / d.amount) * 100) : 0;
  const date = formatDayText(d.date);
  const due = formatDayText(d.dueDate);
  return (
    <LedgerRow
      leading={<Avatar name={d.partyName} tone="warning" />}
      title={d.partyName}
      subtitle={d.description || date}
      meta={
        <>
          <Badge tone={state.tone} dot>
            {state.label}
          </Badge>
          <PhaseBadge name={phaseName} locked={locked} />
          <span className="text-xs text-fg-muted">
            <bdi dir="ltr" className="tabular-nums">
              {date}
            </bdi>
            {due && (
              <>
                {' · الاستحقاق '}
                <bdi dir="ltr" className="tabular-nums">
                  {due}
                </bdi>
              </>
            )}
          </span>
        </>
      }
      trailing={
        <span className="block">
          <span className="block text-2xs text-fg-muted">المتبقي</span>
          <Amount amount={d.remainingAmount} tone={d.remainingAmount > 0 ? 'danger' : 'success'} className="text-md font-bold" />
        </span>
      }
      extra={
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <ProgressBar value={pct} tone={d.remainingAmount > 0 ? 'brand' : 'success'} label={`نسبة سداد دين ${d.partyName}`} />
            <span className="flex-none text-xs tabular-nums text-fg-subtle">
              مسدد <Amount amount={d.paidAmount} bare /> من <Amount amount={d.amount} />
            </span>
          </div>
          {onPay && stateKey !== 'settled' && (
            <Button
              variant={stateKey === 'overdue' ? 'primary' : 'outline'}
              size="sm"
              className="w-full sm:w-auto"
              leftIcon={<Payment sx={{ fontSize: 18 }} aria-hidden />}
              onClick={() => onPay(d)}
              aria-label={`تسديد دين ${d.partyName}`}
            >
              تسديد
            </Button>
          )}
        </div>
      }
      onOpen={onEdit ? () => onEdit(d) : undefined}
      onDelete={onDelete && !locked ? () => onDelete(d) : undefined}
      editLabel={`${locked ? 'عرض' : 'تعديل'} دين ${d.partyName}`}
      deleteLabel={`حذف دين ${d.partyName}`}
      openIcon={locked ? <Visibility sx={{ fontSize: 20 }} /> : undefined}
    />
  );
});
