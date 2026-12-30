import { doc, runTransaction, type Firestore, type Transaction } from 'firebase/firestore';
import type { Expense, ProjectPhase, StandaloneDebt } from '../types';
import {
  DEBT_EXPENSE_CLIENT_FIXED,
  DEBT_EXPENSE_NOT_ALLOWED,
  applyDebtPayment,
  buildDebtExpense,
  changeDebtPayment,
  debtExpenseClientId,
  type DebtExpenseDraft,
  type DebtPaymentResult,
} from '../core/finance/debtPayment';
import { EXPENSE_CLOSED_MESSAGE, isExpenseLocked } from '../core/finance/expenseLock';
import { toMilli } from '../core/finance/money';
import { isPhaseClosed } from '../core/finance/projectPhases';

/** The payment's figures, with who it was for (the audit trail names the debt). */
export interface DebtPaymentReceipt extends DebtPaymentResult {
  partyName: string;
  clientId?: string;
  /** The expense the payment was recorded as. Absent when it is none: a client's own debt, or one that is for no project. */
  expense?: {
    id: string;
    clientId: string;
    phaseId?: string;
    /** The debt's phase is closed and takes no new record, so the expense was recorded without a phase. */
    closedPhaseId?: string;
  };
}

const DEBT_GONE = 'الدين لم يعد موجوداً. حدّث الصفحة ثم حاول مجدداً.';

/** Where the expense of a payment goes: the debt's own phase, else the one the person chose, as long as it takes records. */
async function phaseForExpense(
  db: Firestore,
  transaction: Transaction,
  wanted: (string | undefined)[],
  clientId: string
): Promise<{ phaseId?: string; closedPhaseId?: string }> {
  for (const id of wanted) {
    if (!id) continue;
    // Someone who may not read phases still pays: the debt's phase is sent as it is, and the rules have the last word.
    const snapshot = await transaction.get(doc(db, 'project_phases', id)).catch(() => null);
    if (!snapshot) return { phaseId: id };
    const phase = snapshot.exists() ? (snapshot.data() as ProjectPhase) : null;
    // A phase that was deleted, or belongs to another project, says nothing about where this goes.
    if (phase?.clientId === clientId) return isPhaseClosed(phase) ? { closedPhaseId: id } : { phaseId: id };
  }
  return {};
}

/**
 * Records a payment on a debt in one transaction: the debt is read, the payment added to what the server holds
 * NOW and written back. Two people paying the same debt at once, or a stale screen, can never overwrite each
 * other's payment or push the debt past its amount (a conflict simply reruns with the fresh figures).
 *
 * The payment of a project's debt is written as an expense in the same transaction, so neither ever exists without the
 * other. The expense's id belongs to the operation: a repeat after an answer that never arrived finds it there and pays
 * nothing twice.
 */
export async function payDebtAtomic(
  db: Firestore,
  id: string,
  payAmount: number,
  draft?: DebtExpenseDraft,
  now: string = new Date().toISOString()
): Promise<DebtPaymentReceipt> {
  if (!id || id.includes('/')) throw new Error('معرّف الدين غير صالح');
  const ref = doc(db, 'standalone_debts', id);
  return runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) throw new Error(DEBT_GONE);
    const debt = snapshot.data() as StandaloneDebt;
    const who = { partyName: debt.partyName, clientId: debt.clientId };
    const clientId = debtExpenseClientId(debt, draft?.clientId);
    if (clientId && !draft) throw new Error(DEBT_EXPENSE_NOT_ALLOWED);

    // Every read comes before the first write.
    const expenseRef = clientId && draft ? doc(db, 'expenses', draft.id) : null;
    if (expenseRef && draft) {
      const earlier = await transaction.get(expenseRef);
      if (earlier.exists()) {
        const done = earlier.data() as Expense;
        return {
          ...who,
          applied: done.amount,
          paidAmount: debt.paidAmount,
          remainingAmount: debt.remainingAmount,
          status: debt.status,
          expense: { id: draft.id, clientId: done.clientId, ...(done.phaseId ? { phaseId: done.phaseId } : {}) },
        };
      }
    }
    const result = applyDebtPayment(debt, payAmount);
    const place = expenseRef ? await phaseForExpense(db, transaction, [debt.phaseId, draft?.phaseId], clientId) : {};

    transaction.update(ref, {
      paidAmount: result.paidAmount,
      remainingAmount: result.remainingAmount,
      status: result.status,
      updatedAt: now,
    });
    if (!expenseRef || !draft) return { ...result, ...who };
    transaction.set(expenseRef, buildDebtExpense(debt, id, result.applied, draft, { clientId, phaseId: place.phaseId }));
    return { ...result, ...who, expense: { id: draft.id, clientId, ...place } };
  });
}

/** What changing or deleting the expense of a payment did to its debt. `null`: the debt is gone, only the expense changed. */
export type DebtChangeReceipt = (Omit<DebtPaymentResult, 'applied'> & { partyName: string; debtId: string }) | null;

/**
 * Edits (`patch`) or deletes (`null`) the expense of a debt payment, and moves the debt's paid amount with it in the
 * same transaction: a corrected amount corrects the debt, and a deleted payment is owed again.
 */
export async function changeDebtExpenseAtomic(
  db: Firestore,
  expenseId: string,
  patch: Partial<Expense> | null,
  now: string = new Date().toISOString()
): Promise<DebtChangeReceipt> {
  if (!expenseId || expenseId.includes('/')) throw new Error('معرّف المصروف غير صالح');
  const ref = doc(db, 'expenses', expenseId);
  return runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) {
      if (patch === null) return null;
      throw new Error('المصروف لم يعد موجوداً. حدّث الصفحة ثم حاول مجدداً.');
    }
    const expense = snapshot.data() as Expense;
    if (isExpenseLocked(expense)) throw new Error(EXPENSE_CLOSED_MESSAGE);
    const debtRef = expense.debtId ? doc(db, 'standalone_debts', expense.debtId) : null;
    const debtSnapshot = debtRef ? await transaction.get(debtRef) : null;
    const debt = debtSnapshot?.exists() ? (debtSnapshot.data() as StandaloneDebt) : null;

    let receipt: DebtChangeReceipt = null;
    if (debt && debtRef) {
      if (patch?.clientId && debt.clientId && patch.clientId !== debt.clientId) throw new Error(DEBT_EXPENSE_CLIENT_FIXED);
      const next = patch === null ? 0 : (patch.amount ?? expense.amount);
      const result = changeDebtPayment(debt, expense.amount, next);
      if (toMilli(next) !== toMilli(expense.amount)) transaction.update(debtRef, { ...result, updatedAt: now });
      receipt = { ...result, partyName: debt.partyName, debtId: expense.debtId! };
    }
    if (patch === null) transaction.delete(ref);
    else transaction.update(ref, Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined)));
    return receipt;
  });
}
