import { describe, expect, it } from 'vitest';
import type { Expense, Invoice, Payment, ProjectPhase, StandaloneDebt, Worker } from '../../../../types';
import { assignFacets, assignRows, filterAssignRows, groupByMonth, groupSuggestions, movableRows, toAssignRow, toChanges, toUndo } from './assignLogic';

const phase = (id: string, status: ProjectPhase['status'], startDate?: string, closedAt?: string): ProjectPhase =>
  ({ id, clientId: 'c1', name: id, status, order: 1, startDate, closedAt }) as ProjectPhase;
const PHASES = [phase('dig', 'completed', '2026-01-01', '2026-02-28'), phase('frame', 'in_progress', '2026-03-01')];
const expense = (id: string, date: string, phaseId?: string, amount = 10) =>
  toAssignRow({ kind: 'expense', item: { id, clientId: 'c1', date, amount, phaseId, category: 'materials', description: `بند ${id}` } as Expense }, PHASES);
const payment = (id: string, paymentDate: string, phaseId?: string) =>
  toAssignRow({ kind: 'payment', item: { id, clientId: 'c1', paymentDate, amount: 0.1, phaseId, paymentMethod: 'cash', notes: 'عربون' } as Payment }, PHASES);
const debt = (id: string, date: string, phaseId?: string) =>
  ({ id, clientId: 'c1', date, amount: 100, phaseId, partyType: 'external', partyName: 'محل المواد', description: 'أسمنت', createdAt: date }) as StandaloneDebt;

describe('a record to file', () => {
  it('reads the day of its own kind and says what it is', () => {
    expect(expense('e1', '2026-01-10')).toMatchObject({ kind: 'expense', title: 'بند e1', detail: 'توفير مواد خام متنوعة', date: '2026-01-10', phase: null, frozen: false });
    expect(payment('p1', '2026-03-05')).toMatchObject({ kind: 'payment', title: 'نقدي', detail: 'عربون', date: '2026-03-05' });
  });

  it('suggests the phase whose dates hold its day, only while it has none', () => {
    expect(expense('e1', '2026-01-10').suggested?.id).toBe('dig');
    expect(payment('p1', '2026-03-05').suggested?.id).toBe('frame');
    expect(expense('e2', '2025-12-31').suggested).toBeNull();
    expect(expense('e3', '2026-01-10', 'frame').suggested).toBeNull();
  });

  it('is frozen inside a closed phase, and free when its phase no longer exists', () => {
    expect(expense('e1', '2026-01-10', 'dig').frozen).toBe(true);
    expect(expense('e2', '2026-01-10', 'gone')).toMatchObject({ phase: null, frozen: false });
  });
});

describe('a selection to move', () => {
  const rows = [expense('free', '2026-01-10'), expense('framed', '2026-03-10', 'frame'), expense('final', '2026-01-12', 'dig'), payment('paid', '2026-03-05')];

  it('counts only what would really move', () => {
    const all = new Set(rows.map((r) => r.id));
    expect(movableRows(rows, all, 'frame').map((r) => r.id)).toEqual(['free', 'paid']);
    expect(movableRows(rows, all, null).map((r) => r.id)).toEqual(['framed']);
    expect(movableRows(rows, new Set(['free']), 'dig').map((r) => r.id)).toEqual(['free']);
  });

  it('can be put back exactly where it was', () => {
    const moved = movableRows(rows, new Set(['free', 'framed']), 'dig');
    expect(toChanges(moved, 'dig')).toEqual([{ kind: 'expense', id: 'free', phaseId: 'dig' }, { kind: 'expense', id: 'framed', phaseId: 'dig' }]);
    expect(toUndo(moved)).toEqual([{ kind: 'expense', id: 'free', phaseId: null }, { kind: 'expense', id: 'framed', phaseId: 'frame' }]);
  });
});

it('groups suggestions by phase in the order of the project, leaving out phases nothing falls in', () => {
  const rows = [expense('late', '2026-04-01', undefined, 5), expense('a', '2026-01-10', undefined, 0.1), expense('b', '2026-02-10', undefined, 0.2), expense('none', '2025-01-01')];
  expect(groupSuggestions(rows, PHASES).map((s) => [s.phase.id, s.ids, s.total])).toEqual([['dig', ['a', 'b'], 0.3], ['frame', ['late'], 5]]);
  expect(groupSuggestions([rows[3]], PHASES)).toEqual([]);
});

it('groups by month in the order shown, with undated records last', () => {
  const months = groupByMonth([expense('u', ''), expense('m3', '2026-03-02'), expense('m1', '2026-01-02'), expense('m3b', '2026-03-01')]);
  expect(months.map((m) => [m.key, m.rows.map((r) => r.id), m.total])).toEqual([['2026-03', ['m3', 'm3b'], 20], ['2026-01', ['m1'], 10], ['', ['u'], 10]]);
});

describe('debts, workers and invoices', () => {
  const worker = { id: 'w1', clientId: 'c1', name: 'سالم', jobType: 'بلاط', totalAmount: 900, startDate: '2026-03-04', phaseId: 'dig', createdAt: '2026-01-01' } as Worker;
  const invoice = { id: 'i1', clientId: 'c1', invoiceNumber: 'INV-7', status: 'sent', issueDate: '2026-03-09', total: 50, items: [{ description: 'صب الأعمدة' }], createdAt: '2026-03-09' } as Invoice;
  const records = { debt: [debt('old', '2026-01-10'), debt('new', '2026-03-20', 'frame')], worker: [worker], invoice: [invoice] };

  it('are read by their own fields, newest first, and a kind that may not be moved is empty', () => {
    expect(assignRows(records, 'debt', PHASES).map((r) => [r.id, r.title, r.detail, r.amount, r.suggested?.id])).toEqual([['new', 'محل المواد', 'أسمنت', 100, undefined], ['old', 'محل المواد', 'أسمنت', 100, 'dig']]);
    expect(assignRows(records, 'worker', PHASES)[0]).toMatchObject({ title: 'سالم', detail: 'بلاط', amount: 900, date: '2026-03-04' });
    expect(assignRows(records, 'invoice', PHASES)[0]).toMatchObject({ title: 'فاتورة INV-7', amount: 50, date: '2026-03-09', suggested: { id: 'frame' } });
    expect(assignRows(records, 'expense', PHASES)).toEqual([]);
  });

  it('a closed phase holds its debts, not the agreements and invoices that name it', () => {
    expect(assignRows({ debt: [debt('d', '2026-01-10', 'dig')] }, 'debt', PHASES)[0].frozen).toBe(true);
    expect(assignRows(records, 'worker', PHASES)[0].frozen).toBe(false);
  });

  it('the search reads what the row does not show, and the filters count each other', () => {
    const q = { search: '', groups: [], phase: '', range: { from: '', to: '' } };
    expect(filterAssignRows(assignRows(records, 'invoice', PHASES), { ...q, search: 'الاعمده' }).map((r) => r.id)).toEqual(['i1']);
    const rows = assignRows(records, 'debt', PHASES);
    const facets = assignFacets(rows, { ...q, phase: 'frame' }, PHASES);
    expect(facets.phases.map((f) => [f.key, f.count])).toEqual([['frame', 1], ['none', 1]]);
    expect(facets.groups.map((f) => [f.label, f.count])).toEqual([['محل المواد', 1]]);
  });
});
