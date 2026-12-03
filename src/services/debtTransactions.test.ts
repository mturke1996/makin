import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  stored: undefined as Record<string, unknown> | undefined,
  update: vi.fn(),
  reads: [] as string[],
}));

vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, collection: string, id: string) => ({ collection, id }),
  // The transaction hands the callback a snapshot of what the SERVER holds, whatever the screen thought.
  runTransaction: async (_db: unknown, work: (tx: unknown) => Promise<unknown>) =>
    work({
      get: async (ref: { collection: string; id: string }) => {
        h.reads.push(`${ref.collection}/${ref.id}`);
        return { exists: () => h.stored !== undefined, data: () => h.stored };
      },
      update: h.update,
    }),
}));

import { payDebtAtomic } from './debtTransactions';

const NOW = '2026-10-24T10:00:00.000Z';
const db = {} as never;

beforeEach(() => {
  h.update.mockReset();
  h.reads.length = 0;
  h.stored = { id: 'd1', clientId: 'c1', partyName: 'مورد الحديد', amount: 1000, paidAmount: 300, remainingAmount: 700, status: 'partially_paid' };
});

describe('payDebtAtomic', () => {
  it('adds the payment to what the server holds now and writes the new figures once', async () => {
    const result = await payDebtAtomic(db, 'd1', 200, NOW);
    expect(h.reads).toEqual(['standalone_debts/d1']);
    expect(h.update).toHaveBeenCalledTimes(1);
    expect(h.update).toHaveBeenCalledWith(
      { collection: 'standalone_debts', id: 'd1' },
      { paidAmount: 500, remainingAmount: 500, status: 'partially_paid', updatedAt: NOW }
    );
    // The receipt also names who it was for, so the audit trail can say it.
    expect(result).toMatchObject({ paidAmount: 500, remainingAmount: 500, applied: 200, partyName: 'مورد الحديد', clientId: 'c1' });
  });

  it('closes the debt with the last payment, and never takes more than what is left', async () => {
    const result = await payDebtAtomic(db, 'd1', 5000, NOW);
    expect(h.update).toHaveBeenCalledWith(expect.anything(), { paidAmount: 1000, remainingAmount: 0, status: 'paid', updatedAt: NOW });
    expect(result.applied).toBe(700);
  });

  it('a colleague already paid it: the stale screen cannot pay a second time', async () => {
    h.stored = { id: 'd1', amount: 1000, paidAmount: 1000, remainingAmount: 0, status: 'paid' };
    await expect(payDebtAtomic(db, 'd1', 100, NOW)).rejects.toThrow('هذا الدين مسدد بالكامل');
    expect(h.update).not.toHaveBeenCalled();
  });

  it('a debt past its due date stays overdue until it is settled', async () => {
    h.stored = { id: 'd1', amount: 1000, paidAmount: 0, remainingAmount: 1000, status: 'unpaid', dueDate: '2000-01-01' };
    await payDebtAtomic(db, 'd1', 100, NOW);
    expect(h.update).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ paidAmount: 100, status: 'overdue' }));
  });

  it('says so when the debt was deleted meanwhile, and writes nothing', async () => {
    h.stored = undefined;
    await expect(payDebtAtomic(db, 'gone', 100, NOW)).rejects.toThrow('لم يعد موجوداً');
    expect(h.update).not.toHaveBeenCalled();
  });

  it('refuses an amount that is not a payment before writing', async () => {
    await expect(payDebtAtomic(db, 'd1', 0, NOW)).rejects.toThrow('أدخل مبلغاً أكبر من صفر');
    await expect(payDebtAtomic(db, 'd1', Number.NaN, NOW)).rejects.toThrow('أدخل مبلغاً أكبر من صفر');
    expect(h.update).not.toHaveBeenCalled();
  });

  it('refuses an id that is not a document id', async () => {
    await expect(payDebtAtomic(db, '', 100, NOW)).rejects.toThrow('معرّف الدين غير صالح');
    await expect(payDebtAtomic(db, 'a/b', 100, NOW)).rejects.toThrow('معرّف الدين غير صالح');
    expect(h.reads).toEqual([]);
  });
});
