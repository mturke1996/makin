import { memo, type ElementType } from 'react';
import { AccountBalance, CreditCard, Payments, PhoneAndroid, RequestQuote, Visibility } from '../../../../design-system/icons';
import { Amount, Badge } from '../../../../design-system/primitives';
import { formatDayText } from '../../../../core/finance/clientRecords';
import type { Payment } from '../../../../types';
import { PhaseBadge } from '../../money/PhaseBadge';
import { LedgerRow } from '../LedgerParts';

export const PAYMENT_METHOD_LABEL: Record<Payment['paymentMethod'], string> = {
  cash: 'نقدي',
  bank_transfer: 'تحويل بنكي',
  check: 'شيك',
  credit_card: 'بطاقة',
  mobile_payment: 'دفع إلكتروني',
};

export const paymentMethodLabel = (method: string): string => PAYMENT_METHOD_LABEL[method as Payment['paymentMethod']] ?? method;

const METHOD_ICON: Record<Payment['paymentMethod'], ElementType> = {
  cash: Payments,
  bank_transfer: AccountBalance,
  check: RequestQuote,
  credit_card: CreditCard,
  mobile_payment: PhoneAndroid,
};

interface PaymentRowProps {
  payment: Payment;
  /** The project phase it is filed under, when it has one. */
  phaseName?: string;
  /** Its phase is closed: it opens to be read, and cannot be deleted. */
  locked: boolean;
  onEdit?: (payment: Payment) => void;
  onDelete?: (payment: Payment) => void;
}

/** One payment received: how it was paid, when, its phase and receipt, and the amount. */
export const PaymentRow = memo(function PaymentRow({ payment: p, phaseName, locked, onEdit, onDelete }: PaymentRowProps) {
  const Icon = METHOD_ICON[p.paymentMethod] ?? Payments;
  const label = paymentMethodLabel(p.paymentMethod);
  const date = formatDayText(p.paymentDate);
  return (
    <LedgerRow
      leading={
        <span className="grid size-11 place-items-center rounded-full bg-success-soft text-success-ink">
          <Icon sx={{ fontSize: 22 }} aria-hidden />
        </span>
      }
      title={label}
      subtitle={
        <bdi dir="ltr" className="tabular-nums">
          {date}
        </bdi>
      }
      note={p.notes}
      meta={
        <>
          <PhaseBadge name={phaseName} />
          {p.receiptNumber && <Badge tone="success">إيصال {p.receiptNumber}</Badge>}
          {p.createdBy && <span className="text-xs text-fg-muted">بواسطة {p.createdBy}</span>}
        </>
      }
      trailing={<Amount amount={p.amount} tone="success" showSign className="text-md font-bold" />}
      onOpen={onEdit ? () => onEdit(p) : undefined}
      onDelete={onDelete && !locked ? () => onDelete(p) : undefined}
      editLabel={`${locked ? 'عرض' : 'تعديل'} دفعة ${label} بتاريخ ${date}`}
      deleteLabel={`حذف دفعة ${label} بتاريخ ${date}`}
      openIcon={locked ? <Visibility sx={{ fontSize: 20 }} /> : undefined}
    />
  );
});
