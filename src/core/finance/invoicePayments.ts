import dayjs from 'dayjs';
import type { Invoice, Payment } from '../../types';
import { subtractMoney, sumMoney, toMilli } from './money';

/** مجموع المدفوعات المسجّلة على فاتورة */
export function sumInvoicePayments(payments: Payment[], invoiceId: string): number {
  if (!invoiceId) return 0;
  return sumMoney(payments.filter((p) => p.invoiceId === invoiceId).map((p) => p.amount));
}

export type InvoicePaymentSummary = {
  paid: number;
  remaining: number;
  progressPct: number;
};

export function getInvoicePaymentSummary(
  invoice: Invoice,
  payments: Payment[]
): InvoicePaymentSummary {
  const paid = sumInvoicePayments(payments, invoice.id);
  const remaining = Math.max(0, subtractMoney(invoice.total, paid));
  const progressPct =
    invoice.total > 0 ? Math.min(100, Math.round((paid / invoice.total) * 100)) : 0;
  return { paid, remaining, progressPct };
}

/** يشتق حالة الفاتورة من المدفوعات (مع احترام الملغاة والمسودة) */
/**
 * `today` is the day the due date is compared with (the real day when omitted); passing it keeps a screen and
 * its tests on the same day.
 */
export function deriveInvoiceStatus(
  invoice: Invoice,
  paidTotal: number,
  today: Date | string = new Date()
): Invoice['status'] {
  if (invoice.status === 'cancelled') return 'cancelled';

  // Compare in thousandths: 100.1 + 12.3 is 112.39999999999999 in floats and would never reach 112.4.
  if (toMilli(paidTotal) >= toMilli(invoice.total) && invoice.total > 0) return 'paid';
  if (paidTotal > 0) return 'partially_paid';

  if (invoice.status === 'draft') return 'draft';

  if (dayjs(invoice.dueDate).isBefore(dayjs(today), 'day')) return 'overdue';

  return 'sent';
}

/**
 * The status of a debt from its amounts and due date (the stored one can be stale: a debt becomes overdue
 * by the calendar alone). A debt with nothing left is paid whatever its date; one with something left is
 * overdue once its due date is before `today`, otherwise partly paid or unpaid.
 */
export function deriveDebtStatus(
  amount: number,
  paidAmount: number,
  dueDate?: string,
  today: Date | string = new Date()
): 'unpaid' | 'partially_paid' | 'paid' | 'overdue' {
  const remaining = Math.max(0, subtractMoney(amount, paidAmount));
  if (remaining <= 0) return 'paid';
  if (dueDate && dayjs(dueDate).isBefore(dayjs(today), 'day')) return 'overdue';
  return toMilli(paidAmount) > 0 ? 'partially_paid' : 'unpaid';
}
