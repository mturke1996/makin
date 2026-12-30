import { beforeEach, describe, expect, it, vi } from 'vitest';

type Data = Record<string, unknown>;
const h = vi.hoisted(() => ({
  docs: {} as Record<string, Record<string, unknown> | undefined>,
  writes: [] as unknown[][],
  update: vi.fn(),
  reads: [] as string[],
}));

vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, collection: string, id: string) => ({ collection, id }),
  // The transaction hands the callback a snapshot of what the SERVER holds, whatever the screen thought, and keeps
  // Firestore's own rule: once something is written, nothing more is read.
  runTransaction: async (_db: unknown, work: (tx: unknown) => Promise<unknown>) =>
    work({
      get: async (ref: { collection: string; id: string }) => {
        if (h.writes.length) throw new Error('Firestore transactions require all reads to be executed before all writes.');
        const key = `${ref.collection}/${ref.id}`;
        h.reads.push(key);
        return { exists: () => h.docs[key] !== undefined, data: () => h.docs[key] };
      },
      update: (ref: { collection: string; id: string }, data: Data) => {
        h.update(ref, data);
        h.writes.push(['update', `${ref.collection}/${ref.id}`, data]);
      },
      set: (ref: { collection: string; id: string }, data: Data) => h.writes.push(['set', `${ref.collection}/${ref.id}`, data]),
      delete: (ref: { collection: string; id: string }) => h.writes.push(['delete', `${ref.collection}/${ref.id}`]),
    }),
}));

import { changeDebtExpenseAtomic, payDebtAtomic } from './debtTransactions';

const NOW = '2026-10-24T10:00:00.000Z';
const db = {} as never;

beforeEach(() => {
  h.update.mockReset();
  h.reads.length = 0;
  h.writes.length = 0;
  // A client's own debt: its payment is money in, so these are the rules of the debt alone.
  h.docs = { 'standalone_debts/d1': { id: 'd1', partyType: 'client', clientId: 'c1', partyName: 'مورد الحديد', amount: 1000, paidAmount: 300, remainingAmount: 700, status: 'partially_paid' } };
});

describe('payDebtAtomic', () => {
  it('adds the payment to what the server holds now and writes the new figures once', async () => {
    const result = await payDebtAtomic(db, 'd1', 200, undefined, NOW);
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
    const result = await payDebtAtomic(db, 'd1', 5000, undefined, NOW);
    expect(h.update).toHaveBeenCalledWith(expect.anything(), { paidAmount: 1000, remainingAmount: 0, status: 'paid', updatedAt: NOW });
    expect(result.applied).toBe(700);
  });

  it('a colleague already paid it: the stale screen cannot pay a second time', async () => {
    h.docs['standalone_debts/d1'] = { id: 'd1', partyType: 'client', amount: 1000, paidAmount: 1000, remainingAmount: 0, status: 'paid' };
    await expect(payDebtAtomic(db, 'd1', 100, undefined, NOW)).rejects.toThrow('هذا الدين مسدد بالكامل');
    expect(h.update).not.toHaveBeenCalled();
  });

  it('a debt past its due date stays overdue until it is settled', async () => {
    h.docs['standalone_debts/d1'] = { id: 'd1', partyType: 'client', amount: 1000, paidAmount: 0, remainingAmount: 1000, status: 'unpaid', dueDate: '2000-01-01' };
    await payDebtAtomic(db, 'd1', 100, undefined, NOW);
    expect(h.update).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ paidAmount: 100, status: 'overdue' }));
  });

  it('says so when the debt was deleted meanwhile, and writes nothing', async () => {
    h.docs = {};
    await expect(payDebtAtomic(db, 'gone', 100, undefined, NOW)).rejects.toThrow('لم يعد موجوداً');
    expect(h.update).not.toHaveBeenCalled();
  });

  it('refuses an amount that is not a payment before writing', async () => {
    await expect(payDebtAtomic(db, 'd1', 0, undefined, NOW)).rejects.toThrow('أدخل مبلغاً أكبر من صفر');
    await expect(payDebtAtomic(db, 'd1', Number.NaN, undefined, NOW)).rejects.toThrow('أدخل مبلغاً أكبر من صفر');
    expect(h.update).not.toHaveBeenCalled();
  });

  it('refuses an id that is not a document id', async () => {
    await expect(payDebtAtomic(db, '', 100, undefined, NOW)).rejects.toThrow('معرّف الدين غير صالح');
    await expect(payDebtAtomic(db, 'a/b', 100, undefined, NOW)).rejects.toThrow('معرّف الدين غير صالح');
    expect(h.reads).toEqual([]);
  });
});

/* ── The payment of a project's debt is an expense ────────────────────── */

const draft = { id: 'e1', date: '2026-10-24', createdAt: NOW, createdBy: 'سالم', userId: 'u1', approvalStatus: 'approved' as const };
const projectDebt = (extra: Data = {}) => ({
  id: 'd1', partyType: 'external', clientId: 'c1', partyName: 'مورد الحديد', description: 'حديد تسليح', amount: 1000, paidAmount: 300, remainingAmount: 700, status: 'partially_paid', ...extra,
});
const written = (kind: string, key: string) => h.writes.find((w) => w[0] === kind && w[1] === key)?.[2] as Data | undefined;

describe('payDebtAtomic: the debt of a project', () => {
  beforeEach(() => {
    h.docs = {
      'standalone_debts/d1': projectDebt(),
      'project_phases/open': { clientId: 'c1', status: 'in_progress' },
      'project_phases/closed': { clientId: 'c1', status: 'completed' },
      'project_phases/foreign': { clientId: 'c2', status: 'in_progress' },
    };
  });

  it('writes the payment as an expense together with the debt, so what the project owes does not change', async () => {
    const receipt = await payDebtAtomic(db, 'd1', 200, draft, NOW);
    const debt = written('update', 'standalone_debts/d1')!;
    const expense = written('set', 'expenses/e1')!;
    expect(expense).toEqual({
      ...draft, clientId: 'c1', debtId: 'd1', amount: 200, category: 'debt_payment', isClosed: false, updatedAt: NOW,
      description: 'تسديد دين مورد الحديد: حديد تسليح',
    });
    expect((debt.remainingAmount as number) + (expense.amount as number)).toBe(700);
    expect(h.writes).toHaveLength(2);
    expect(receipt.expense).toEqual({ id: 'e1', clientId: 'c1' });
  });

  it('records only what really came off the debt', async () => {
    await payDebtAtomic(db, 'd1', 5000, draft, NOW);
    expect(written('set', 'expenses/e1')).toMatchObject({ amount: 700 });
  });

  it('files the expense under the phase of the debt, whatever phase was sent', async () => {
    h.docs['standalone_debts/d1'] = projectDebt({ phaseId: 'open' });
    const receipt = await payDebtAtomic(db, 'd1', 200, { ...draft, phaseId: 'closed' }, NOW);
    expect(written('set', 'expenses/e1')).toMatchObject({ phaseId: 'open' });
    expect(receipt.expense).toMatchObject({ phaseId: 'open' });
  });

  it('uses the chosen phase when the debt has none, or its phase was deleted', async () => {
    await payDebtAtomic(db, 'd1', 200, { ...draft, phaseId: 'open' }, NOW);
    expect(written('set', 'expenses/e1')).toMatchObject({ phaseId: 'open' });
    h.writes.length = 0;
    h.docs['standalone_debts/d1'] = projectDebt({ phaseId: 'deleted' });
    await payDebtAtomic(db, 'd1', 200, { ...draft, phaseId: 'open' }, NOW);
    expect(written('set', 'expenses/e1')).toMatchObject({ phaseId: 'open' });
  });

  it('a closed phase takes no new record: the expense goes without a phase and the receipt says which one was closed', async () => {
    h.docs['standalone_debts/d1'] = projectDebt({ phaseId: 'closed' });
    const receipt = await payDebtAtomic(db, 'd1', 200, draft, NOW);
    expect(written('set', 'expenses/e1')).not.toHaveProperty('phaseId');
    expect(receipt.expense).toEqual({ id: 'e1', clientId: 'c1', closedPhaseId: 'closed' });
  });

  it('never files under the phase of another project', async () => {
    await payDebtAtomic(db, 'd1', 200, { ...draft, phaseId: 'foreign' }, NOW);
    expect(written('set', 'expenses/e1')).not.toHaveProperty('phaseId');
  });

  it('a repeat of the same operation pays nothing twice', async () => {
    h.docs['standalone_debts/d1'] = projectDebt({ paidAmount: 500, remainingAmount: 500 });
    h.docs['expenses/e1'] = { id: 'e1', clientId: 'c1', amount: 200, debtId: 'd1' };
    const receipt = await payDebtAtomic(db, 'd1', 200, draft, NOW);
    expect(h.writes).toEqual([]);
    expect(receipt).toMatchObject({ applied: 200, paidAmount: 500, remainingAmount: 500, expense: { id: 'e1', clientId: 'c1' } });
  });

  it('refuses whoever may not record expenses, and leaves the debt as it was', async () => {
    await expect(payDebtAtomic(db, 'd1', 200, undefined, NOW)).rejects.toThrow('لا تملك صلاحية تسجيل المصروفات');
    expect(h.writes).toEqual([]);
  });

  it('the project of the debt wins over the one sent', async () => {
    await payDebtAtomic(db, 'd1', 200, { ...draft, clientId: 'c9' }, NOW);
    expect(written('set', 'expenses/e1')).toMatchObject({ clientId: 'c1' });
  });

  it('a debt without a project is recorded on the project chosen, or on none', async () => {
    h.docs['standalone_debts/d1'] = projectDebt({ clientId: undefined });
    await payDebtAtomic(db, 'd1', 200, { ...draft, clientId: 'c7' }, NOW);
    expect(written('set', 'expenses/e1')).toMatchObject({ clientId: 'c7', amount: 200 });
    h.writes.length = 0;
    const receipt = await payDebtAtomic(db, 'd1', 200, draft, NOW);
    expect(h.writes.map((w) => w[1])).toEqual(['standalone_debts/d1']);
    expect(receipt.expense).toBeUndefined();
  });

  it('what a client owes us is money in, never an expense', async () => {
    h.docs['standalone_debts/d1'] = projectDebt({ partyType: 'client' });
    const receipt = await payDebtAtomic(db, 'd1', 200, draft, NOW);
    expect(h.writes.map((w) => w[1])).toEqual(['standalone_debts/d1']);
    expect(receipt.expense).toBeUndefined();
  });
});

describe('changeDebtExpenseAtomic', () => {
  beforeEach(() => {
    h.docs = {
      'standalone_debts/d1': projectDebt({ paidAmount: 500, remainingAmount: 500 }),
      'expenses/e1': { id: 'e1', clientId: 'c1', amount: 200, debtId: 'd1', isClosed: false },
    };
  });

  it('a deleted payment is owed again', async () => {
    const receipt = await changeDebtExpenseAtomic(db, 'e1', null, NOW);
    expect(h.writes).toEqual([
      ['update', 'standalone_debts/d1', { paidAmount: 300, remainingAmount: 700, status: 'partially_paid', updatedAt: NOW }],
      ['delete', 'expenses/e1'],
    ]);
    expect(receipt).toMatchObject({ paidAmount: 300, remainingAmount: 700, partyName: 'مورد الحديد', debtId: 'd1' });
  });

  it('a corrected amount corrects the debt by the difference', async () => {
    await changeDebtExpenseAtomic(db, 'e1', { amount: 700, notes: undefined }, NOW);
    expect(h.writes).toEqual([
      ['update', 'standalone_debts/d1', { paidAmount: 1000, remainingAmount: 0, status: 'paid', updatedAt: NOW }],
      ['update', 'expenses/e1', { amount: 700 }],
    ]);
  });

  it('refuses more than the debt can take, with the most it can be, and writes nothing', async () => {
    await expect(changeDebtExpenseAtomic(db, 'e1', { amount: 701 }, NOW)).rejects.toThrow('أقصى مبلغ لهذا التسديد');
    expect(h.writes).toEqual([]);
  });

  it('does not move alone to another project', async () => {
    await expect(changeDebtExpenseAtomic(db, 'e1', { clientId: 'c2' }, NOW)).rejects.toThrow('فلا يُنقل وحده');
    expect(h.writes).toEqual([]);
  });

  it('may move when the debt names no project, and the debt is not touched', async () => {
    h.docs['standalone_debts/d1'] = projectDebt({ clientId: undefined, paidAmount: 500, remainingAmount: 500 });
    await changeDebtExpenseAtomic(db, 'e1', { clientId: 'c2' }, NOW);
    expect(h.writes).toEqual([['update', 'expenses/e1', { clientId: 'c2' }]]);
  });

  it('once the debt is deleted it is an expense like any other', async () => {
    delete h.docs['standalone_debts/d1'];
    expect(await changeDebtExpenseAtomic(db, 'e1', null, NOW)).toBeNull();
    expect(h.writes).toEqual([['delete', 'expenses/e1']]);
  });

  it('an expense closed inside an expense invoice stays', async () => {
    h.docs['expenses/e1'] = { ...h.docs['expenses/e1'], isClosed: true };
    await expect(changeDebtExpenseAtomic(db, 'e1', null, NOW)).rejects.toThrow('مُغلق ضمن فاتورة');
    expect(h.writes).toEqual([]);
  });

  it('deleting what a colleague already deleted is not an error, editing it is', async () => {
    delete h.docs['expenses/e1'];
    expect(await changeDebtExpenseAtomic(db, 'e1', null, NOW)).toBeNull();
    await expect(changeDebtExpenseAtomic(db, 'e1', { amount: 5 }, NOW)).rejects.toThrow('لم يعد موجوداً');
    expect(h.writes).toEqual([]);
  });
});
