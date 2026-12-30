import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, type Firestore } from 'firebase/firestore';
import { approvalFieldsForNew } from '../../src/core/finance/expenseApproval';
import { changeDebtExpenseAtomic, payDebtAtomic } from '../../src/services/debtTransactions';
import { PERSONAS, createEnv, dbFor, type PersonaName } from './helpers';

/** The app's own transactions against the real rules: what the screens offer is what the server accepts. */
let env: RulesTestEnvironment;
const NOW = '2026-12-30T10:00:00.000Z';
const as = (who: PersonaName) => dbFor(env, who) as unknown as Firestore;
const canApprove = (who: PersonaName) => who === 'admin' || who === 'accountant';
const draft = (who: PersonaName, id: string, extra: object = {}) => ({
  id, date: '2026-12-30', createdAt: NOW, createdBy: who, userId: PERSONAS[who].uid,
  ...approvalFieldsForNew({ id: PERSONAS[who].uid, name: who, canApprove: canApprove(who) }, NOW), ...extra,
});
const stored = async (collection: string, id: string) => {
  let data: Record<string, unknown> | undefined;
  await env.withSecurityRulesDisabled(async (ctx) => { data = (await getDoc(doc(ctx.firestore(), collection, id))).data(); });
  return data;
};
const seed = (collection: string, id: string, data: object) =>
  env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), collection, id), data));

/** Pays debts and records only their own expenses: the narrowest person who can pay a project's debt. */
const CLERK = ['clients.view', 'expenses.create', 'debts.view', 'debts.manage'];

beforeAll(async () => { env = await createEnv('demo-debt-payment-rules'); });
afterAll(async () => { await env.cleanup(); });
beforeEach(async () => {
  await seed('project_phases', 'open', { clientId: 'c1', status: 'in_progress', name: 'مفتوحة' });
  await seed('project_phases', 'closed', { clientId: 'c1', status: 'completed', name: 'مغلقة' });
  await seed('users', PERSONAS.field2.uid, { role: 'employee', displayName: 'Clerk', permissions: CLERK });
  for (const [id, extra] of Object.entries({ plain: {}, inOpen: { phaseId: 'open' }, inClosed: { phaseId: 'closed' }, loose: { clientId: null } })) {
    await seed('standalone_debts', id, {
      id, partyType: 'external', partyName: 'مورد', description: 'مواد', clientId: 'c1', amount: 1000, paidAmount: 0, remainingAmount: 1000, status: 'unpaid', date: '2026-12-01', ...extra,
    });
  }
});

describe('paying the debt of a project', () => {
  it.each(['admin', 'accountant', 'field2'] as const)('%s: the debt and its expense are written together', async (who) => {
    const id = `pay-${who}`;
    await payDebtAtomic(as(who), 'inOpen', 400, draft(who, id), NOW);
    expect(await stored('standalone_debts', 'inOpen')).toMatchObject({ paidAmount: 400, remainingAmount: 600 });
    expect(await stored('expenses', id)).toMatchObject({
      amount: 400, clientId: 'c1', phaseId: 'open', debtId: 'inOpen', category: 'debt_payment', approvalStatus: canApprove(who) ? 'approved' : 'pending',
    });
    // The same operation once more: found, not repeated.
    await payDebtAtomic(as(who), 'inOpen', 400, draft(who, id), NOW);
    expect(await stored('standalone_debts', 'inOpen')).toMatchObject({ paidAmount: 400 });
  });

  it('nobody approves their own payment by claiming it: both writes are refused', async () => {
    const claimed = draft('field2', 'claimed', { approvalStatus: 'approved', reviewedBy: PERSONAS.field2.uid });
    await expect(payDebtAtomic(as('field2'), 'plain', 100, claimed, NOW)).rejects.toMatchObject({ code: 'permission-denied' });
    expect(await stored('standalone_debts', 'plain')).toMatchObject({ paidAmount: 0 });
    expect(await stored('expenses', 'claimed')).toBeUndefined();
  });

  it('whoever may not manage debts pays nothing, and leaves no expense behind', async () => {
    for (const who of ['field', 'viewer'] as const) {
      await expect(payDebtAtomic(as(who), 'plain', 100, draft(who, `no-${who}`), NOW)).rejects.toMatchObject({ code: 'permission-denied' });
      expect(await stored('expenses', `no-${who}`)).toBeUndefined();
    }
  });

  it('a debt of a closed phase is paid; its expense is then filed there by whoever edits every expense, and nobody else', async () => {
    const receipt = await payDebtAtomic(as('accountant'), 'inClosed', 1000, draft('accountant', 'late'), NOW);
    expect(receipt.expense).toMatchObject({ closedPhaseId: 'closed' });
    expect(await stored('expenses', 'late')).not.toHaveProperty('phaseId');
    await updateDoc(doc(as('accountant'), 'expenses', 'late'), { phaseId: 'closed', updatedAt: NOW });
    expect(await stored('expenses', 'late')).toMatchObject({ phaseId: 'closed' });

    await seed('standalone_debts', 'inClosed', { id: 'inClosed', partyType: 'external', partyName: 'مورد', clientId: 'c1', phaseId: 'closed', amount: 10, paidAmount: 0, remainingAmount: 10 });
    await payDebtAtomic(as('field2'), 'inClosed', 10, draft('field2', 'late2'), NOW);
    await expect(updateDoc(doc(as('field2'), 'expenses', 'late2'), { phaseId: 'closed', updatedAt: NOW })).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('a debt with no project: recorded on the project chosen, or on none', async () => {
    await payDebtAtomic(as('accountant'), 'loose', 300, draft('accountant', 'chosen', { clientId: 'c2' }), NOW);
    expect(await stored('expenses', 'chosen')).toMatchObject({ clientId: 'c2', amount: 300 });
    await payDebtAtomic(as('accountant'), 'loose', 100, draft('accountant', 'none'), NOW);
    expect(await stored('expenses', 'none')).toBeUndefined();
    expect(await stored('standalone_debts', 'loose')).toMatchObject({ paidAmount: 400, remainingAmount: 600 });
  });
});

describe('the expense of a payment afterwards', () => {
  it.each(['accountant', 'field2'] as const)('%s corrects and takes back their own payment, and the debt follows', async (who) => {
    const id = `fix-${who}`;
    await payDebtAtomic(as(who), 'plain', 400, draft(who, id), NOW);
    await changeDebtExpenseAtomic(as(who), id, { amount: 250, updatedAt: NOW }, NOW);
    expect(await stored('standalone_debts', 'plain')).toMatchObject({ paidAmount: 250, remainingAmount: 750 });
    expect(await stored('expenses', id)).toMatchObject({ amount: 250 });
    await changeDebtExpenseAtomic(as(who), id, null, NOW);
    expect(await stored('standalone_debts', 'plain')).toMatchObject({ paidAmount: 0, remainingAmount: 1000, status: 'unpaid' });
    expect(await stored('expenses', id)).toBeUndefined();
  });

  it('a payment made by someone else stays: neither the expense nor the debt changes', async () => {
    await payDebtAtomic(as('admin'), 'plain', 400, draft('admin', 'theirs'), NOW);
    await expect(changeDebtExpenseAtomic(as('field2'), 'theirs', null, NOW)).rejects.toMatchObject({ code: 'permission-denied' });
    expect(await stored('standalone_debts', 'plain')).toMatchObject({ paidAmount: 400 });
    expect(await stored('expenses', 'theirs')).toMatchObject({ amount: 400 });
  });

  it('once the debt is deleted the expense is still deleted normally', async () => {
    await payDebtAtomic(as('admin'), 'plain', 400, draft('admin', 'orphan'), NOW);
    await env.withSecurityRulesDisabled(async (ctx) => { const { deleteDoc } = await import('firebase/firestore'); await deleteDoc(doc(ctx.firestore(), 'standalone_debts', 'plain')); });
    expect(await changeDebtExpenseAtomic(as('admin'), 'orphan', null, NOW)).toBeNull();
    expect(await stored('expenses', 'orphan')).toBeUndefined();
  });
});
