import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteDoc, deleteField, doc, getDoc, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import { closePhaseAtomic, deletePhaseAtomic, reopenPhaseAtomic } from '../../src/services/phaseTransactions';
import { createEnv, dbFor, type PersonaName } from './helpers';

let env: RulesTestEnvironment;
beforeAll(async () => {
  env = await createEnv('demo-saas-phases');
  await seed('project_phases', 'open', { clientId: 'c1', name: 'الأساسات', status: 'in_progress', order: 1 });
  await seed('project_phases', 'open-2', { clientId: 'c1', name: 'الهيكل', status: 'in_progress', order: 2 });
  await seed('project_phases', 'closed', { clientId: 'c1', name: 'الحفر', status: 'completed', order: 0 });
  await seed('project_phases', 'other-client', { clientId: 'c2', name: 'الأساسات', status: 'in_progress', order: 1 });
});
afterAll(async () => { await env.cleanup(); });

const seed = (path: string, id: string, data: Record<string, unknown>) =>
  env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), path, id), data));
const at = (who: PersonaName, path: string, id: string) => doc(dbFor(env, who), path, id);
const saved = async (path: string, id: string) => (await getDoc(at('admin', path, id))).data();

const uidOf: Partial<Record<PersonaName, string>> = { field: 'u-field', admin: 'u-admin', accountant: 'u-acct' };
const expense = (who: PersonaName, extra: Record<string, unknown> = {}) => ({
  clientId: 'c1', userId: uidOf[who], amount: 10, category: 'materials', description: 'رمل', date: '2026-10-24',
  isClosed: false, approvalStatus: 'pending', ...extra,
});
const payment = (extra: Record<string, unknown> = {}) => ({ clientId: 'c1', amount: 100, paymentDate: '2026-10-24', paymentMethod: 'cash', ...extra });

const debt = (extra: Record<string, unknown> = {}) => ({
  clientId: 'c1', partyType: 'external', partyName: 'محل المواد', description: 'أسمنت', amount: 100, paidAmount: 0, remainingAmount: 100,
  status: 'unpaid', date: '2026-10-24', ...extra,
});

describe('the debts of a phase', () => {
  it('are recorded under an open phase of the client only, or under none', async () => {
    for (const phaseId of ['open', '', null]) await assertSucceeds(setDoc(at('accountant', 'standalone_debts', `new-${phaseId}`), debt({ phaseId })));
    // A debt that belongs to no client names no phase, as every debt recorded before phases.
    await assertSucceeds(setDoc(at('accountant', 'standalone_debts', 'no-client'), debt({ clientId: null })));
    for (const phaseId of ['closed', 'other-client', 'missing', 7]) await assertFails(setDoc(at('admin', 'standalone_debts', `bad-${phaseId}`), debt({ phaseId })));
  });

  it('keep what is owed, to whom and since when once it is closed, and are still paid off', async () => {
    await seed('standalone_debts', 'final', debt({ phaseId: 'closed' }));
    for (const change of [{ amount: 90 }, { date: '2026-10-25' }, { partyName: 'آخر' }, { clientId: 'c2', phaseId: null }]) {
      await assertFails(updateDoc(at('admin', 'standalone_debts', 'final'), change));
    }
    await assertSucceeds(updateDoc(at('accountant', 'standalone_debts', 'final'), { paidAmount: 40, remainingAmount: 60, status: 'partially_paid' }));
    await assertSucceeds(updateDoc(at('accountant', 'standalone_debts', 'final'), { paidAmount: 100, remainingAmount: 0, status: 'paid' }));
  });

  it('are filed under any phase of their client, and back, by whoever manages debts', async () => {
    await seed('standalone_debts', 'old', debt());
    await assertSucceeds(updateDoc(at('accountant', 'standalone_debts', 'old'), { phaseId: 'closed' }));
    await assertFails(updateDoc(at('accountant', 'standalone_debts', 'old'), { phaseId: 'other-client' }));
    await assertSucceeds(updateDoc(at('accountant', 'standalone_debts', 'old'), { phaseId: null }));
    await assertFails(updateDoc(at('viewer', 'standalone_debts', 'old'), { phaseId: 'open' }));
    await assertFails(updateDoc(at('field', 'standalone_debts', 'old'), { phaseId: 'open' }));
  });
});

describe('recording under a phase', () => {
  const refused = { closed: 'closed', 'another client': 'other-client', 'one that does not exist': 'missing', 'a number': 7 };

  it('accepts an open phase of the client, or none at all', async () => {
    for (const phaseId of ['open', '', null]) {
      await assertSucceeds(setDoc(at('field', 'expenses', `new-${phaseId}`), expense('field', { phaseId })));
      await assertSucceeds(setDoc(at('accountant', 'payments', `new-${phaseId}`), payment({ phaseId })));
    }
  });

  for (const [label, phaseId] of Object.entries(refused)) {
    it(`refuses ${label}, from an employee and from an admin`, async () => {
      await assertFails(setDoc(at('field', 'expenses', `bad-${phaseId}`), expense('field', { phaseId })));
      await assertFails(setDoc(at('admin', 'expenses', `bad-${phaseId}`), expense('admin', { phaseId })));
      await assertFails(setDoc(at('admin', 'payments', `bad-${phaseId}`), payment({ phaseId })));
    });
  }
});

describe('the records of a closed phase', () => {
  it('keep their money, their day and their client', async () => {
    await seed('expenses', 'final', expense('field', { phaseId: 'closed' }));
    await seed('payments', 'final', payment({ phaseId: 'closed' }));
    for (const change of [{ amount: 11 }, { date: '2026-10-25' }, { clientId: 'c2' }]) {
      await assertFails(updateDoc(at('field', 'expenses', 'final'), change));
      await assertFails(updateDoc(at('admin', 'expenses', 'final'), change));
    }
    for (const change of [{ amount: 101 }, { paymentDate: '2026-10-25' }, { clientId: 'c2' }]) {
      await assertFails(updateDoc(at('admin', 'payments', 'final'), change));
    }
    expect((await saved('expenses', 'final'))?.amount).toBe(10);
    expect((await saved('payments', 'final'))?.amount).toBe(100);
  });

  it('can still be reviewed, receipted and renamed', async () => {
    await seed('expenses', 'final-review', expense('field', { phaseId: 'closed' }));
    await seed('payments', 'final-receipt', payment({ phaseId: 'closed' }));
    await assertSucceeds(updateDoc(at('accountant', 'expenses', 'final-review'), { approvalStatus: 'approved', reviewedBy: 'u-acct' }));
    await assertSucceeds(updateDoc(at('accountant', 'expenses', 'final-review'), { createdBy: 'الاسم الجديد' }));
    await assertSucceeds(updateDoc(at('accountant', 'payments', 'final-receipt'), { receiptNumber: 'RC-2026-0001' }));
  });

  it('open again with the phase', async () => {
    await seed('project_phases', 'cycle', { clientId: 'c1', name: 'التشطيب', status: 'in_progress', order: 5 });
    await seed('expenses', 'cycle', expense('field', { phaseId: 'cycle' }));
    const db = dbFor(env, 'supervisor');
    await closePhaseAtomic(db, 'cycle', { closedAt: '2026-11-01', closedBy: 'المشرف', note: 'سُلّمت' });
    expect(await saved('project_phases', 'cycle')).toMatchObject({ status: 'completed', closedAt: '2026-11-01', closedBy: 'المشرف', closeNote: 'سُلّمت' });
    await assertFails(updateDoc(at('field', 'expenses', 'cycle'), { amount: 12 }));
    await expect(closePhaseAtomic(db, 'cycle', { closedAt: '2026-11-02', closedBy: 'آخر' })).rejects.toThrow('مغلقة بالفعل');

    await reopenPhaseAtomic(db, 'cycle');
    const phase = await saved('project_phases', 'cycle');
    expect(phase?.status).toBe('in_progress');
    for (const key of ['closedAt', 'closedBy', 'closeNote']) expect(phase).not.toHaveProperty(key);
    await assertSucceeds(updateDoc(at('field', 'expenses', 'cycle'), { amount: 12 }));
    await expect(reopenPhaseAtomic(db, 'cycle')).rejects.toThrow('ليست مغلقة');
  });

  it('are not locked by a phase that was deleted', async () => {
    await seed('expenses', 'dangling', expense('field', { phaseId: 'gone' }));
    await seed('payments', 'dangling', payment({ phaseId: 'gone' }));
    await assertSucceeds(updateDoc(at('field', 'expenses', 'dangling'), { amount: 12 }));
    await assertSucceeds(updateDoc(at('accountant', 'payments', 'dangling'), { amount: 120 }));
  });
});

describe('moving a record to a phase', () => {
  it('lets an owner move their own expense between open phases only', async () => {
    await seed('expenses', 'mine', expense('field', { phaseId: 'open' }));
    await assertSucceeds(updateDoc(at('field', 'expenses', 'mine'), { phaseId: 'open-2' }));
    await assertFails(updateDoc(at('field', 'expenses', 'mine'), { phaseId: 'closed' }));
    await assertFails(updateDoc(at('field', 'expenses', 'mine'), { phaseId: 'other-client' }));
    await seed('expenses', 'mine-final', expense('field', { phaseId: 'closed' }));
    await assertFails(updateDoc(at('field', 'expenses', 'mine-final'), { phaseId: 'open' }));
    await assertFails(updateDoc(at('field', 'expenses', 'mine-final'), { phaseId: null }));
  });

  it('refuses keeping the phase of the old client when the client changes', async () => {
    await seed('expenses', 'moved', expense('admin', { phaseId: 'open' }));
    await assertFails(updateDoc(at('admin', 'expenses', 'moved'), { clientId: 'c2' }));
    await assertSucceeds(updateDoc(at('admin', 'expenses', 'moved'), { clientId: 'c2', phaseId: null }));
    await seed('payments', 'moved', payment({ phaseId: 'open' }));
    await assertFails(updateDoc(at('admin', 'payments', 'moved'), { clientId: 'c2' }));
    await assertSucceeds(updateDoc(at('admin', 'payments', 'moved'), { clientId: 'c2', phaseId: 'other-client' }));
  });

  it('files old records under a closed phase, and back, for whoever edits them all', async () => {
    await seed('expenses', 'old', expense('field'));
    await seed('payments', 'old', payment());
    for (const path of ['expenses', 'payments']) {
      await assertSucceeds(updateDoc(at('accountant', path, 'old'), { phaseId: 'closed', updatedAt: 'x' }));
      await assertFails(updateDoc(at('accountant', path, 'old'), { phaseId: 'other-client' }));
      await assertSucceeds(updateDoc(at('accountant', path, 'old'), { phaseId: null, updatedAt: 'y' }));
      await assertFails(updateDoc(at('viewer', path, 'old'), { phaseId: 'open' }));
    }
  });

  it('files an expense already on an expense invoice, changing nothing else on it', async () => {
    await seed('expenses', 'invoiced', expense('field', { isClosed: true, expenseInvoiceId: 'xi1' }));
    await assertFails(updateDoc(at('field', 'expenses', 'invoiced'), { phaseId: 'open' }));
    await assertFails(updateDoc(at('accountant', 'expenses', 'invoiced'), { phaseId: 'open', amount: 11 }));
    await assertFails(updateDoc(at('accountant', 'expenses', 'invoiced'), { phaseId: 'other-client' }));
    await assertSucceeds(updateDoc(at('accountant', 'expenses', 'invoiced'), { phaseId: 'open', updatedAt: 'x' }));
    expect(await saved('expenses', 'invoiced')).toMatchObject({ phaseId: 'open', amount: 10, isClosed: true });
  });

  it('takes a full batch of 400 without running out of document lookups', async () => {
    const ids = Array.from({ length: 400 }, (_, i) => `bulk-${i}`);
    await env.withSecurityRulesDisabled(async (ctx) => {
      const batch = writeBatch(ctx.firestore());
      // Closed-invoice records too: they take the longest road through the rule.
      ids.forEach((id, i) => batch.set(doc(ctx.firestore(), 'expenses', id), expense('field', i % 2 ? { isClosed: true, expenseInvoiceId: 'xi1' } : {})));
      await batch.commit();
    });
    for (const phaseId of ['closed', 'open', null]) {
      const db = dbFor(env, 'accountant');
      const batch = writeBatch(db);
      ids.forEach((id) => batch.update(doc(db, 'expenses', id), { phaseId, updatedAt: `to-${phaseId}` }));
      await assertSucceeds(batch.commit());
    }
    expect((await saved('expenses', 'bulk-399'))?.updatedAt).toBe('to-null');
  });
});

describe('who runs the phases', () => {
  it('only a project manager closes, opens or deletes one', async () => {
    for (const who of ['field', 'accountant', 'viewer'] as const) {
      await expect(closePhaseAtomic(dbFor(env, who), 'open', { closedAt: '2026-11-01', closedBy: who })).rejects.toMatchObject({ code: 'permission-denied' });
      await expect(reopenPhaseAtomic(dbFor(env, who), 'closed')).rejects.toMatchObject({ code: 'permission-denied' });
      await assertFails(deleteDoc(at(who, 'project_phases', 'open')));
    }
    expect((await saved('project_phases', 'open'))?.status).toBe('in_progress');
    expect((await saved('project_phases', 'closed'))?.status).toBe('completed');
  });

  it('deletes a phase and unlinks its quantities together', async () => {
    await seed('project_phases', 'to-delete', { clientId: 'c1', name: 'تجربة', status: 'planned' });
    await seed('boq_items', 'linked', { title: 'بلاط', phaseId: 'to-delete' });
    await seed('site_reports', 'linked-report', { title: 'زيارة', phaseId: 'to-delete' });
    await deletePhaseAtomic(dbFor(env, 'supervisor'), 'to-delete', { boq_items: ['linked'], site_reports: ['linked-report'] });
    expect(await saved('project_phases', 'to-delete')).toBeUndefined();
    expect(await saved('boq_items', 'linked')).not.toHaveProperty('phaseId');
    expect(await saved('site_reports', 'linked-report')).not.toHaveProperty('phaseId');
  });

  it('refuses a closing day that is not a day, and a phase that is gone', async () => {
    const db = dbFor(env, 'admin');
    await expect(closePhaseAtomic(db, 'open', { closedAt: '', closedBy: 'x' })).rejects.toThrow('تاريخ إغلاق');
    await expect(closePhaseAtomic(db, 'nowhere', { closedAt: '2026-11-01', closedBy: 'x' })).rejects.toThrow('لم تعد موجودة');
    await expect(reopenPhaseAtomic(db, 'nowhere')).rejects.toThrow('لم تعد موجودة');
    await updateDoc(at('admin', 'project_phases', 'open'), { closeNote: deleteField() });
  });
});
