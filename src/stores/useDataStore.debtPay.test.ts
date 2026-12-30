// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ toast: { success: vi.fn(), error: vi.fn() }, payDebt: vi.fn(), audit: vi.fn() }));
vi.mock('react-hot-toast', () => ({ default: h.toast }));
vi.mock('../config/firebase', () => ({ db: { marker: 'db' }, firebaseConfig: { projectId: 'demo-debt' }, default: {} }));
vi.mock('../services/auditService', () => ({ writeAuditLog: h.audit }));
vi.mock('../services/storageService', () => ({ deleteStorageFileByUrl: vi.fn() }));
vi.mock('../services/firebaseService', () => {
  const service = () => ({ subscribe: () => () => undefined, add: vi.fn(), update: vi.fn(), delete: vi.fn() });
  return {
    clientsService: service(), invoicesService: service(), paymentsService: service(), expensesService: service(),
    standaloneDebtsService: service(), debtPartiesService: service(), expenseInvoicesService: service(),
    workersService: service(), userBalancesService: service(), lettersService: service(), projectPhasesService: service(),
    boqItemsService: service(), siteReportsService: service(), paymentMilestonesService: service(), workerAttendanceService: service(),
    suppliersService: service(), customCategoriesService: service(), globalFundTransactionsService: service(),
    createExpenseInvoiceAtomic: vi.fn(), deleteExpenseInvoiceAtomic: vi.fn(), payDebtAtomic: h.payDebt, toConstraints: () => [],
  };
});

import { useDataStore } from './useDataStore';

beforeEach(() => {
  Object.values(h.toast).forEach((f) => f.mockReset());
  h.payDebt.mockReset();
  h.audit.mockReset();
  vi.stubGlobal('navigator', { onLine: true });
});
afterEach(() => vi.unstubAllGlobals());

describe('payStandaloneDebt', () => {
  it('records the payment on the server copy of the debt (one transaction) and says so', async () => {
    h.payDebt.mockResolvedValue({ paidAmount: 500, remainingAmount: 500, status: 'partially_paid', applied: 200, partyName: 'مورد الحديد', clientId: 'c1' });
    await useDataStore.getState().payStandaloneDebt('d1', 200);
    expect(h.payDebt).toHaveBeenCalledWith({ marker: 'db' }, 'd1', 200);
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
    expect(h.payDebt).toHaveBeenCalledWith(expect.anything(), 'd-not-loaded', 50);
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
