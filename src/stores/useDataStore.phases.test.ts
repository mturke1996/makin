// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  toast: { success: vi.fn(), error: vi.fn() }, audit: vi.fn(),
  addExpense: vi.fn(), updateExpense: vi.fn(), deleteExpense: vi.fn(), manyExpenses: vi.fn(),
  addPayment: vi.fn(), updatePayment: vi.fn(), deletePayment: vi.fn(), manyPayments: vi.fn(), deleteInvoice: vi.fn(),
  addDebt: vi.fn(), updateDebt: vi.fn(), deleteDebt: vi.fn(), manyDebts: vi.fn(), manyWorkers: vi.fn(),
  close: vi.fn(), reopen: vi.fn(), remove: vi.fn(),
}));
vi.mock('react-hot-toast', () => ({ default: h.toast }));
vi.mock('../config/firebase', () => ({ db: {}, firebaseConfig: { projectId: 'demo-phases' }, default: {} }));
vi.mock('../services/auditService', () => ({ writeAuditLog: h.audit }));
vi.mock('../services/storageService', () => ({ deleteStorageFileByUrl: vi.fn() }));
vi.mock('../services/phaseTransactions', () => ({ closePhaseAtomic: h.close, reopenPhaseAtomic: h.reopen, deletePhaseAtomic: h.remove }));
vi.mock('../services/firebaseService', () => {
  const service = (extra: Record<string, unknown> = {}) => ({ subscribe: () => () => undefined, add: vi.fn(), update: vi.fn(), delete: vi.fn(), ...extra });
  return {
    clientsService: service(), invoicesService: service({ delete: h.deleteInvoice }),
    paymentsService: service({ add: h.addPayment, update: h.updatePayment, delete: h.deletePayment, updateMany: h.manyPayments }),
    expensesService: service({ add: h.addExpense, update: h.updateExpense, delete: h.deleteExpense, updateMany: h.manyExpenses }),
    standaloneDebtsService: service({ add: h.addDebt, update: h.updateDebt, delete: h.deleteDebt, updateMany: h.manyDebts }), debtPartiesService: service(), expenseInvoicesService: service(),
    workersService: service({ updateMany: h.manyWorkers }), userBalancesService: service(), lettersService: service(), projectPhasesService: service(),
    boqItemsService: service(), siteReportsService: service(), paymentMilestonesService: service(), workerAttendanceService: service(), suppliersService: service(), customCategoriesService: service(), globalFundTransactionsService: service(),
    createExpenseInvoiceAtomic: vi.fn(), deleteExpenseInvoiceAtomic: vi.fn(), toConstraints: () => [],
  };
});

import { useDataStore } from './useDataStore';
import { useAuthStore } from './useAuthStore';

const phase = (id: string, status: string, clientId = 'c1') => ({ id, clientId, name: `مرحلة ${id}`, status, order: 1 }) as never;
const expense = (id: string, phaseId?: string, extra: Record<string, unknown> = {}) => ({ id, clientId: 'c1', amount: 10, description: id, isClosed: false, phaseId, ...extra }) as never;
const payment = (id: string, phaseId?: string, extra: Record<string, unknown> = {}) => ({ id, invoiceId: '', clientId: 'c1', amount: 10, phaseId, ...extra }) as never;
const debt = (id: string, phaseId?: string) => ({ id, clientId: 'c1', partyName: 'مورد', amount: 10, paidAmount: 0, remainingAmount: 10, phaseId }) as never;
const store = () => useDataStore.getState();
const WRITES = [h.addExpense, h.updateExpense, h.deleteExpense, h.manyExpenses, h.addPayment, h.updatePayment, h.deletePayment, h.manyPayments, h.deleteInvoice, h.addDebt, h.updateDebt, h.deleteDebt, h.manyDebts, h.manyWorkers, h.close, h.reopen, h.remove];

beforeEach(() => {
  [...WRITES, h.audit, h.toast.success, h.toast.error].forEach((f) => { f.mockReset(); f.mockResolvedValue(undefined); });
  vi.stubGlobal('navigator', { onLine: true });
  useAuthStore.setState({ user: { id: 'u1', email: 'a@b.c', displayName: 'المحاسب', role: 'admin' } as never, isAuthenticated: true, isLoading: false });
  useDataStore.setState({
    projectPhases: [phase('a', 'in_progress'), phase('b', 'in_progress'), phase('done', 'completed'), phase('x', 'in_progress', 'c2')],
    expenses: [], payments: [], invoices: [], boqItems: [], standaloneDebts: [], workers: [], siteReports: [], paymentMilestones: [],
  });
});

describe('recording while two phases are open', () => {
  it('refuses an expense or a payment that names no phase, whatever screen it came from', async () => {
    await expect(store().addExpense(expense('e1'))).rejects.toThrow('أكثر من مرحلة مفتوحة');
    await expect(store().addPayment(payment('p1'))).rejects.toThrow('أكثر من مرحلة مفتوحة');
    expect(h.addExpense).not.toHaveBeenCalled();
    expect(h.addPayment).not.toHaveBeenCalled();
    expect(h.toast.error).toHaveBeenCalledTimes(2);
  });

  it('refuses a closed phase and a phase of another client', async () => {
    await expect(store().addExpense(expense('e1', 'done'))).rejects.toThrow('مغلقة');
    await expect(store().addPayment(payment('p1', 'x'))).rejects.toThrow('لا تخص هذا العميل');
    expect(h.addExpense).not.toHaveBeenCalled();
    expect(h.addPayment).not.toHaveBeenCalled();
  });

  it('accepts the chosen phase, and needs none when a single phase is open', async () => {
    await store().addExpense(expense('e1', 'a'));
    useDataStore.setState({ projectPhases: [phase('a', 'in_progress'), phase('done', 'completed')] });
    await store().addPayment(payment('p1'));
    expect(h.addExpense).toHaveBeenCalledOnce();
    expect(h.addPayment).toHaveBeenCalledOnce();
  });
});

describe('the records of a closed phase', () => {
  beforeEach(() => useDataStore.setState({ expenses: [expense('e1', 'done')], payments: [payment('p1', 'done', { invoiceId: 'i1' })], invoices: [{ id: 'i1', total: 10, status: 'paid' } as never] }));

  it('are neither edited nor deleted, not even through the invoice they paid', async () => {
    await expect(store().updateExpense('e1', { amount: 20 })).rejects.toThrow('مغلقة');
    await expect(store().deleteExpense('e1')).rejects.toThrow('مغلقة');
    await expect(store().updatePayment('p1', { amount: 20 })).rejects.toThrow('مغلقة');
    await expect(store().deletePayment('p1')).rejects.toThrow('مغلقة');
    await expect(store().deleteInvoice('i1')).rejects.toThrow('مغلقة');
    for (const write of WRITES) expect(write).not.toHaveBeenCalled();
  });
});

describe('the debts of a phase', () => {
  it('follow the same rules as expenses: a choice while two are open, and nothing on a closed one', async () => {
    await expect(store().addStandaloneDebt(debt('d1'))).rejects.toThrow('أكثر من مرحلة مفتوحة');
    await expect(store().addStandaloneDebt(debt('d1', 'done'))).rejects.toThrow('مغلقة');
    await store().addStandaloneDebt(debt('d1', 'a'));
    expect(h.addDebt).toHaveBeenCalledOnce();
    useDataStore.setState({ standaloneDebts: [debt('d2', 'done')] });
    await expect(store().updateStandaloneDebt('d2', { amount: 5 })).rejects.toThrow('مغلقة');
    await expect(store().deleteStandaloneDebt('d2')).rejects.toThrow('مغلقة');
    expect(h.updateDebt).not.toHaveBeenCalled();
    expect(h.deleteDebt).not.toHaveBeenCalled();
  });

  it('move with the workers in one request, each through its own collection', async () => {
    useDataStore.setState({ standaloneDebts: [debt('d1')], workers: [{ id: 'w1', clientId: 'c1' } as never] });
    await store().assignPhase([{ kind: 'debt', id: 'd1', phaseId: 'a' }, { kind: 'worker', id: 'w1', phaseId: 'a' }]);
    expect(h.manyDebts).toHaveBeenCalledWith(['d1'], expect.objectContaining({ phaseId: 'a' }));
    expect(h.manyWorkers).toHaveBeenCalledWith(['w1'], expect.objectContaining({ phaseId: 'a' }));
  });
});

describe('moving records between phases', () => {
  it('writes the new phase only, and says how many moved and where', async () => {
    useDataStore.setState({ expenses: [expense('e1'), expense('e2', 'a')], payments: [payment('p1')] });
    await store().assignPhase([
      { kind: 'expense', id: 'e1', phaseId: 'b' }, { kind: 'expense', id: 'e2', phaseId: 'b' }, { kind: 'payment', id: 'p1', phaseId: 'b' },
    ]);
    expect(h.manyExpenses).toHaveBeenCalledWith(['e1', 'e2'], { phaseId: 'b', updatedAt: expect.any(String) });
    expect(h.manyPayments).toHaveBeenCalledWith(['p1'], { phaseId: 'b', updatedAt: expect.any(String) });
    expect(h.toast.success).toHaveBeenCalledWith('نُقلت السجلات (3) إلى «مرحلة b»');
    expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ entity: 'phase', clientId: 'c1' }));
  });

  it('takes a record out of its phase with null, never undefined (which Firestore would drop)', async () => {
    useDataStore.setState({ expenses: [expense('e1', 'a')] });
    await store().assignPhase([{ kind: 'expense', id: 'e1', phaseId: null }]);
    expect(h.manyExpenses.mock.calls[0][1].phaseId).toBeNull();
    expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ clientId: 'c1' }));
  });

  it('files into a closed phase, does not take out of one, and undoes both', async () => {
    useDataStore.setState({ expenses: [expense('e1'), expense('e2', 'done')] });
    await store().assignPhase([{ kind: 'expense', id: 'e1', phaseId: 'done' }]);
    await expect(store().assignPhase([{ kind: 'expense', id: 'e2', phaseId: 'a' }])).rejects.toThrow('مغلقة');
    expect(h.manyExpenses).toHaveBeenCalledTimes(1);
    await store().assignPhase([{ kind: 'expense', id: 'e2', phaseId: null }], { undo: true });
    expect(h.manyExpenses).toHaveBeenLastCalledWith(['e2'], expect.objectContaining({ phaseId: null }));
    expect(h.toast.success).toHaveBeenLastCalledWith('تم التراجع عن النقل');
  });

  it('writes nothing at all when one record of the selection cannot move', async () => {
    useDataStore.setState({ expenses: [expense('e1'), expense('e2', 'done')] });
    await expect(store().assignPhase([{ kind: 'expense', id: 'e1', phaseId: 'a' }, { kind: 'expense', id: 'e2', phaseId: 'a' }])).rejects.toThrow('مغلقة');
    await expect(store().assignPhase([{ kind: 'expense', id: 'e1', phaseId: 'x' }])).rejects.toThrow('لا تخص');
    expect(h.manyExpenses).not.toHaveBeenCalled();
  });

  it('says exactly how many were saved when a later batch is refused', async () => {
    const ids = Array.from({ length: 450 }, (_, i) => `e${i}`);
    useDataStore.setState({ expenses: ids.map((id) => expense(id)) });
    h.manyExpenses.mockResolvedValueOnce(undefined).mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'permission-denied' }));
    await expect(store().assignPhase(ids.map((id) => ({ kind: 'expense', id, phaseId: 'a' })))).rejects.toThrow('نُقل 400 من 450');
    expect(h.manyExpenses.mock.calls.map(([batch]) => batch.length)).toEqual([400, 50]);
    expect(h.toast.success).not.toHaveBeenCalled();
  });
});

describe('closing, reopening and deleting a phase', () => {
  it('closes in the name of the person signed in and leaves a trace', async () => {
    h.close.mockResolvedValue({ name: 'الأساسات', clientId: 'c1' });
    await store().closeProjectPhase('a', { closedAt: '2026-11-01', note: 'سُلّمت' });
    expect(h.close).toHaveBeenCalledWith(expect.anything(), 'a', { closedAt: '2026-11-01', note: 'سُلّمت', closedBy: 'المحاسب' });
    expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ entityId: 'a', clientId: 'c1', summary: 'إغلاق مرحلة «الأساسات»' }));
  });

  it('refuses deleting a phase that holds records, and passes its quantities along when it holds none', async () => {
    useDataStore.setState({ expenses: [expense('e1', 'a')], payments: [payment('p1', 'done')], boqItems: [{ id: 'q1', phaseId: 'b' }, { id: 'q2', phaseId: 'a' }] as never, siteReports: [{ id: 'r1', phaseId: 'b' }] as never });
    await expect(store().deleteProjectPhase('a')).rejects.toThrow();
    await expect(store().deleteProjectPhase('done')).rejects.toThrow();
    // A debt or a worker holds a phase as an expense does.
    useDataStore.setState({ standaloneDebts: [debt('d1', 'b')] });
    await expect(store().deleteProjectPhase('b')).rejects.toThrow('سجلات');
    useDataStore.setState({ standaloneDebts: [], workers: [{ id: 'w1', phaseId: 'b' } as never] });
    await expect(store().deleteProjectPhase('b')).rejects.toThrow('سجلات');
    expect(h.remove).not.toHaveBeenCalled();
    useDataStore.setState({ workers: [] });
    await store().deleteProjectPhase('b');
    expect(h.remove).toHaveBeenCalledWith(expect.anything(), 'b', { boq_items: ['q1'], site_reports: ['r1'] });
  });
});
