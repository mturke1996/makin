import { doc, runTransaction, type Firestore } from 'firebase/firestore';
import type { StandaloneDebt } from '../types';
import { applyDebtPayment, type DebtPaymentResult } from '../core/finance/debtPayment';

/**
 * Records a payment on a debt in one transaction: the debt is read, the payment added to what the server holds
 * NOW and written back. Two people paying the same debt at once, or a stale screen, can never overwrite each
 * other's payment or push the debt past its amount (a conflict simply reruns with the fresh figures).
 */
export async function payDebtAtomic(
  db: Firestore,
  id: string,
  payAmount: number,
  now: string = new Date().toISOString()
): Promise<DebtPaymentResult> {
  if (!id || id.includes('/')) throw new Error('معرّف الدين غير صالح');
  const ref = doc(db, 'standalone_debts', id);
  return runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) throw new Error('الدين لم يعد موجوداً. حدّث الصفحة ثم حاول مجدداً.');
    const result = applyDebtPayment(snapshot.data() as StandaloneDebt, payAmount);
    transaction.update(ref, {
      paidAmount: result.paidAmount,
      remainingAmount: result.remainingAmount,
      status: result.status,
      updatedAt: now,
    });
    return result;
  });
}
