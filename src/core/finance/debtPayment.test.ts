import { describe, expect, it } from 'vitest';
import { applyDebtPayment } from './debtPayment';
import { deriveDebtStatus } from './invoicePayments';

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
