import { describe, expect, it } from 'vitest';
import type { StandaloneDebt } from '../../../types';
import { compareDebts, getDebtState } from './debtState';

const TODAY = new Date(2026, 9, 24, 10, 0, 0); // 24 Oct 2026

const debt = (o: Partial<StandaloneDebt> & { id: string }): StandaloneDebt => ({
  partyType: 'external',
  partyName: 'مورد',
  description: '',
  amount: 1000,
  paidAmount: 0,
  remainingAmount: 1000,
  status: 'unpaid',
  date: '2026-09-01',
  createdAt: '2026-09-01T08:00:00.000Z',
  updatedAt: '2026-09-01T08:00:00.000Z',
  ...o,
});

describe('getDebtState', () => {
  it('derives the status from the amounts and the due date, whatever was stored', () => {
    // Stored «unpaid» a month ago; the due date has passed since.
    const late = getDebtState(debt({ id: 'a', dueDate: '2026-10-14' }), TODAY);
    expect(late).toMatchObject({ status: 'overdue', paid: 0, remaining: 1000, overdueDays: 10 });
    expect(getDebtState(debt({ id: 'b', dueDate: '2026-11-14' }), TODAY).status).toBe('unpaid');
    expect(getDebtState(debt({ id: 'c', paidAmount: 250, dueDate: '2026-11-14' }), TODAY)).toMatchObject({
      status: 'partially_paid',
      remaining: 750,
      pct: 25,
    });
  });

  it('a settled debt is never overdue, and paid cannot exceed the amount', () => {
    const settled = getDebtState(debt({ id: 'd', paidAmount: 1500, dueDate: '2026-01-01' }), TODAY);
    expect(settled).toMatchObject({ status: 'paid', paid: 1000, remaining: 0, overdueDays: 0 });
  });

  it('puts overdue first, then the soonest due, settled last', () => {
    const list = [
      debt({ id: 'paid', paidAmount: 1000, remainingAmount: 0, status: 'paid' }),
      debt({ id: 'later', dueDate: '2026-12-01' }),
      debt({ id: 'soon', dueDate: '2026-11-01' }),
      debt({ id: 'late', dueDate: '2026-10-01' }),
      debt({ id: 'later-late', dueDate: '2026-10-20' }),
    ];
    expect(list.sort((a, b) => compareDebts(a, b, TODAY)).map((d) => d.id)).toEqual(['late', 'later-late', 'soon', 'later', 'paid']);
  });
});
