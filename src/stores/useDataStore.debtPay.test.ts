// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ toast: { success: vi.fn(), error: vi.fn() }, payDebt: vi.fn(), changeDebtExpense: vi.fn(), expenses: { update: vi.fn(), delete: vi.fn() }, debts: { update: vi.fn() }, audit: vi.fn() }));
vi.mock('react-hot-toast', () => ({ default: h.toast }));
vi.mock('../config/firebase', () => ({ db: { marker: 'db' }, firebaseConfig: { projectId: 'demo-debt' }, default: {} }));
vi.mock('../services/auditService', () => ({ writeAuditLog: h.audit }));
vi.mock('../services/storageService', () => ({ deleteStorageFileByUrl: vi.fn() }));
vi.mock('../services/firebaseService', () => {
  const service = () => ({ subscribe: () => () => undefined, add: vi.fn(), update: vi.fn(), delete: vi.fn() });
  return {
    clientsService: service(), invoicesService: service(), paymentsService: service(), expensesService: { ...service(), ...h.expenses },
    standaloneDebtsService: { ...service(), ...h.debts }, debtPartiesService: service(), expenseInvoicesService: service(),
    workersService: service(), userBalancesService: service(), lettersService: service(), projectPhasesService: service(),
    boqItemsService: service(), siteReportsService: service(), paymentMilestonesService: service(), workerAttendanceService: service(),
    suppliersService: service(), customCategoriesService: service(), globalFundTransactionsService: service(),
    createExpenseInvoiceAtomic: vi.fn(), deleteExpenseInvoiceAtomic: vi.fn(), payDebtAtomic: h.payDebt, changeDebtExpenseAtomic: h.changeDebtExpense, toConstraints: () => [],
  };
});

import { useAuthStore } from './useAuthStore';
import { useDataStore } from './useDataStore';

const signIn = (who: object) =>
  useAuthStore.setState({ user: { id: 'u1', email: 'a@b.c', displayName: 'سالم', ...who } as never, isAuthenticated: true, isLoading: false });

beforeEach(() => {
  Object.values(h.toast).forEach((f) => f.mockReset());
  [h.payDebt, h.changeDebtExpense, h.expenses.update, h.expenses.delete, h.debts.update].forEach((f) => f.mockReset());
  signIn({ role: 'admin' });
  useDataStore.setState({ clients: [{ id: 'c1', name: 'شركة النور' }] as never, standaloneDebts: [], expenses: [], projectPhases: [] });
  h.audit.mockReset();
  vi.stubGlobal('navigator', { onLine: true });
});
afterEach(() => vi.unstubAllGlobals());

describe('payStandaloneDebt', () => {
  it('records the payment on the server copy of the debt (one transaction) and says so', async () => {
    h.payDebt.mockResolvedValue({ paidAmount: 500, remainingAmount: 500, status: 'partially_paid', applied: 200, partyName: 'مورد الحديد', clientId: 'c1' });
    await useDataStore.getState().payStandaloneDebt('d1', 200);
    expect(h.payDebt).toHaveBeenCalledWith({ marker: 'db' }, 'd1', 200, expect.anything());
    expect(h.toast.success).toHaveBeenCalledWith('تم تسجيل السداد');
    expect(h.toast.error).not.toHaveBeenCalled();
  });

  it('leaves a trail that names the debt, what was paid and what is left (not just «payment recorded»)', async () => {
    h.payDebt.mockResolvedValue({ paidAmount: 500, remainingAmount: 500, status: 'partially_paid', applied: 200, partyName: 'مورد الحديد', clientId: 'c1' });
    await useDataStore.getState().payStandaloneDebt('d1', 200);
    expect(h.audit).toHaveBeenCalledTimes(1);
    const entry = h.audit.mock.calls[0][0];
    expect(entry).toMatchObject({ action: 'pay', entity: 'debt', entityId: 'd1', clientId: 'c1' });
    expect(entry.summary).toContain('مورد الحديد');
    expect(entry.amount).toBe(200);
    expect(entry.changes).toContainEqual({ field: 'paidAmount', from: 300, to: 500 });
    expect(entry.details).toContain('500');
  });

  it('writes nothing to the trail for a payment that was refused', async () => {
    h.payDebt.mockRejectedValue(new Error('هذا الدين مسدد بالكامل'));
    await expect(useDataStore.getState().payStandaloneDebt('d1', 10)).rejects.toBeDefined();
    expect(h.audit).not.toHaveBeenCalled();
  });

  it('does not need the debt to be in the local list: a stale or filtered screen can still pay it', async () => {
    useDataStore.setState({ standaloneDebts: [] });
    h.payDebt.mockResolvedValue({ applied: 50, paidAmount: 50, remainingAmount: 0, partyName: 'x' });
    await expect(useDataStore.getState().payStandaloneDebt('d-not-loaded', 50)).resolves.toBeUndefined();
    expect(h.payDebt).toHaveBeenCalledWith(expect.anything(), 'd-not-loaded', 50, expect.anything());
  });

  it('shows the reason a payment was refused and lets the sheet stay open (the promise rejects)', async () => {
    h.payDebt.mockRejectedValue(new Error('هذا الدين مسدد بالكامل'));
    await expect(useDataStore.getState().payStandaloneDebt('d1', 10)).rejects.toThrow('هذا الدين مسدد بالكامل');
    expect(h.toast.error).toHaveBeenCalledWith('هذا الدين مسدد بالكامل');
    expect(h.toast.success).not.toHaveBeenCalled();
  });

  it('a refusal by the rules reads as a permission message', async () => {
    h.payDebt.mockRejectedValue(Object.assign(new Error('x'), { code: 'permission-denied' }));
    await expect(useDataStore.getState().payStandaloneDebt('d1', 10)).rejects.toBeDefined();
    expect(h.toast.error).toHaveBeenCalledWith('لا تملك صلاحية لتنفيذ هذه العملية');
  });

  it('offline: nothing is sent and the person is told at once', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    h.payDebt.mockResolvedValue({ applied: 10, paidAmount: 10, remainingAmount: 0, partyName: 'x' });
    await expect(useDataStore.getState().payStandaloneDebt('d1', 10)).rejects.toMatchObject({ code: 'offline' });
    expect(h.toast.error).toHaveBeenCalledWith(expect.stringContaining('لا يوجد اتصال'));
  });
});

/* ── The payment in the expenses ───────────────────────────────────────── */

const at = { createdAt: '2026-10-01T08:00:00.000Z', updatedAt: '2026-10-01T08:00:00.000Z' };
const debt = (extra: object = {}) => ({
  id: 'd1', clientId: 'c1', partyType: 'external', partyName: 'مورد الحديد', description: '', amount: 1000, paidAmount: 300, remainingAmount: 700, status: 'partially_paid', date: '2026-10-01', ...at, ...extra,
}) as never;
const phase = (id: string, status: string) => ({ id, clientId: 'c1', name: id, status, order: 1, ...at }) as never;
const receipt = (extra: object = {}) => ({ paidAmount: 500, remainingAmount: 500, status: 'partially_paid', applied: 200, partyName: 'مورد الحديد', clientId: 'c1', ...extra });
const draftSent = () => h.payDebt.mock.calls[0][3];

describe('payStandaloneDebt: the expense', () => {
  it('is recorded in the name of whoever pays, approved on the spot for an approver, waiting for anyone else', async () => {
    h.payDebt.mockResolvedValue(receipt({ expense: { id: 'op1', clientId: 'c1' } }));
    const options = { operationId: 'op1', createdAt: at.createdAt, date: '2026-10-02' };
    await useDataStore.getState().payStandaloneDebt('d1', 200, options);
    expect(draftSent()).toMatchObject({ id: 'op1', userId: 'u1', createdBy: 'سالم', date: '2026-10-02', createdAt: at.createdAt, approvalStatus: 'approved', reviewedBy: 'u1' });
    expect(h.toast.success).toHaveBeenCalledWith('تم تسجيل السداد وإضافته إلى المصروفات');
    expect(h.audit.mock.calls[0][0].details).toContain('سُجّل في المصروفات');

    h.payDebt.mockClear();
    signIn({ role: 'employee', permissions: ['clients.view', 'expenses.create', 'debts.view', 'debts.manage'] });
    await useDataStore.getState().payStandaloneDebt('d1', 200, options);
    expect(draftSent()).toMatchObject({ userId: 'u1', approvalStatus: 'pending' });
    expect(draftSent()).not.toHaveProperty('reviewedBy');
  });

  it('sends no expense for whoever may not record one: the transaction then decides if the debt can be paid without', async () => {
    signIn({ role: 'employee', permissions: ['debts.view', 'debts.manage'] });
    h.payDebt.mockResolvedValue(receipt());
    await useDataStore.getState().payStandaloneDebt('d1', 200);
    expect(draftSent()).toBeUndefined();
    expect(h.toast.success).toHaveBeenCalledWith('تم تسجيل السداد');
  });

  it('with several phases open, a debt without a phase is not paid until one is chosen', async () => {
    useDataStore.setState({ standaloneDebts: [debt()], projectPhases: [phase('p1', 'in_progress'), phase('p2', 'in_progress')] });
    await expect(useDataStore.getState().payStandaloneDebt('d1', 200)).rejects.toBeDefined();
    expect(h.payDebt).not.toHaveBeenCalled();
    h.payDebt.mockResolvedValue(receipt({ expense: { id: 'x', clientId: 'c1', phaseId: 'p2' } }));
    await useDataStore.getState().payStandaloneDebt('d1', 200, { phaseId: 'p2' });
    expect(draftSent()).toMatchObject({ phaseId: 'p2' });
    // A client's own debt makes no expense, so it asks for no phase either.
    useDataStore.setState({ standaloneDebts: [debt({ partyType: 'client' })] });
    await expect(useDataStore.getState().payStandaloneDebt('d1', 200)).resolves.toBeUndefined();
  });

  it('files the expense under the closed phase of its debt when the person may, and says so when not', async () => {
    useDataStore.setState({ standaloneDebts: [debt({ phaseId: 'p1' })], projectPhases: [phase('p1', 'completed')] });
    h.payDebt.mockResolvedValue(receipt({ expense: { id: 'x', clientId: 'c1', closedPhaseId: 'p1' } }));
    h.expenses.update.mockResolvedValue(undefined);
    await useDataStore.getState().payStandaloneDebt('d1', 200);
    expect(h.expenses.update).toHaveBeenCalledWith('x', expect.objectContaining({ phaseId: 'p1' }));
    expect(h.toast.success).toHaveBeenLastCalledWith('تم تسجيل السداد وإضافته إلى المصروفات');

    // The payment is already recorded: a refusal of this last step is told, it does not undo or fail the payment.
    h.expenses.update.mockRejectedValue(new Error('x'));
    await expect(useDataStore.getState().payStandaloneDebt('d1', 200)).resolves.toBeUndefined();
    expect(h.toast.success).toHaveBeenLastCalledWith(expect.stringContaining('بدون مرحلة'));

    h.expenses.update.mockClear();
    signIn({ role: 'employee', permissions: ['clients.view', 'expenses.create', 'debts.view', 'debts.manage'] });
    await useDataStore.getState().payStandaloneDebt('d1', 200);
    expect(h.expenses.update).not.toHaveBeenCalled();
    expect(h.toast.success).toHaveBeenLastCalledWith(expect.stringContaining('بدون مرحلة'));
  });
});

describe('the expense of a debt payment afterwards', () => {
  const expense = (extra: object = {}) => ({ id: 'e1', clientId: 'c1', debtId: 'd1', description: 'تسديد دين', amount: 200, category: 'debt_payment', date: '2026-10-02', isClosed: false, userId: 'u1', ...at, ...extra }) as never;
  beforeEach(() => useDataStore.setState({ expenses: [expense()], standaloneDebts: [debt()] }));

  it('its amount changes together with the debt; its notes alone do not touch it', async () => {
    h.changeDebtExpense.mockResolvedValue({ paidAmount: 400, remainingAmount: 600, status: 'partially_paid', partyName: 'مورد الحديد', debtId: 'd1' });
    await useDataStore.getState().updateExpense('e1', { amount: 100 });
    expect(h.changeDebtExpense).toHaveBeenCalledWith({ marker: 'db' }, 'e1', expect.objectContaining({ amount: 100 }));
    expect(h.expenses.update).not.toHaveBeenCalled();
    expect(h.toast.success).toHaveBeenCalledWith('تم تحديث المصروف والمسدد من الدين');
    expect(h.audit.mock.calls[0][0].details).toContain('مورد الحديد');

    h.changeDebtExpense.mockClear();
    await useDataStore.getState().updateExpense('e1', { amount: 200, notes: 'نقداً' });
    expect(h.changeDebtExpense).not.toHaveBeenCalled();
    expect(h.expenses.update).toHaveBeenCalledWith('e1', expect.objectContaining({ notes: 'نقداً' }));
  });

  it('deleting it gives the amount back to the debt', async () => {
    h.changeDebtExpense.mockResolvedValue({ paidAmount: 100, remainingAmount: 900, status: 'partially_paid', partyName: 'مورد الحديد', debtId: 'd1' });
    await useDataStore.getState().deleteExpense('e1');
    expect(h.changeDebtExpense).toHaveBeenCalledWith({ marker: 'db' }, 'e1', null);
    expect(h.expenses.delete).not.toHaveBeenCalled();
    expect(h.toast.success).toHaveBeenCalledWith('تم حذف المصروف، وعاد مبلغه إلى المتبقي من الدين');
  });

  it('needs the right to change debts, and says so instead of half doing it', async () => {
    signIn({ role: 'employee', permissions: ['clients.view', 'expenses.create'] });
    await expect(useDataStore.getState().deleteExpense('e1')).rejects.toThrow('تسجيل الديون وسدادها');
    await expect(useDataStore.getState().updateExpense('e1', { amount: 5 })).rejects.toThrow('تسجيل الديون وسدادها');
    expect(h.changeDebtExpense).not.toHaveBeenCalled();
    expect(h.expenses.delete).not.toHaveBeenCalled();
  });

  it('a debt cannot be worth less than what stands in the expenses for it', async () => {
    await expect(useDataStore.getState().updateStandaloneDebt('d1', { amount: 150 })).rejects.toThrow('مسجّلة في المصروفات');
    expect(h.debts.update).not.toHaveBeenCalled();
    await useDataStore.getState().updateStandaloneDebt('d1', { amount: 200 });
    expect(h.debts.update).toHaveBeenCalled();
  });
});
