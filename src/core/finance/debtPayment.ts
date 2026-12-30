import type { Expense, StandaloneDebt } from '../../types';
import { DEBT_PAYMENT_CATEGORY } from '../expenseCategories';
import { formatCurrencyDisplay } from '../utils-formatters';
import { fromMilli, sumMoney, toMilli } from './money';
import { deriveDebtStatus } from './invoicePayments';

/**
 * Paying a debt and the expenses.
 *
 * A project owes its expenses plus what is still open of its debts. Paying a debt takes the amount off the second
 * figure, so it must appear in the first at the same moment: otherwise the project looks cheaper by what was paid.
 * Every payment of a project's debt is therefore an expense that carries the debt's id, written in the same transaction.
 */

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

/* ── The expense of a payment ──────────────────────────────────────────── */

/**
 * Where the payment of a debt is recorded:
 * - `project`: an expense of the project the debt belongs to.
 * - `choose`: an outside debt that names no project. Whoever pays says which project it was for, or that it was for none.
 * - `income`: the client owes it to us, so paying it is money coming in and never an expense.
 */
export type DebtPaymentRoute = 'project' | 'choose' | 'income';

export const debtPaymentRoute = (debt: Pick<StandaloneDebt, 'partyType' | 'clientId'>): DebtPaymentRoute =>
  debt.partyType === 'client' ? 'income' : debt.clientId ? 'project' : 'choose';

/** The project the expense is recorded on, '' when the payment is no expense. `chosen` counts only for a debt without a project. */
export const debtExpenseClientId = (debt: Pick<StandaloneDebt, 'partyType' | 'clientId'>, chosen?: string): string => {
  const route = debtPaymentRoute(debt);
  return route === 'income' ? '' : debt.clientId || chosen || '';
};

export const DEBT_EXPENSE_NOT_ALLOWED = 'تسديد دين المشروع يُسجَّل في المصروفات، ولا تملك صلاحية تسجيل المصروفات. اطلبها من مدير النظام.';
export const DEBT_CHANGE_NOT_ALLOWED = 'هذا المصروف تسديد لدين، فتغيير مبلغه أو حذفه يحتاج صلاحية «تسجيل الديون وسدادها».';
export const DEBT_EXPENSE_CLIENT_FIXED = 'هذا المصروف تسديد لدين على المشروع نفسه، فلا يُنقل وحده إلى مشروع آخر.';

/** What was paid of a debt and stands in the expenses this person can see. */
export const spentOnDebt = (debtId: string, expenses: readonly Pick<Expense, 'debtId' | 'amount'>[]): number =>
  sumMoney(expenses.filter((e) => e.debtId === debtId).map((e) => e.amount));

/** Said before a debt is deleted: the money that was paid did leave, so its expenses stay. */
export const debtPaymentsStay = (spent: number): string =>
  `ما سُدّد منه (${formatCurrencyDisplay(spent)}) يبقى في المصروفات، وإن كان خطأ فاحذف مصروفه.`;

/** Said before the expense of a debt payment is deleted. */
export const DEBT_PAYMENT_RETURNS = 'هذا المصروف تسديد لدين، فيرجع مبلغه إلى المتبقي من الدين.';
export const DEBT_PAYMENT_EDIT_NOTE = 'هذا المصروف تسديد لدين. تعديل مبلغه يعدّل المسدد من الدين معه.';

/** The debt cannot be worth less than what was already paid of it and stands in the expenses. */
export const debtBelowExpensesMessage = (spent: number): string =>
  `سُدّد من هذا الدين ${formatCurrencyDisplay(spent)} مسجّلة في المصروفات، فلا تقل قيمته عنها. إن كان تسديد منها خطأ فاحذف مصروفه أولاً.`;

export const debtExpenseDescription = (debt: Pick<StandaloneDebt, 'partyName' | 'description'>): string => {
  const what = debt.description?.trim();
  return `تسديد دين ${debt.partyName?.trim() || 'بدون اسم'}${what ? `: ${what}` : ''}`;
};

/** What the person paying decides; the amount, the project of the debt and its phase come from the debt itself. */
export type DebtExpenseDraft = Pick<Expense, 'id' | 'date' | 'createdAt' | 'createdBy' | 'approvalStatus' | 'reviewedBy' | 'reviewedByName' | 'reviewedAt'> & {
  userId: string;
  clientId?: string;
  phaseId?: string;
};

export function buildDebtExpense(
  debt: Pick<StandaloneDebt, 'partyName' | 'description'>,
  debtId: string,
  applied: number,
  draft: DebtExpenseDraft,
  place: { clientId: string; phaseId?: string },
): Expense {
  const { clientId: _chosen, phaseId: _picked, ...own } = draft;
  return {
    ...own,
    clientId: place.clientId,
    ...(place.phaseId ? { phaseId: place.phaseId } : {}),
    debtId,
    description: debtExpenseDescription(debt),
    amount: applied,
    category: DEBT_PAYMENT_CATEGORY,
    isClosed: false,
    updatedAt: draft.createdAt,
  };
}

/**
 * The debt once a payment recorded as `from` becomes `to` (0: the payment is taken back). It can grow only by what is
 * still open on the debt; more than that is refused with the most it can be.
 */
export function changeDebtPayment(
  debt: Pick<StandaloneDebt, 'amount' | 'paidAmount' | 'dueDate'>,
  from: number,
  to: number,
  today?: Date | string,
): Omit<DebtPaymentResult, 'applied'> {
  const amountMilli = toMilli(debt.amount);
  const othersMilli = Math.max(0, Math.min(amountMilli, Math.max(0, toMilli(debt.paidAmount || 0))) - toMilli(from));
  const roomMilli = amountMilli - othersMilli;
  const toM = toMilli(to);
  if (toM > roomMilli) {
    throw new Error(`المبلغ أكبر من المتبقي على الدين. أقصى مبلغ لهذا التسديد ${formatCurrencyDisplay(fromMilli(roomMilli))}.`);
  }
  const paidAmount = fromMilli(othersMilli + toM);
  return {
    paidAmount,
    remainingAmount: fromMilli(amountMilli - othersMilli - toM),
    status: deriveDebtStatus(debt.amount, paidAmount, debt.dueDate, today),
  };
}
