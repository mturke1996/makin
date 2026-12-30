import { describe, expect, it } from 'vitest';
import { computeClientAccount } from './clientProfitTotals';
import { applyDebtPayment, changeDebtPayment, debtExpenseClientId, debtExpenseDescription, debtPaymentRoute } from './debtPayment';
import { deriveDebtStatus } from './invoicePayments';
import { sumMoney } from './money';

const TODAY = '2026-10-24';

describe('applyDebtPayment', () => {
  it('a part payment leaves the rest owed and the debt partly paid', () => {
    expect(applyDebtPayment({ amount: 1000, paidAmount: 0 }, 400, TODAY)).toEqual({
      paidAmount: 400,
      remainingAmount: 600,
      status: 'partially_paid',
      applied: 400,
    });
  });

  it('the last payment closes the debt', () => {
    expect(applyDebtPayment({ amount: 1000, paidAmount: 400 }, 600, TODAY)).toMatchObject({
      paidAmount: 1000,
      remainingAmount: 0,
      status: 'paid',
      applied: 600,
    });
  });

  it('a payment larger than what is left only pays what is left', () => {
    expect(applyDebtPayment({ amount: 1000, paidAmount: 900 }, 5000, TODAY)).toMatchObject({
      paidAmount: 1000,
      remainingAmount: 0,
      status: 'paid',
      applied: 100,
    });
  });

  it('adds to the thousandth, so 0.1 + 0.2 really settles 0.3', () => {
    const first = applyDebtPayment({ amount: 0.3, paidAmount: 0 }, 0.1, TODAY);
    expect(first).toMatchObject({ paidAmount: 0.1, remainingAmount: 0.2, status: 'partially_paid' });
    expect(applyDebtPayment({ amount: 0.3, paidAmount: first.paidAmount }, 0.2, TODAY)).toMatchObject({
      paidAmount: 0.3,
      remainingAmount: 0,
      status: 'paid',
    });
  });

  it('a debt past its due date stays overdue after a part payment, and is paid once nothing is left', () => {
    const debt = { amount: 1000, paidAmount: 0, dueDate: '2026-10-01' };
    expect(applyDebtPayment(debt, 300, TODAY).status).toBe('overdue');
    expect(applyDebtPayment({ ...debt, paidAmount: 300 }, 700, TODAY).status).toBe('paid');
  });

  it('a debt due today is not overdue yet', () => {
    expect(applyDebtPayment({ amount: 1000, paidAmount: 0, dueDate: TODAY }, 100, TODAY).status).toBe('partially_paid');
  });

  it('reads a record saved without a paid amount as nothing paid yet', () => {
    expect(applyDebtPayment({ amount: 500 } as never, 200, TODAY)).toMatchObject({ paidAmount: 200, remainingAmount: 300 });
  });

  it('refuses a payment that is not a positive amount', () => {
    for (const bad of [0, -5, Number.NaN, Number.POSITIVE_INFINITY, 0.0004]) {
      expect(() => applyDebtPayment({ amount: 1000, paidAmount: 0 }, bad, TODAY), String(bad)).toThrow('أدخل مبلغاً أكبر من صفر');
    }
  });

  it('refuses a payment on a debt that is already settled', () => {
    expect(() => applyDebtPayment({ amount: 1000, paidAmount: 1000 }, 10, TODAY)).toThrow('هذا الدين مسدد بالكامل');
    // More paid than owed (a record edited down) counts as settled too.
    expect(() => applyDebtPayment({ amount: 1000, paidAmount: 1200 }, 10, TODAY)).toThrow('هذا الدين مسدد بالكامل');
  });
});

describe('deriveDebtStatus on a given day', () => {
  it('follows the calendar, not the clock of the machine', () => {
    expect(deriveDebtStatus(1000, 0, '2026-10-23', TODAY)).toBe('overdue');
    expect(deriveDebtStatus(1000, 0, '2026-10-24', TODAY)).toBe('unpaid');
    expect(deriveDebtStatus(1000, 0, '2026-10-25', TODAY)).toBe('unpaid');
    expect(deriveDebtStatus(1000, 250, '2026-10-23', TODAY)).toBe('overdue');
    expect(deriveDebtStatus(1000, 250, '2026-10-25', TODAY)).toBe('partially_paid');
    expect(deriveDebtStatus(1000, 1000, '2026-01-01', TODAY)).toBe('paid');
    expect(deriveDebtStatus(1000, 250, undefined, TODAY)).toBe('partially_paid');
    expect(deriveDebtStatus(1000, 0, undefined, TODAY)).toBe('unpaid');
  });

  it('a Date works as the day too', () => {
    expect(deriveDebtStatus(1000, 0, '2026-10-23', new Date(2026, 9, 24, 15, 30))).toBe('overdue');
  });
});

describe('where the payment of a debt is recorded', () => {
  it('a project debt on its project, a client debt nowhere, any other where the person says', () => {
    expect(debtPaymentRoute({ partyType: 'external', clientId: 'c1' })).toBe('project');
    expect(debtPaymentRoute({ partyType: 'external' })).toBe('choose');
    expect(debtPaymentRoute({ partyType: 'client', clientId: 'c1' })).toBe('income');
    expect(debtExpenseClientId({ partyType: 'external', clientId: 'c1' }, 'c2')).toBe('c1');
    expect(debtExpenseClientId({ partyType: 'external' }, 'c2')).toBe('c2');
    expect(debtExpenseClientId({ partyType: 'external' })).toBe('');
    expect(debtExpenseClientId({ partyType: 'client', clientId: 'c1' }, 'c2')).toBe('');
  });

  it('reads as what it is', () => {
    expect(debtExpenseDescription({ partyName: ' مصنع الطوب ', description: ' بلوك ' })).toBe('تسديد دين مصنع الطوب: بلوك');
    expect(debtExpenseDescription({ partyName: 'مصنع الطوب', description: '' })).toBe('تسديد دين مصنع الطوب');
  });

  it('keeps the account of the project the same through every payment, in fils too', () => {
    const start = { amount: 1000.555, paidAmount: 0 };
    const account = (spent: number, left: number) =>
      computeClientAccount({ totalExpenses: 6000 + spent, totalDebts: left, totalPaid: 10000 }).remaining;
    const before = account(0, start.amount);
    let debt = start;
    let spent = 0;
    for (const pay of [333.333, 0.001, 200.2, 9999]) {
      const r = applyDebtPayment(debt, pay);
      debt = { ...debt, paidAmount: r.paidAmount };
      spent = sumMoney([spent, r.applied]);
      expect(account(spent, r.remainingAmount)).toBeCloseTo(before, 6);
    }
    expect(spent).toBe(1000.555);
  });
});

describe('changing a payment that was recorded', () => {
  const debt = { amount: 1000, paidAmount: 500, dueDate: undefined };
  it('takes it back, raises it or lowers it', () => {
    expect(changeDebtPayment(debt, 200, 0)).toEqual({ paidAmount: 300, remainingAmount: 700, status: 'partially_paid' });
    expect(changeDebtPayment(debt, 500, 0)).toEqual({ paidAmount: 0, remainingAmount: 1000, status: 'unpaid' });
    expect(changeDebtPayment(debt, 200, 700)).toEqual({ paidAmount: 1000, remainingAmount: 0, status: 'paid' });
    expect(changeDebtPayment(debt, 200, 0.125)).toEqual({ paidAmount: 300.125, remainingAmount: 699.875, status: 'partially_paid' });
  });
  it('a paid debt past its date is late again once its payment is taken back', () => {
    expect(changeDebtPayment({ amount: 100, paidAmount: 100, dueDate: '2026-01-01' }, 100, 0, '2026-06-01').status).toBe('overdue');
  });
  it('never pushes the debt past its amount, nor below zero when its figure was lowered since', () => {
    expect(() => changeDebtPayment(debt, 200, 700.001)).toThrow('أقصى مبلغ لهذا التسديد');
    expect(changeDebtPayment({ amount: 100, paidAmount: 100 }, 400, 0)).toEqual({ paidAmount: 0, remainingAmount: 100, status: 'unpaid' });
  });
});
