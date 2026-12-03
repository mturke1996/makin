import type { StandaloneDebt } from '../../types';
import { fromMilli, toMilli } from './money';
import { deriveDebtStatus } from './invoicePayments';

export interface DebtPaymentResult {
  /** What the debt has had paid in total once this payment is in. */
  paidAmount: number;
  /** What is still owed once this payment is in. */
  remainingAmount: number;
  status: StandaloneDebt['status'];
  /** What this payment really took off the debt (never more than was left). */
  applied: number;
}

/**
 * One payment against a debt: the new paid and remaining amounts and the status, all in whole thousandths.
 * A payment larger than what is left only pays what is left. Nothing to pay, or an amount that is not a
 * positive number, is refused with a message the person can act on.
 */
export function applyDebtPayment(
  debt: Pick<StandaloneDebt, 'amount' | 'paidAmount' | 'dueDate'>,
  payAmount: number,
  today?: Date | string
): DebtPaymentResult {
  const payMilli = toMilli(payAmount);
  if (!Number.isFinite(payAmount) || payMilli <= 0) throw new Error('أدخل مبلغاً أكبر من صفر');

  const amountMilli = toMilli(debt.amount);
  const paidMilli = Math.min(amountMilli, Math.max(0, toMilli(debt.paidAmount || 0)));
  const leftMilli = amountMilli - paidMilli;
  if (leftMilli <= 0) throw new Error('هذا الدين مسدد بالكامل');

  const appliedMilli = Math.min(payMilli, leftMilli);
  const newPaid = fromMilli(paidMilli + appliedMilli);
  return {
    paidAmount: newPaid,
    remainingAmount: fromMilli(leftMilli - appliedMilli),
    status: deriveDebtStatus(debt.amount, newPaid, debt.dueDate, today),
    applied: fromMilli(appliedMilli),
  };
}
