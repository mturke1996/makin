// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ toast: { success: vi.fn(), error: vi.fn() }, audit: vi.fn(), ok: vi.fn() }));
vi.mock('react-hot-toast', () => ({ default: h.toast }));
vi.mock('../config/firebase', () => ({ db: {}, firebaseConfig: { projectId: 'demo-audit' }, default: {} }));
vi.mock('../services/auditService', () => ({ writeAuditLog: h.audit }));
vi.mock('../services/storageService', () => ({ deleteStorageFileByUrl: vi.fn() }));
vi.mock('../services/firebaseService', () => {
  const service = () => ({ subscribe: () => () => undefined, add: h.ok, update: h.ok, delete: h.ok, updateMany: h.ok, updateIfUnchanged: h.ok, getAll: async () => [], getById: async () => null });
  return Object.fromEntries([
    ...['clientsService', 'invoicesService', 'paymentsService', 'expensesService', 'standaloneDebtsService', 'debtPartiesService', 'expenseInvoicesService',
      'workersService', 'userBalancesService', 'lettersService', 'projectPhasesService', 'boqItemsService', 'siteReportsService', 'paymentMilestonesService',
      'workerAttendanceService', 'suppliersService', 'customCategoriesService', 'globalFundTransactionsService'].map((n) => [n, service()]),
    ['toConstraints', () => []], ['payDebtAtomic', vi.fn()], ['createExpenseInvoiceAtomic', vi.fn()], ['deleteExpenseInvoiceAtomic', vi.fn()],
  ]);
});

import { useAuthStore } from './useAuthStore';
import { useDataStore } from './useDataStore';

const store = () => useDataStore.getState();
const last = () => h.audit.mock.calls[h.audit.mock.calls.length - 1][0];
const at = { createdAt: '2026-10-01T08:00:00.000Z', updatedAt: '2026-10-01T08:00:00.000Z' };

beforeEach(() => {
  h.audit.mockReset();
  h.ok.mockReset().mockResolvedValue(undefined);
  h.toast.success.mockReset();
  h.toast.error.mockReset();
  vi.stubGlobal('navigator', { onLine: true });
  useAuthStore.setState({ user: { id: 'u1', email: 'a@b.c', displayName: 'المدير', role: 'admin' } as never, isAuthenticated: true, isLoading: false });
  useDataStore.setState({
    clients: [{ id: 'c1', name: 'شركة النور', phone: '091', address: 'طرابلس', type: 'company', ...at }],
    projectPhases: [{ id: 'p1', clientId: 'c1', name: 'الأساسات', status: 'in_progress', order: 1, ...at }],
    expenses: [
      { id: 'e1', clientId: 'c1', phaseId: 'p1', description: 'حديد', amount: 500, category: 'cement', date: '2026-10-01', isClosed: false, createdBy: 'علي', approvalStatus: 'pending', ...at },
      { id: 'e2', clientId: 'c1', phaseId: 'p1', description: 'رمل', amount: 250.5, category: 'cement', date: '2026-10-02', isClosed: false, createdBy: 'علي', approvalStatus: 'pending', ...at },
    ],
    payments: [{ id: 'm1', clientId: 'c1', invoiceId: '', phaseId: 'p1', amount: 900, paymentMethod: 'cash', paymentDate: '2026-10-03', ...at }],
    workers: [{ id: 'w1', clientId: 'c1', name: 'كهربائي', totalAmount: 1000, paidAmount: 0, remainingAmount: 1000, status: 'active', ...at }],
    letters: [{ id: 'l1', type: 'offer', refNumber: '7', date: '2026-10-01', recipientName: 'البلدية', subject: 'عرض سعر', greeting: '', bodyParagraphs: ['نص'], closing: '', signerName: '', signerTitle: '', showStamp: true, createdAt: at.createdAt }],
    invoices: [], standaloneDebts: [], debtParties: [], userBalances: [], boqItems: [], siteReports: [], paymentMilestones: [], workerAttendance: [], suppliers: [], expenseInvoices: [], customCategories: [],
  });
});

describe('the trail of an operation says what it was, not only that it worked', () => {
  it('an edited expense: which one, whose, and the amount before and after', async () => {
    await store().updateExpense('e1', { amount: 700 });
    expect(last()).toMatchObject({
      action: 'update', entity: 'expense', entityId: 'e1', clientId: 'c1', clientName: 'شركة النور', phaseName: 'الأساسات',
      summary: 'تعديل مصروف «حديد»', changes: [{ field: 'amount', from: 500, to: 700 }],
    });
  });

  it('a deleted payment keeps what was lost, although the record is gone from the screen by then', async () => {
    h.ok.mockImplementation(async () => { useDataStore.setState({ payments: [] }); });
    await store().deletePayment('m1');
    expect(last()).toMatchObject({ action: 'delete', entity: 'payment', entityId: 'm1', amount: 900, clientName: 'شركة النور' });
    expect(last().changes).toContainEqual({ field: 'amount', from: 900 });
  });

  it('several approvals at once: every expense by name, and the total', async () => {
    await store().approveExpenses(['e1', 'e2']);
    expect(last()).toMatchObject({ action: 'approve', recordCount: 2, amount: 750.5, clientName: 'شركة النور' });
    expect(last().records).toEqual([{ label: 'حديد (سجّله علي)', amount: 500 }, { label: 'رمل (سجّله علي)', amount: 250.5 }]);
  });

  it('a rejection carries its reason', async () => {
    await store().rejectExpense('e1', 'الفاتورة غير واضحة');
    expect(last()).toMatchObject({ action: 'reject', entityId: 'e1' });
    expect(last().changes).toContainEqual({ field: 'rejectionReason', to: 'الفاتورة غير واضحة' });
  });

  it('a deleted client says how much went with it', async () => {
    await store().deleteClient('c1');
    expect(last()).toMatchObject({ action: 'delete', entity: 'client', entityName: 'شركة النور' });
    expect(last().details).toBe('حُذف معه: المصروفات 2، المدفوعات 1، العمال 1، المراحل 1');
  });

  it('archiving a worker is called archiving, not an edit', async () => {
    await store().updateWorker('w1', { archivedAt: '2026-10-09T10:00:00.000Z' });
    expect(last().summary).toBe('أرشفة عامل «كهربائي»');
  });

  it('letters are in the trail too, and no empty message is shown', async () => {
    await store().deleteLetter('l1');
    expect(last()).toMatchObject({ action: 'delete', entity: 'letter', entityName: 'عرض سعر' });
    expect(h.toast.success).toHaveBeenCalledWith('تم حذف الرسالة');
    expect(h.toast.success).not.toHaveBeenCalledWith('');
  });

  it('a write that failed leaves no trace of having happened', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    h.ok.mockRejectedValue(new Error('no'));
    await expect(store().updateExpense('e1', { amount: 1 })).rejects.toThrow('no');
    expect(h.audit).not.toHaveBeenCalled();
    quiet.mockRestore();
  });
});
