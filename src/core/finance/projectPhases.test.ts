import { describe, expect, it } from 'vitest';
import type { Expense, Payment, ProjectPhase, StandaloneDebt, Worker } from '../../types';
import {
  NO_PHASE_LABEL,
  PHASE_REQUIRED_MESSAGE,
  buildPhaseAccounts,
  accountRecordCount,
  existingRecordPhaseProblem,
  inPhaseScope,
  isPhaseClosed,
  isPhaseOpen,
  newRecordPhaseProblem,
  phaseChoice,
  phaseChoiceError,
  phaseIdPatch,
  phaseCloseWarnings,
  phaseOf,
  phasesOfClient,
  planPhaseAssignment,
  resolvePhaseId,
  resolvePhaseScope,
  suggestPhaseByDate,
  workerInPhaseScope,
} from './projectPhases';

const phase = (id: string, status: ProjectPhase['status'], extra: Partial<ProjectPhase> = {}): ProjectPhase => ({
  id,
  clientId: 'c1',
  name: `مرحلة ${id}`,
  order: 1,
  status,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...extra,
});
const expense = (id: string, amount: number, phaseId?: string | null, extra: Partial<Expense> = {}): Expense =>
  ({ id, clientId: 'c1', amount, phaseId, date: '2026-05-10', category: 'materials', description: id, isClosed: false, ...extra }) as Expense;
const payment = (id: string, amount: number, phaseId?: string | null, extra: Partial<Payment> = {}): Payment =>
  ({ id, clientId: 'c1', amount, phaseId, paymentDate: '2026-05-12', paymentMethod: 'cash', invoiceId: '', ...extra }) as Payment;
const debt = (id: string, amount: number, paid: number, phaseId?: string | null, extra: Partial<StandaloneDebt> = {}): StandaloneDebt =>
  ({ id, clientId: 'c1', partyType: 'external', partyName: 'مورد', description: id, amount, paidAmount: paid, remainingAmount: Math.round((amount - paid) * 1000) / 1000, status: 'unpaid', date: '2026-02-01', phaseId, ...extra }) as StandaloneDebt;

describe('which phases are open and which are closed', () => {
  it('counts only a phase in progress as open and only a completed one as closed', () => {
    expect((['planned', 'in_progress', 'completed', 'on_hold'] as const).map((s) => [isPhaseOpen({ status: s }), isPhaseClosed({ status: s })])).toEqual([
      [false, false],
      [true, false],
      [false, true],
      [false, false],
    ]);
    expect(isPhaseOpen(null)).toBe(false);
    expect(isPhaseClosed(undefined)).toBe(false);
  });

  it('lists a client phases in their order and never another client’s', () => {
    const list = [phase('b', 'in_progress', { order: 2 }), phase('x', 'in_progress', { clientId: 'c2' }), phase('a', 'planned', { order: 1 })];
    expect(phasesOfClient(list, 'c1').map((p) => p.id)).toEqual(['a', 'b']);
    expect(phasesOfClient(list, undefined)).toEqual([]);
  });

  it('treats a link to a deleted phase, or to another client’s phase, as no phase', () => {
    const list = [phase('a', 'in_progress'), phase('x', 'in_progress', { clientId: 'c2' })];
    expect(phaseOf({ phaseId: 'a', clientId: 'c1' }, list)?.id).toBe('a');
    expect(phaseOf({ phaseId: 'gone', clientId: 'c1' }, list)).toBeNull();
    expect(phaseOf({ phaseId: 'x', clientId: 'c1' }, list)).toBeNull();
    expect(phaseOf({ phaseId: null }, list)).toBeNull();
  });
});

describe('choosing the phase of a new record', () => {
  it('hides the field on a project without phases', () => {
    expect(phaseChoice([], 'c1')).toMatchObject({ visible: false, required: false, defaultId: '' });
  });

  it('starts on the only open phase and does not insist on it', () => {
    const c = phaseChoice([phase('a', 'in_progress'), phase('b', 'planned'), phase('z', 'completed')], 'c1');
    expect(c).toMatchObject({ visible: true, required: false, defaultId: 'a' });
    expect(phaseChoiceError(c, '')).toBeUndefined();
  });

  it('insists on a choice, and picks nothing by itself, when more than one phase is open', () => {
    const c = phaseChoice([phase('a', 'in_progress'), phase('b', 'in_progress', { order: 2 })], 'c1');
    expect(c).toMatchObject({ required: true, defaultId: '' });
    expect(phaseChoiceError(c, '')).toBe('اختر المرحلة');
    expect(phaseChoiceError(c, 'gone')).toBe('اختر المرحلة');
    expect(phaseChoiceError(c, 'b')).toBeUndefined();
    expect(c.hint).toContain('إلزامي');
  });

  it('never offers a closed phase for a new record, but still offers planned and paused ones', () => {
    const c = phaseChoice([phase('a', 'completed'), phase('b', 'planned', { order: 2 }), phase('c', 'on_hold', { order: 3 }), phase('d', 'in_progress', { order: 4 })], 'c1');
    expect(c.open.map((p) => p.id)).toEqual(['d']);
    expect(c.others.map((p) => p.id)).toEqual(['b', 'c']);
    expect(c.closed).toEqual([]);
    expect(resolvePhaseId(c, 'a')).toBe('');
  });

  it('explains a project whose phases are all closed instead of showing an empty list', () => {
    const c = phaseChoice([phase('a', 'completed')], 'c1');
    expect(c).toMatchObject({ visible: true, required: false, defaultId: '' });
    expect(c.hint).toContain('مغلقة');
  });
});

describe('choosing the phase while editing', () => {
  const two = [phase('a', 'in_progress'), phase('b', 'in_progress', { order: 2 }), phase('z', 'completed', { order: 3 })];

  it('keeps the record’s own phase and does not allow emptying it while two are open', () => {
    const c = phaseChoice(two, 'c1', { clientId: 'c1', phaseId: 'b' });
    expect(c).toMatchObject({ required: true, defaultId: 'b' });
  });

  it('lets an old record without a phase be corrected without forcing a phase on it', () => {
    const c = phaseChoice(two, 'c1', { clientId: 'c1' });
    expect(c).toMatchObject({ required: false, defaultId: '' });
    expect(c.hint).toContain('بلا مرحلة');
  });

  it('treats a record whose phase was deleted like one without a phase', () => {
    expect(phaseChoice(two, 'c1', { clientId: 'c1', phaseId: 'gone' })).toMatchObject({ required: false, defaultId: '' });
  });

  it('insists again when the record is moved to another client with two open phases', () => {
    expect(phaseChoice(two, 'c1', { clientId: 'c2', phaseId: 'x' })).toMatchObject({ required: true, defaultId: '' });
  });

  it('still names the closed phase of the record being looked at', () => {
    const c = phaseChoice(two, 'c1', { clientId: 'c1', phaseId: 'z' });
    expect(c.closed.map((p) => p.id)).toEqual(['z']);
    expect(resolvePhaseId(c, 'z')).toBe('z');
  });
});

describe('the last guard before writing', () => {
  const two = [phase('a', 'in_progress'), phase('b', 'in_progress'), phase('z', 'completed'), phase('x', 'in_progress', { clientId: 'c2' })];

  it('refuses a new record on a closed phase, on another client’s phase, or with no phase while two are open', () => {
    expect(newRecordPhaseProblem({ clientId: 'c1', phaseId: 'z' }, two)).toContain('مغلقة');
    expect(newRecordPhaseProblem({ clientId: 'c1', phaseId: 'x' }, two)).toContain('لا تخص');
    expect(newRecordPhaseProblem({ clientId: 'c1' }, two)).toBe(PHASE_REQUIRED_MESSAGE);
    expect(newRecordPhaseProblem({ clientId: 'c1', phaseId: 'gone' }, two)).toBe(PHASE_REQUIRED_MESSAGE);
  });

  it('accepts an open phase, a project with one open phase, and a person who cannot see phases', () => {
    expect(newRecordPhaseProblem({ clientId: 'c1', phaseId: 'a' }, two)).toBeNull();
    expect(newRecordPhaseProblem({ clientId: 'c2' }, two)).toBeNull();
    expect(newRecordPhaseProblem({ clientId: 'c1' }, [])).toBeNull();
  });

  it('freezes the records of a closed phase and refuses moving a record into one from an edit', () => {
    expect(existingRecordPhaseProblem({ clientId: 'c1', phaseId: 'z' }, two)).toContain('أعد فتح');
    expect(existingRecordPhaseProblem({ clientId: 'c1', phaseId: 'a' }, two, { phaseId: 'z' })).toContain('مغلقة');
    expect(existingRecordPhaseProblem({ clientId: 'c1', phaseId: 'a' }, two, { phaseId: 'x' })).toContain('لا تخص');
    expect(existingRecordPhaseProblem({ clientId: 'c1', phaseId: 'a' }, two, { phaseId: 'b' })).toBeNull();
    expect(existingRecordPhaseProblem({ clientId: 'c1', phaseId: 'a' }, two, { phaseId: null })).toBeNull();
    expect(existingRecordPhaseProblem(undefined, two)).toBeNull();
  });
});

describe('the account of each phase', () => {
  const client = { id: 'c1', profitPercentage: 10, profitBase: 'expenses' as const };
  const phases = [phase('a', 'completed', { budgetAmount: 100, order: 1 }), phase('b', 'in_progress', { order: 2 }), phase('e', 'planned', { order: 3 })];
  const accounts = buildPhaseAccounts({
    phases,
    expenses: [
      expense('1', 60.1, 'a'),
      expense('2', 60.2, 'a', { date: '2026-03-01', approvalStatus: 'pending' }),
      expense('3', 40, 'b', { workerId: 'w' }),
      expense('4', 5.005),
      expense('5', 7, 'gone'),
      expense('6', 999, 'a', { clientId: 'c2' }),
    ],
    payments: [payment('p1', 150, 'a'), payment('p2', 20, 'b'), payment('p3', 11)],
    debts: [debt('d1', 10, 3.5, 'a'), debt('d2', 4, 4, 'a'), debt('d3', 2, 0), debt('d4', 99, 0, 'a', { clientId: 'c2' })],
    client,
  });

  it('adds each phase up exactly, with what is left of its budget', () => {
    expect(accounts.rows[0]).toMatchObject({ id: 'a', spent: 120.3, spentCount: 2, collected: 150, net: 29.7, budget: 100, budgetLeft: -20.3, pendingCount: 1, firstDay: '2026-02-01', lastDay: '2026-05-12' });
    expect(accounts.rows[0].budgetUsedPct).toBeCloseTo(120.3, 5);
    expect(accounts.rows[1]).toMatchObject({ id: 'b', spent: 40, collected: 20, net: -20, budgetUsedPct: null });
  });

  it('counts what is still owed in the phase, paid-off debts included in the count only', () => {
    expect(accounts.rows[0]).toMatchObject({ debts: 6.5, debtsCount: 2, openDebtsCount: 1 });
    expect(accounts.rows[1]).toMatchObject({ debts: 0, debtsCount: 0 });
    expect(accounts.unassigned).toMatchObject({ debts: 2, debtsCount: 1 });
    expect(accountRecordCount(accounts.rows[0])).toBe(5);
  });

  it('applies the agreed percentage and the debts of the phase, as the client account does', () => {
    expect(accounts.rows[0].account).toMatchObject({ profit: 12.03 });
    expect(accounts.rows[0].account.remaining).toBeCloseTo(11.17, 6);
  });

  it('keeps an empty phase in the list with zeros', () => {
    expect(accounts.rows[2]).toMatchObject({ id: 'e', spent: 0, collected: 0, net: 0, firstDay: '', lastDay: '' });
  });

  it('puts what has no phase, and what points at a deleted phase, in one bucket', () => {
    expect(accounts.unassigned).toMatchObject({ phase: null, id: '', name: NO_PHASE_LABEL, spent: 12.005, spentCount: 2, collected: 11, collectedCount: 1 });
  });

  it('loses nothing: phases plus the unassigned bucket equal the client totals', () => {
    expect(accounts.totals).toEqual({ budget: 100, spent: 172.305, collected: 181, debts: 8.5, net: 8.695 });
  });
});

describe('suggesting a phase from the date', () => {
  const phases = [
    phase('a', 'completed', { startDate: '2026-01-01', endDate: '2026-02-28' }),
    phase('b', 'in_progress', { startDate: '2026-03-01' }),
    phase('c', 'in_progress'),
  ];

  it('suggests the one phase whose dates hold the day', () => {
    expect(suggestPhaseByDate('2026-01-15', phases)?.id).toBe('a');
    expect(suggestPhaseByDate('2026-02-28T22:00:00.000Z', phases)?.id).toBe('a');
    expect(suggestPhaseByDate('2026-09-01', phases)?.id).toBe('b');
  });

  it('suggests nothing before the first phase, without a date, or when two phases overlap that day', () => {
    expect(suggestPhaseByDate('2025-12-31', phases)).toBeNull();
    expect(suggestPhaseByDate('', phases)).toBeNull();
    expect(suggestPhaseByDate('2026-03-05', [...phases, phase('d', 'in_progress', { startDate: '2026-03-02' })])).toBeNull();
  });

  it('uses the day a phase was really closed before its planned end', () => {
    const early = [phase('a', 'completed', { startDate: '2026-01-01', endDate: '2026-02-28', closedAt: '2026-01-20' })];
    expect(suggestPhaseByDate('2026-01-25', early)).toBeNull();
  });
});

describe('what to look at before closing', () => {
  const base = buildPhaseAccounts({ phases: [phase('a', 'in_progress')], expenses: [expense('1', 1, 'a', { approvalStatus: 'pending' })], payments: [], client: { id: 'c1' } }).rows[0];

  it('warns about unapproved expenses and records without a phase, and says nothing when all is in order', () => {
    expect(phaseCloseWarnings(base, 3)).toHaveLength(2);
    expect(phaseCloseWarnings({ ...base, pendingCount: 0 }, 0)).toEqual([]);
  });

  it('warns about debts still open, and says they can be paid after closing', () => {
    const [warning] = phaseCloseWarnings({ ...base, pendingCount: 0, openDebtsCount: 1 }, 0);
    expect(warning).toContain('دين واحد');
    expect(warning).toContain('بعد الإغلاق');
  });
});

describe('a page narrowed to one phase', () => {
  const phases = [phase('a', 'in_progress'), phase('b', 'in_progress')];

  it('reads the phase from the link only while it exists, and «no phase» only while something has none', () => {
    expect(resolvePhaseScope('a', phases, false)).toBe('a');
    expect(resolvePhaseScope('gone', phases, true)).toBe('');
    expect(resolvePhaseScope('none', phases, true)).toBe('none');
    expect(resolvePhaseScope('none', phases, false)).toBe('');
    expect(resolvePhaseScope('none', [], true)).toBe('');
    expect(resolvePhaseScope(null, phases, true)).toBe('');
  });

  it('splits records so that every one is on exactly one page, and all are on the project page', () => {
    const records = [expense('1', 1, 'a'), expense('2', 1, 'b'), expense('3', 1), expense('4', 1, 'gone')];
    const on = (key: string) => records.filter((r) => inPhaseScope(r, key, phases)).map((r) => r.id);
    expect([on('a'), on('b'), on('none')]).toEqual([['1'], ['2'], ['3', '4']]);
    expect(on('')).toEqual(['1', '2', '3', '4']);
  });

  it('shows a worker in the phase of the agreement, or in every phase that paid them when it names none', () => {
    const worker = (phaseId?: string) => ({ id: 'w', clientId: 'c1', phaseId }) as Worker;
    const paid = [expense('1', 5, 'a', { workerId: 'w' })];
    expect(['a', 'b', 'none', ''].map((key) => workerInPhaseScope(worker('b'), paid, key, phases))).toEqual([false, true, false, true]);
    expect(['a', 'b', 'none', ''].map((key) => workerInPhaseScope(worker(), paid, key, phases))).toEqual([true, false, true, true]);
  });
});

describe('distributing old records onto phases', () => {
  const phases = [phase('a', 'in_progress'), phase('z', 'completed'), phase('x', 'in_progress', { clientId: 'c2' })];
  const data = {
    phases,
    expenses: [expense('1', 5), expense('2', 6), expense('3', 7, 'a'), expense('4', 8, null, { isClosed: true }), expense('5', 9, 'z')],
    payments: [payment('p1', 5)],
    debts: [debt('d1', 9, 0), debt('d2', 9, 0, 'z')],
    workers: [{ id: 'w1', clientId: 'c1', phaseId: 'z' } as Worker],
  };

  it('groups the records by kind and writes expenses locked in an invoice in their own last batch', () => {
    const plan = planPhaseAssignment(
      [
        { kind: 'expense', id: '4', phaseId: 'a' },
        { kind: 'expense', id: '1', phaseId: 'a' },
        { kind: 'expense', id: '2', phaseId: 'a' },
        { kind: 'expense', id: '2', phaseId: 'a' },
        { kind: 'payment', id: 'p1', phaseId: 'a' },
      ],
      data,
    );
    expect(plan.problem).toBeNull();
    expect(plan.count).toBe(4);
    expect(plan.batches[plan.batches.length - 1]).toEqual({ kind: 'expense', phaseId: 'a', ids: ['4'], locked: true });
    expect(plan.batches).toContainEqual({ kind: 'expense', phaseId: 'a', ids: ['1', '2'], locked: false });
    expect(plan.batches).toContainEqual({ kind: 'payment', phaseId: 'a', ids: ['p1'], locked: false });
  });

  it('skips what is already where it should be', () => {
    expect(planPhaseAssignment([{ kind: 'expense', id: '3', phaseId: 'a' }], data)).toEqual({ batches: [], problem: null, count: 0 });
    expect(planPhaseAssignment([{ kind: 'expense', id: '1', phaseId: null }], data).count).toBe(0);
  });

  it('lets old records into a finished phase but nothing out of it, and undo puts things back', () => {
    expect(planPhaseAssignment([{ kind: 'expense', id: '1', phaseId: 'z' }], data).count).toBe(1);
    expect(planPhaseAssignment([{ kind: 'expense', id: '5', phaseId: 'a' }], data).problem).toContain('أعد فتح');
    expect(planPhaseAssignment([{ kind: 'expense', id: '5', phaseId: null }], data, { undo: true }).count).toBe(1);
  });

  it('files debts and workers too: a closed phase holds its debts, not the agreements that name it', () => {
    const plan = planPhaseAssignment([{ kind: 'debt', id: 'd1', phaseId: 'a' }, { kind: 'worker', id: 'w1', phaseId: 'a' }], data);
    expect(plan.problem).toBeNull();
    expect(plan.batches.map((b) => [b.kind, b.ids, b.phaseId])).toEqual([['debt', ['d1'], 'a'], ['worker', ['w1'], 'a']]);
    expect(planPhaseAssignment([{ kind: 'debt', id: 'd2', phaseId: 'a' }], data).problem).toContain('أعد فتح');
  });

  it('refuses the whole request when one record cannot move', () => {
    const plan = planPhaseAssignment([{ kind: 'expense', id: '1', phaseId: 'a' }, { kind: 'expense', id: 'gone', phaseId: 'a' }], data);
    expect(plan.batches).toEqual([]);
    expect(plan.problem).toContain('لم يعد موجوداً');
    expect(planPhaseAssignment([{ kind: 'expense', id: '1', phaseId: 'x' }], data).problem).toContain('لا تخص');
    expect(planPhaseAssignment([{ kind: 'expense', id: '1', phaseId: 'nope' }], data).problem).toContain('لم تعد');
  });
});

describe('what a form saves in phaseId', () => {
  const phases = [phase('a', 'in_progress'), phase('b', 'in_progress')];

  it('follows the default until someone touches the field, and keeps an explicit «no phase»', () => {
    const one = phaseChoice([phase('a', 'in_progress')], 'c1');
    expect(resolvePhaseId(one, null)).toBe('a');
    expect(resolvePhaseId(one, '')).toBe('');
    expect(phaseChoiceError(phaseChoice(phases, 'c1'), null)).toBe('اختر المرحلة');
  });

  it('writes only a real change, and null to remove', () => {
    const inA = { clientId: 'c1', phaseId: 'a' };
    expect(phaseIdPatch(inA, phases, 'a')).toEqual({});
    expect(phaseIdPatch(inA, phases, 'b')).toEqual({ phaseId: 'b' });
    expect(phaseIdPatch(inA, phases, '')).toEqual({ phaseId: null });
    expect(phaseIdPatch({ clientId: 'c1' }, phases, '')).toEqual({});
  });

  it('never wipes a phase the person cannot see, unless the record moves to another client', () => {
    const inA = { clientId: 'c1', phaseId: 'a' };
    expect(phaseIdPatch(inA, [], '')).toEqual({});
    expect(phaseIdPatch(inA, [], '', 'c2')).toEqual({ phaseId: null });
  });
});
