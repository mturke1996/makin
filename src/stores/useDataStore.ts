import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import {
  clientsService,
  invoicesService,
  paymentsService,
  expensesService,
  standaloneDebtsService,
  debtPartiesService,
  expenseInvoicesService,
  workersService,
  userBalancesService,
  lettersService,
  projectPhasesService,
  boqItemsService,
  siteReportsService,
  paymentMilestonesService,
  workerAttendanceService,
  suppliersService,
  customCategoriesService,
  globalFundTransactionsService,
  createExpenseInvoiceAtomic,
  deleteExpenseInvoiceAtomic,
  payDebtAtomic,
  toConstraints,
} from '../services/firebaseService';
import { closePhaseAtomic, deletePhaseAtomic, reopenPhaseAtomic } from '../services/phaseTransactions';
import { db } from '../config/firebase';
import { SLOW_NETWORK_MESSAGE, boundOnline } from '../services/writeAck';
import { deleteStorageFileByUrl } from '../services/storageService';
import type {
  Client,
  Invoice,
  Payment,
  Expense,
  StandaloneDebt,
  DebtParty,
  ExpenseInvoice,
  Worker,
  UserBalance,
  Letter,
  ProjectPhase,
  BoqLineItem,
  SiteReport,
  PaymentMilestone,
  WorkerAttendance,
  Supplier,
} from '../types';
import toast from 'react-hot-toast';
import { useNotificationStore } from './useNotificationStore';
import { formatFirebaseError } from '../core/formatFirebaseError';
import { formatCurrencyDisplay } from '../core/utils-formatters';
import { writeAuditLog, type WriteAuditParams } from '../services/auditService';
import {
  deriveInvoiceStatus,
  sumInvoicePayments,
} from '../core/finance/invoicePayments';
import { EXPENSE_CLOSED_MESSAGE, isExpenseLocked } from '../core/finance/expenseLock';
import { existingRecordPhaseProblem, newRecordPhaseProblem, planPhaseAssignment, type PhaseAssignment } from '../core/finance/projectPhases';
import { approvalDecision, approvalFieldsForNew, approvalPatchOnEdit, type ApprovalActor } from '../core/finance/expenseApproval';
import { buildPrincipal, can } from '../core/access/principal';
import { useAuthStore } from './useAuthStore';
import { categoryLabelProblem, customCategoryId, findCategoryByLabel, registerCustomCategories, type CustomExpenseCategory } from '../core/expenseCategories';
import { SOURCES, mergeById, planFor, sortRecords, type DataKey } from '../core/access/dataPlan';
import type { Principal } from '../core/access/principal';

type StoreKey = Exclude<DataKey, 'fundTransactions'>;
const STORE_KEYS: readonly StoreKey[] = ['clients', 'invoices', 'payments', 'expenses', 'expenseInvoices', 'standaloneDebts', 'debtParties', 'workers', 'userBalances', 'letters', 'projectPhases', 'boqItems', 'siteReports', 'paymentMilestones', 'workerAttendance', 'suppliers', 'customCategories'];

const SERVICES: Record<StoreKey, { subscribe: (cb: (data: any[]) => void, c?: any[], onError?: (e: any) => void) => () => void }> = {
  clients: clientsService,
  invoices: invoicesService,
  payments: paymentsService,
  expenses: expensesService,
  expenseInvoices: expenseInvoicesService,
  standaloneDebts: standaloneDebtsService,
  debtParties: debtPartiesService,
  workers: workersService,
  userBalances: userBalancesService,
  letters: lettersService,
  projectPhases: projectPhasesService,
  boqItems: boqItemsService,
  siteReports: siteReportsService,
  paymentMilestones: paymentMilestonesService,
  workerAttendance: workerAttendanceService,
  suppliers: suppliersService,
  customCategories: customCategoriesService,
};

/** How long snapshots are gathered before the store is set once for all of them. */
export const SNAPSHOT_BATCH_MS = 30;

/** The signed-in person as the approval rules see them. */
const approvalActor = (): ApprovalActor => {
  const user = useAuthStore.getState().user;
  return {
    id: user?.id ?? '',
    name: user?.displayName || user?.email || 'مستخدم',
    canApprove: can(buildPrincipal(user), 'expenses.edit.all'),
  };
};

/** Approval fields are decided here, never by a form: a screen cannot hand itself an approved expense. */
const APPROVAL_KEYS = ['approvalStatus', 'reviewedBy', 'reviewedByName', 'reviewedAt', 'rejectionReason'] as const;
const withoutApproval = (data: Partial<Expense>): Partial<Expense> => {
  const rest = { ...data };
  for (const key of APPROVAL_KEYS) delete rest[key];
  return rest;
};

/** The phase rules hold for every screen, so the store checks them last: a stale or new screen cannot slip past them. */
const refusePhaseProblem = (problem: string | null) => {
  if (problem) throw new Error(problem);
};
const PHASE_HAS_RECORDS_MESSAGE = 'على المرحلة سجلات (مصروفات أو مدفوعات أو ديون أو عمال أو فواتير أو دفعات مجدولة). انقلها إلى مرحلة أخرى ثم احذف المرحلة.';

// Helper: toast + in-app activity feed + clearer Firebase error text
// `audit` lets an action say exactly what happened in the audit trail (which record, how much); without it the trail
// only carries the success message.
const handleAsync = async <T,>(
  operation: () => Promise<T>,
  successMessage: string,
  audit?: (result: T) => Partial<WriteAuditParams>
) => {
  try {
    const result = await operation();
    toast.success(successMessage);
    useNotificationStore.getState().push({ type: 'success', title: successMessage });
    void writeAuditLog({ summary: successMessage, ...audit?.(result) });
  } catch (error) {
    console.error(error);
    const msg = formatFirebaseError(error);
    toast.error(msg);
    useNotificationStore.getState().push({ type: 'error', title: msg });
    throw error;
  }
};

interface DataState {
  clients: Client[];
  invoices: Invoice[];
  payments: Payment[];
  expenses: Expense[];
  expenseInvoices: ExpenseInvoice[];
  standaloneDebts: StandaloneDebt[];
  debtParties: DebtParty[];
  workers: Worker[];
  userBalances: UserBalance[];
  letters: Letter[];
  projectPhases: ProjectPhase[];
  boqItems: BoqLineItem[];
  siteReports: SiteReport[];
  paymentMilestones: PaymentMilestone[];
  workerAttendance: WorkerAttendance[];
  suppliers: Supplier[];
  /** Expense categories added by the team (also registered in core/expenseCategories for every label lookup). */
  customCategories: CustomExpenseCategory[];
  isLoading: boolean;

  // Initialization
  /** Subscribes to exactly what this person may download (see core/access/dataPlan). Returns the unsubscribe. */
  initialize: (principal: Principal | null) => () => void;
  /** Forget everything held in memory (logout). */
  reset: () => void;

  // Actions
  addClient: (client: Client) => Promise<void>;
  updateClient: (id: string, data: Partial<Client>) => Promise<void>;
  deleteClient: (id: string) => Promise<void>;

  addInvoice: (invoice: Invoice) => Promise<void>;
  updateInvoice: (id: string, data: Partial<Invoice>) => Promise<void>;
  deleteInvoice: (id: string) => Promise<void>;

  addPayment: (payment: Payment) => Promise<void>;
  updatePayment: (id: string, data: Partial<Payment>) => Promise<void>;
  deletePayment: (id: string) => Promise<void>;
  
  addExpense: (expense: Expense) => Promise<void>;
  updateExpense: (id: string, data: Partial<Expense>) => Promise<void>;
  /** Approver only (the rules refuse anyone else). Locked expenses are skipped. */
  approveExpenses: (ids: string[]) => Promise<void>;
  /** Approver only. A rejection must say why. */
  rejectExpense: (id: string, reason: string) => Promise<void>;
  deleteExpense: (id: string) => Promise<void>;
  
  addExpenseInvoice: (invoice: ExpenseInvoice) => Promise<void>;
  updateExpenseInvoice: (id: string, data: Partial<ExpenseInvoice>) => Promise<void>;
  deleteExpenseInvoice: (id: string) => Promise<void>;
  createExpenseInvoiceBatch: (params: {
    clientId: string;
    expenseIds: string[];
    invoiceNumber: string;
    notes?: string;
    createdBy: string;
  }) => Promise<void>;

  addStandaloneDebt: (debt: StandaloneDebt) => Promise<void>;
  updateStandaloneDebt: (id: string, data: Partial<StandaloneDebt>) => Promise<void>;
  payStandaloneDebt: (id: string, payAmount: number) => Promise<void>;
  deleteStandaloneDebt: (id: string) => Promise<void>;

  addDebtParty: (party: DebtParty) => Promise<void>;
  updateDebtParty: (id: string, data: Partial<DebtParty>) => Promise<void>;
  deleteDebtParty: (id: string) => Promise<void>;

  addWorker: (worker: Worker) => Promise<void>;
  updateWorker: (id: string, data: Partial<Worker>, expectedUpdatedAt?: string) => Promise<void>;
  deleteWorker: (id: string) => Promise<void>;

  addUserBalance: (balance: UserBalance) => Promise<void>;
  updateUserBalance: (id: string, data: Partial<UserBalance>) => Promise<void>;
  deleteUserBalance: (id: string) => Promise<void>;

  addLetter: (letter: Letter) => Promise<void>;
  updateLetter: (id: string, data: Partial<Letter>) => Promise<void>;
  deleteLetter: (id: string) => Promise<void>;

  addProjectPhase: (phase: ProjectPhase) => Promise<void>;
  updateProjectPhase: (id: string, data: Partial<ProjectPhase>) => Promise<void>;
  /** Refused while the phase still holds records: they are moved first, so no amount is left pointing at nothing. */
  deleteProjectPhase: (id: string) => Promise<void>;
  /** Closes a phase: its records are frozen until it is opened again. `closedAt` is a day (YYYY-MM-DD). */
  closeProjectPhase: (id: string, closing: { closedAt: string; note?: string }) => Promise<void>;
  reopenProjectPhase: (id: string) => Promise<void>;
  /**
   * Moves records onto phases (or out of them with `phaseId: null`), many at once. Nothing is written when one of
   * them may not move. `undo` puts back what was just moved.
   */
  assignPhase: (changes: PhaseAssignment[], options?: { undo?: boolean }) => Promise<void>;

  addBoqItem: (item: BoqLineItem) => Promise<void>;
  updateBoqItem: (id: string, data: Partial<BoqLineItem>) => Promise<void>;
  deleteBoqItem: (id: string) => Promise<void>;

  addPaymentMilestone: (milestone: PaymentMilestone) => Promise<void>;
  /** Several instalments in one go (the "split the contract" shortcut). */
  addPaymentMilestones: (milestones: PaymentMilestone[]) => Promise<void>;
  updatePaymentMilestone: (id: string, data: Partial<PaymentMilestone>) => Promise<void>;
  deletePaymentMilestone: (id: string) => Promise<void>;

  /** One record per worker per day (the id is fixed), so marking a day again changes it. Quiet: no toast per tap. */
  markAttendance: (record: WorkerAttendance) => Promise<void>;
  clearAttendance: (id: string) => Promise<void>;

  addSupplier: (supplier: Supplier) => Promise<void>;
  updateSupplier: (id: string, data: Partial<Supplier>) => Promise<void>;
  deleteSupplier: (id: string) => Promise<void>;

  /**
   * Adds an expense category to the database from inside the expense form and returns its id. A name that already
   * exists (built in, legacy or added before) gives that category back and writes nothing.
   */
  addCustomCategory: (label: string) => Promise<string>;

  addSiteReport: (report: SiteReport) => Promise<void>;
  updateSiteReport: (id: string, data: Partial<SiteReport>) => Promise<void>;
  deleteSiteReport: (id: string) => Promise<void>;
}

async function syncInvoiceStatusFromPayments(
  invoiceId: string,
  getState: () => DataState
): Promise<void> {
  if (!invoiceId) return;
  const { invoices, payments } = getState();
  const invoice = invoices.find((i) => i.id === invoiceId);
  if (!invoice) return;

  const paid = sumInvoicePayments(payments, invoiceId);
  const nextStatus = deriveInvoiceStatus(invoice, paid);
  if (nextStatus === invoice.status) return;

  await invoicesService.update(invoiceId, {
    status: nextStatus,
    updatedAt: new Date().toISOString(),
  });
}

export const useDataStore = create<DataState>((set, get) => ({
  clients: [],
  invoices: [],
  payments: [],
  expenses: [],
  expenseInvoices: [],
  standaloneDebts: [],
  debtParties: [],
  workers: [],
  userBalances: [],
  letters: [],
  projectPhases: [],
  boqItems: [],
  siteReports: [],
  paymentMilestones: [],
  workerAttendance: [],
  suppliers: [],
  customCategories: [],
  isLoading: true,

  reset: () => {
    registerCustomCategories([]);
    set({
      clients: [], invoices: [], payments: [], expenses: [], expenseInvoices: [], standaloneDebts: [],
      debtParties: [], workers: [], userBalances: [], letters: [], projectPhases: [], boqItems: [],
      siteReports: [], paymentMilestones: [], workerAttendance: [], suppliers: [], customCategories: [], isLoading: true,
    });
  },

  initialize: (principal) => {
    const plan = planFor(principal);
    const planned = STORE_KEYS.filter((key) => plan[key].length > 0);
    const initial: Partial<Record<StoreKey, any[]>> = {};
    for (const key of STORE_KEYS) initial[key] = [];
    set({ ...initial, isLoading: planned.length > 0 } as Partial<DataState>);

    // Snapshots of the fourteen collections arrive one after another, often within a few milliseconds of each other
    // (the first answers come together). Setting the store for each one re-renders every screen that reads it
    // fourteen times in a row; the patches are collected and applied together instead, and «loading» ends in the
    // same patch as the last data, so a screen never shows an empty list between the two.
    let patch: Partial<DataState> = {};
    let flushTimer: ReturnType<typeof setTimeout> | null = null;
    const flush = () => {
      flushTimer = null;
      const next = patch;
      patch = {};
      if (Object.keys(next).length > 0) set(next);
    };
    const queue = (next: Partial<DataState>) => {
      Object.assign(patch, next);
      if (flushTimer === null) flushTimer = setTimeout(flush, SNAPSHOT_BATCH_MS);
    };

    // Every query of every planned data set must report once before we stop showing "loading".
    const pending = new Set<string>(planned.flatMap((key) => plan[key].map((_, i) => `${key}:${i}`)));
    const settle = (id: string) => {
      pending.delete(id);
      if (pending.size === 0) queue({ isLoading: false });
    };

    const unsubs: Array<() => void> = [];
    for (const key of planned) {
      const queries = plan[key];
      const parts: any[][] = queries.map(() => []);
      queries.forEach((spec, i) => {
        const id = `${key}:${i}`;
        unsubs.push(
          SERVICES[key].subscribe(
            (rows) => {
              parts[i] = rows;
              const merged = sortRecords(mergeById(parts), SOURCES[key].sort);
              if (key === 'customCategories') {
                // The label lookup is filled before anything is drawn from it; rows already on screen are redrawn.
                registerCustomCategories(merged);
                if (get().expenses.length > 0) queue({ expenses: [...get().expenses] });
              }
              queue({ [key]: merged } as Partial<DataState>);
              settle(id);
            },
            toConstraints(spec),
            (error) => {
              // Refused by the rules or offline: keep what we have and stop waiting on this query.
              console.warn(`[data] ${key} subscription failed:`, error?.code || error?.message);
              settle(id);
            },
          ),
        );
      });
    }

    // Timeout fallback: if data doesn't load in 8s, stop showing loading
    const timeout = setTimeout(() => queue({ isLoading: false }), 8000);
    return () => {
      clearTimeout(timeout);
      if (flushTimer !== null) clearTimeout(flushTimer);
      unsubs.forEach((u) => u());
    };
  },

  // Client Actions
  addClient: async (client) => {
    await handleAsync(() => clientsService.add(client), 'تم إضافة العميل بنجاح');
  },
  updateClient: async (id, data) => {
    await handleAsync(() => clientsService.update(id, data), 'تم تحديث بيانات العميل');
  },
  deleteClient: async (id) => {
    await handleAsync(async () => {
      const state = get();

      const relatedExpenses = state.expenses.filter((i) => i.clientId === id);
      const relatedInvoices = state.invoices.filter((i) => i.clientId === id);
      const relatedInvoiceIds = new Set(relatedInvoices.map((invoice) => invoice.id));
      const relatedPayments = state.payments.filter((payment) => payment.clientId === id || relatedInvoiceIds.has(payment.invoiceId));
      const relatedDebts = state.standaloneDebts.filter((i) => i.clientId === id);
      const relatedWorkers = state.workers.filter((i) => i.clientId === id);
      const relatedBalances = state.userBalances.filter((i) => i.clientId === id);
      const relatedPhases = state.projectPhases.filter((i) => i.clientId === id);
      const relatedBoq = state.boqItems.filter((i) => i.clientId === id);
      const relatedMilestones = state.paymentMilestones.filter((i) => i.clientId === id);
      const relatedAttendance = state.workerAttendance.filter((i) => i.clientId === id);
      const relatedSiteReports = state.siteReports.filter((i) => i.clientId === id);
      const relatedLetters = state.letters.filter((i) => i.clientId === id);
      const relatedExpenseInvoices = state.expenseInvoices.filter((i) => i.clientId === id);
      const relatedDebtParties = state.debtParties.filter((i) => i.clientId === id);

      await Promise.all([
        ...relatedExpenses.map(async (item) => {
          void deleteStorageFileByUrl(item.attachmentUrl);
          await expensesService.delete(item.id);
        }),
        ...relatedPayments.map((item) => paymentsService.delete(item.id)),
        ...relatedInvoices.map((item) => invoicesService.delete(item.id)),
        ...relatedDebts.map((item) => standaloneDebtsService.delete(item.id)),
        ...relatedWorkers.map((item) => workersService.delete(item.id)),
        ...relatedBalances.map((item) => userBalancesService.delete(item.id)),
        ...relatedPhases.map((item) => projectPhasesService.delete(item.id)),
        ...relatedBoq.map((item) => boqItemsService.delete(item.id)),
        ...relatedMilestones.map((item) => paymentMilestonesService.delete(item.id)),
        ...relatedAttendance.map((item) => workerAttendanceService.delete(item.id)),
        ...relatedSiteReports.map((item) => siteReportsService.delete(item.id)),
        ...relatedLetters.map((item) => lettersService.delete(item.id)),
        ...relatedExpenseInvoices.map((item) => expenseInvoicesService.delete(item.id)),
        ...relatedDebtParties.map((item) => debtPartiesService.delete(item.id)),
      ]);

      // Fund transactions linked to client (if any)
      try {
        const fundTxs = await boundOnline(globalFundTransactionsService.getAll(), 5000, SLOW_NETWORK_MESSAGE);
        const relatedFund = fundTxs.filter((t) => t.clientId === id);
        await Promise.all(relatedFund.map((t) => globalFundTransactionsService.delete(t.id)));
      } catch {
        /* fund collection may be empty */
      }

      await clientsService.delete(id);
    }, 'تم حذف العميل وجميع بياناته نهائياً من النظام');
  },

  // Invoice Actions
  addInvoice: async (invoice) => {
    await handleAsync(() => invoicesService.add(invoice), 'تم إنشاء الفاتورة بنجاح');
  },
  updateInvoice: async (id, data) => {
    await handleAsync(() => invoicesService.update(id, data), 'تم تحديث الفاتورة');
  },
  deleteInvoice: async (id) => {
    await handleAsync(async () => {
      const relatedPayments = get().payments.filter((p) => p.invoiceId === id);
      for (const p of relatedPayments) refusePhaseProblem(existingRecordPhaseProblem(p, get().projectPhases));
      await Promise.all(relatedPayments.map((p) => paymentsService.delete(p.id)));
      await invoicesService.delete(id);
    }, 'تم حذف الفاتورة ومدفوعاتها نهائياً');
  },

  // Payment Actions
  addPayment: async (payment) => {
    await handleAsync(async () => {
      refusePhaseProblem(newRecordPhaseProblem(payment, get().projectPhases));
      await paymentsService.add(payment);
      const { invoices, payments } = get();
      const invoice = invoices.find((i) => i.id === payment.invoiceId);
      if (!invoice) return;
      const inStore = payments.some((p) => p.id === payment.id);
      const paid = sumInvoicePayments(
        inStore ? payments : [...payments, payment],
        payment.invoiceId
      );
      const nextStatus = deriveInvoiceStatus(invoice, paid);
      if (nextStatus !== invoice.status) {
        await invoicesService.update(payment.invoiceId, {
          status: nextStatus,
          updatedAt: new Date().toISOString(),
        });
      }
    }, 'تم تسجيل الدفعة بنجاح');
  },
  updatePayment: async (id, data) => {
    await handleAsync(async () => {
      const prev = get().payments.find((p) => p.id === id);
      refusePhaseProblem(existingRecordPhaseProblem(prev, get().projectPhases, data));
      await paymentsService.update(id, { ...data, updatedAt: new Date().toISOString() });
      const ids = new Set([prev?.invoiceId, data.invoiceId].filter(Boolean) as string[]);
      for (const invoiceId of ids) {
        await syncInvoiceStatusFromPayments(invoiceId, get);
      }
    }, 'تم تحديث الدفعة');
  },
  deletePayment: async (id) => {
    await handleAsync(async () => {
      const prev = get().payments.find((p) => p.id === id);
      refusePhaseProblem(existingRecordPhaseProblem(prev, get().projectPhases));
      await paymentsService.delete(id);
      if (prev?.invoiceId) {
        const remaining = get().payments.filter((p) => p.id !== id);
        const invoice = get().invoices.find((i) => i.id === prev.invoiceId);
        if (invoice) {
          const paid = sumInvoicePayments(remaining, prev.invoiceId);
          const nextStatus = deriveInvoiceStatus(invoice, paid);
          if (nextStatus !== invoice.status) {
            await invoicesService.update(prev.invoiceId, {
              status: nextStatus,
              updatedAt: new Date().toISOString(),
            });
          }
        }
      }
    }, 'تم حذف الدفعة');
  },

  // Expense Actions
  addExpense: async (expense) => {
    // The same operation id always gets the same approval fields, so a retry rewrites the same record.
    const stamped: Expense = { ...withoutApproval(expense), ...approvalFieldsForNew(approvalActor(), expense.createdAt) } as Expense;
    await handleAsync(async () => {
      refusePhaseProblem(newRecordPhaseProblem(stamped, get().projectPhases));
      await expensesService.add(stamped);
    }, 'تم تسجيل المصروف بنجاح');
  },
  updateExpense: async (id, data) => {
    await handleAsync(async () => {
      const existing = get().expenses.find((e) => e.id === id);
      if (isExpenseLocked(existing)) throw new Error(EXPENSE_CLOSED_MESSAGE);
      refusePhaseProblem(existingRecordPhaseProblem(existing, get().projectPhases, data));
      // A change by anyone who cannot approve sends an approved or rejected expense back to review.
      const sendBack = existing ? approvalPatchOnEdit(existing, approvalActor()) : {};
      await expensesService.update(id, { ...withoutApproval(data), ...sendBack });
    }, 'تم تحديث المصروف');
  },
  approveExpenses: async (ids) => {
    const wanted = get().expenses.filter((e) => ids.includes(e.id));
    const targets = wanted.filter((e) => !isExpenseLocked(e));
    // Never a silent no-op: a press that cannot do anything says why.
    if (targets.length === 0) {
      const reason = wanted.length === 0 ? 'لم يُعثر على المصروف. حدّث الصفحة ثم حاول مجدداً.' : EXPENSE_CLOSED_MESSAGE;
      toast.error(reason);
      throw new Error(reason);
    }
    const message = targets.length === 1 ? `تم اعتماد المصروف «${targets[0].description}»` : `تم اعتماد ${targets.length} مصروفاً`;
    await handleAsync(async () => {
      const now = new Date().toISOString();
      const decision = approvalDecision('approved', approvalActor(), now);
      await expensesService.updateMany(targets.map((e) => e.id), { ...decision, updatedAt: now });
    }, message);
  },
  rejectExpense: async (id, reason) => {
    const target = get().expenses.find((e) => e.id === id);
    // Every refusal says why (a press that does nothing is the worst answer), then the caller keeps its form open.
    const refuse = (message: string): never => {
      toast.error(message);
      throw new Error(message);
    };
    if (!target) refuse('لم يُعثر على المصروف. حدّث الصفحة ثم حاول مجدداً.');
    if (isExpenseLocked(target)) refuse(EXPENSE_CLOSED_MESSAGE);
    const now = new Date().toISOString();
    let decision: Partial<Expense>;
    try {
      decision = approvalDecision('rejected', approvalActor(), now, reason);
    } catch (error) {
      return refuse(error instanceof Error ? error.message : 'تعذّر رفض المصروف');
    }
    await handleAsync(() => expensesService.update(id, { ...decision, updatedAt: now }), `تم رفض المصروف «${target!.description}»`);
  },
  deleteExpense: async (id) => {
    await handleAsync(async () => {
      const exp = get().expenses.find((e) => e.id === id);
      if (isExpenseLocked(exp)) throw new Error(EXPENSE_CLOSED_MESSAGE);
      refusePhaseProblem(existingRecordPhaseProblem(exp, get().projectPhases));
      // An old attachment is removed in the background: it must not hold the delete up (and it never fails the delete).
      void deleteStorageFileByUrl(exp?.attachmentUrl);
      await expensesService.delete(id);
    }, 'تم حذف المصروف نهائياً');
  },

  // Expense Invoice Actions
  addExpenseInvoice: async (invoice) => {
    await handleAsync(() => expenseInvoicesService.add(invoice), 'تم إنشاء فاتورة المصروفات');
  },
  updateExpenseInvoice: async (id, data) => {
    await handleAsync(() => expenseInvoicesService.update(id, data), 'تم تحديث فاتورة المصروفات');
  },
  deleteExpenseInvoice: async (id) => {
    await handleAsync(() => boundOnline(deleteExpenseInvoiceAtomic(db, id), 15000, SLOW_NETWORK_MESSAGE), 'تم حذف فاتورة المصروفات وإعادة فتح مصروفاتها');
  },
  createExpenseInvoiceBatch: async ({ clientId, expenseIds, invoiceNumber, notes, createdBy }) => {
    await handleAsync(() => boundOnline(createExpenseInvoiceAtomic(db, {
      id: crypto.randomUUID(), clientId, expenseIds, invoiceNumber, notes, createdBy,
    }), 15000, SLOW_NETWORK_MESSAGE), 'تم إنشاء فاتورة المصروفات المجمعة');
  },

  // Standalone Debt Actions
  addStandaloneDebt: async (debt) => {
    await handleAsync(async () => {
      refusePhaseProblem(newRecordPhaseProblem(debt, get().projectPhases));
      await standaloneDebtsService.add(debt);
    }, 'تم تسجيل الدين بنجاح');
  },
  updateStandaloneDebt: async (id, data) => {
    await handleAsync(async () => {
      const existing = get().standaloneDebts.find((d) => d.id === id);
      refusePhaseProblem(existingRecordPhaseProblem(existing, get().projectPhases, data));
      await standaloneDebtsService.update(id, data);
    }, 'تم تحديث الدين');
  },
  // The payment is added to the debt the server holds right now (one transaction), so a stale screen or two people
  // paying at once can never lose a payment or push the debt past its amount. A debt outlives its phase: it is paid
  // off after the phase is closed too.
  payStandaloneDebt: async (id, payAmount: number) => {
    await handleAsync(
      () => boundOnline(payDebtAtomic(db, id, payAmount), 15000, SLOW_NETWORK_MESSAGE),
      'تم تسجيل السداد',
      // The trail says which debt, how much was paid and what is left (not just «payment recorded»).
      (r) => ({
        action: 'pay',
        entity: 'debt',
        entityId: id,
        clientId: r.clientId,
        summary: `تسديد دين ${r.partyName}: ${formatCurrencyDisplay(r.applied)}`,
        details: `المسدد الآن ${formatCurrencyDisplay(r.applied)} · إجمالي المسدد ${formatCurrencyDisplay(r.paidAmount)} · المتبقي ${formatCurrencyDisplay(r.remainingAmount)}`,
      })
    );
  },
  deleteStandaloneDebt: async (id) => {
    await handleAsync(async () => {
      refusePhaseProblem(existingRecordPhaseProblem(get().standaloneDebts.find((d) => d.id === id), get().projectPhases));
      await standaloneDebtsService.delete(id);
    }, 'تم حذف الدين');
  },

  // Debt Party Actions
  addDebtParty: async (party) => {
    await handleAsync(() => debtPartiesService.add(party), 'تم إضافة الطرف بنجاح');
  },
  updateDebtParty: async (id, data) => {
    await handleAsync(() => debtPartiesService.update(id, data), 'تم تحديث بيانات الطرف');
  },
  deleteDebtParty: async (id) => {
    await handleAsync(() => debtPartiesService.delete(id), 'تم حذف الطرف');
  },

  // Worker Actions
  addWorker: async (worker) => {
    await handleAsync(() => workersService.add(worker), 'تم إضافة العامل بنجاح');
  },
  updateWorker: async (id, data, expectedUpdatedAt) => {
    await handleAsync(() => expectedUpdatedAt !== undefined
      ? workersService.updateIfUnchanged(id, data, expectedUpdatedAt)
      : workersService.update(id, data), 'تم تحديث بيانات العامل');
  },
  deleteWorker: async (id) => {
    await handleAsync(() => workersService.delete(id), 'تم حذف العامل');
  },

  // User Balance Actions
  addUserBalance: async (balance) => {
    await handleAsync(() => userBalancesService.add(balance), 'تم إضافة الرصيد للمستخدم بنجاح');
  },
  updateUserBalance: async (id, data) => {
    await handleAsync(() => userBalancesService.update(id, data), 'تم تحديث الرصيد بنجاح');
  },
  deleteUserBalance: async (id) => {
    await handleAsync(() => userBalancesService.delete(id), 'تم حذف الرصيد');
  },

  // Letter Actions
  addLetter: async (letter) => {
    await handleAsync(() => lettersService.add(letter), '');
  },
  updateLetter: async (id, data) => {
    await handleAsync(() => lettersService.update(id, data), '');
  },
  deleteLetter: async (id) => {
    await handleAsync(() => lettersService.delete(id), '');
  },

  addProjectPhase: async (phase) => {
    await handleAsync(() => projectPhasesService.add(phase), 'تم إضافة المرحلة', () => ({
      action: 'create', entity: 'phase', entityId: phase.id, clientId: phase.clientId, summary: `إضافة مرحلة «${phase.name}»`,
    }));
  },
  updateProjectPhase: async (id, data) => {
    const phase = get().projectPhases.find((p) => p.id === id);
    await handleAsync(() => projectPhasesService.update(id, data), 'تم تحديث المرحلة', () => ({
      action: 'update', entity: 'phase', entityId: id, clientId: phase?.clientId, summary: `تعديل مرحلة «${data.name ?? phase?.name ?? ''}»`,
    }));
  },
  deleteProjectPhase: async (id) => {
    const phase = get().projectPhases.find((p) => p.id === id);
    await handleAsync(async () => {
      const { expenses, payments, standaloneDebts, workers, invoices, paymentMilestones, boqItems, siteReports } = get();
      const inPhase = (list: readonly { phaseId?: string }[]) => list.some((r) => r.phaseId === id);
      if ([expenses, payments, standaloneDebts, workers, invoices, paymentMilestones].some(inPhase)) throw new Error(PHASE_HAS_RECORDS_MESSAGE);
      const idsIn = (list: readonly { id: string; phaseId?: string }[]) => list.filter((r) => r.phaseId === id).map((r) => r.id);
      await boundOnline(
        deletePhaseAtomic(db, id, { boq_items: idsIn(boqItems), site_reports: idsIn(siteReports) }),
        15000,
        SLOW_NETWORK_MESSAGE,
      );
    }, 'تم حذف المرحلة', () => ({
      action: 'delete', entity: 'phase', entityId: id, clientId: phase?.clientId, summary: `حذف مرحلة «${phase?.name ?? ''}»`,
    }));
  },
  closeProjectPhase: async (id, { closedAt, note }) => {
    await handleAsync(
      () => boundOnline(closePhaseAtomic(db, id, { closedAt, note, closedBy: approvalActor().name }), 15000, SLOW_NETWORK_MESSAGE),
      'أُغلقت المرحلة',
      (r) => ({ action: 'update', entity: 'phase', entityId: id, clientId: r.clientId, summary: `إغلاق مرحلة «${r.name}»`, details: [`تاريخ الإغلاق ${closedAt}`, note?.trim()].filter(Boolean).join(' · ') }),
    );
  },
  reopenProjectPhase: async (id) => {
    await handleAsync(
      () => boundOnline(reopenPhaseAtomic(db, id), 15000, SLOW_NETWORK_MESSAGE),
      'أُعيد فتح المرحلة',
      (r) => ({ action: 'update', entity: 'phase', entityId: id, clientId: r.clientId, summary: `إعادة فتح مرحلة «${r.name}»` }),
    );
  },
  assignPhase: async (changes, options) => {
    const { expenses, payments, standaloneDebts, workers, invoices, projectPhases } = get();
    const plan = planPhaseAssignment(
      changes,
      { expenses, payments, debts: standaloneDebts, workers, invoices, phases: projectPhases },
      options,
    );
    if (plan.problem) {
      toast.error(plan.problem);
      throw new Error(plan.problem);
    }
    if (plan.count === 0) return;
    const names = [...new Set(plan.batches.map((b) => projectPhases.find((p) => p.id === b.phaseId)?.name ?? 'بدون مرحلة'))];
    const target = names.length === 1 ? `«${names[0]}»` : 'مراحلها';
    // Every record moved belongs to one client (its own profile), so the first says whose it is.
    const first = plan.batches[0];
    const lists = { expense: expenses, payment: payments, debt: standaloneDebts, worker: workers, invoice: invoices };
    const clientId = (lists[first.kind] as readonly { id: string; clientId?: string }[]).find((r) => r.id === first.ids[0])?.clientId;
    const services = {
      expense: expensesService,
      payment: paymentsService,
      debt: standaloneDebtsService,
      worker: workersService,
      invoice: invoicesService,
    };
    await handleAsync(async () => {
      const now = new Date().toISOString();
      let done = 0;
      for (const batch of plan.batches) {
        const service = services[batch.kind];
        try {
          // One Firestore batch at a time, so the count of what was saved is exact if a later one fails.
          for (let from = 0; from < batch.ids.length; from += 400) {
            const ids = batch.ids.slice(from, from + 400);
            // null, not undefined: Firestore strips undefined, and the rules read null as no phase.
            await service.updateMany(ids, { phaseId: batch.phaseId as string, updatedAt: now });
            done += ids.length;
          }
        } catch (error) {
          const reason = batch.locked ? `تعذّر نقل المصروفات المغلقة ضمن فاتورة: ${formatFirebaseError(error)}` : formatFirebaseError(error);
          // What was saved stays saved, so the message must say how much that is.
          throw new Error(done > 0 ? `نُقل ${done} من ${plan.count}. ${reason}` : reason);
        }
      }
    }, options?.undo ? 'تم التراجع عن النقل' : `نُقلت السجلات (${plan.count}) إلى ${target}`, () => ({
      action: 'update', entity: 'phase', clientId, summary: options?.undo ? `تراجع عن نقل ${plan.count} من السجلات` : `نقل ${plan.count} من السجلات إلى ${target}`,
    }));
  },

  addBoqItem: async (item) => {
    await handleAsync(() => boqItemsService.add(item), 'تم إضافة البند');
  },
  updateBoqItem: async (id, data) => {
    await handleAsync(() => boqItemsService.update(id, data), 'تم تحديث البند');
  },
  deleteBoqItem: async (id) => {
    await handleAsync(() => boqItemsService.delete(id), 'تم حذف البند');
  },

  addPaymentMilestone: async (milestone) => {
    await handleAsync(() => paymentMilestonesService.add(milestone), 'تمت إضافة الدفعة إلى الجدول');
  },
  addPaymentMilestones: async (milestones) => {
    await handleAsync(
      () => Promise.all(milestones.map((m) => paymentMilestonesService.add(m))),
      `تم إنشاء جدول من ${milestones.length} دفعات`,
    );
  },
  updatePaymentMilestone: async (id, data) => {
    await handleAsync(() => paymentMilestonesService.update(id, data), 'تم تحديث الدفعة');
  },
  deletePaymentMilestone: async (id) => {
    await handleAsync(() => paymentMilestonesService.delete(id), 'تم حذف الدفعة من الجدول');
  },

  // Marking the day is one tap per worker, so a toast and a notification for each would bury the screen.
  markAttendance: async (record) => {
    try {
      await workerAttendanceService.add(record);
    } catch (error) {
      toast.error(formatFirebaseError(error));
      throw error;
    }
  },
  addSupplier: async (supplier) => {
    await handleAsync(() => suppliersService.add(supplier), 'تمت إضافة المورّد');
  },
  updateSupplier: async (id, data) => {
    await handleAsync(() => suppliersService.update(id, data), 'تم تحديث المورّد');
  },
  deleteSupplier: async (id) => {
    await handleAsync(() => suppliersService.delete(id), 'تم حذف المورّد');
  },

  clearAttendance: async (id) => {
    try {
      await workerAttendanceService.delete(id);
    } catch (error) {
      toast.error(formatFirebaseError(error));
      throw error;
    }
  },

  addCustomCategory: async (rawLabel) => {
    const problem = categoryLabelProblem(rawLabel);
    if (problem) {
      toast.error(problem);
      throw new Error(problem);
    }
    const label = rawLabel.trim().replace(/\s+/g, ' ');
    const existing = findCategoryByLabel(label);
    if (existing) {
      toast.success(`الفئة «${existing.label}» موجودة، تم اختيارها`);
      return existing.id;
    }
    const user = useAuthStore.getState().user;
    const id = customCategoryId(label);
    const record: CustomExpenseCategory = { id, label, createdAt: new Date().toISOString(), createdBy: user?.id };
    try {
      await customCategoriesService.add(record);
      toast.success(`تمت إضافة الفئة «${label}»`);
      void writeAuditLog({ summary: `إضافة فئة مصروفات: ${label}` });
    } catch (error) {
      // Someone added the same name a moment ago (the id follows from the name): the category is there, use it.
      const there = await customCategoriesService.getById(id).catch(() => null);
      if (!there) {
        toast.error(formatFirebaseError(error));
        throw error;
      }
    }
    // Shown and usable at once, before the snapshot of the database comes back.
    registerCustomCategories([...get().customCategories.filter((c) => c.id !== id), record]);
    set({ customCategories: [...get().customCategories.filter((c) => c.id !== id), record] });
    return id;
  },

  addSiteReport: async (report) => {
    await handleAsync(() => siteReportsService.add(report), 'تم تسجيل تقرير الموقع');
  },
  updateSiteReport: async (id, data) => {
    await handleAsync(() => siteReportsService.update(id, data), 'تم تحديث تقرير الموقع');
  },
  deleteSiteReport: async (id) => {
    await handleAsync(() => siteReportsService.delete(id), 'تم حذف تقرير الموقع');
  },
}));

/**
 * Reads only the named parts of the data store. A screen that takes the whole store re-renders whenever ANY
 * collection changes (a new letter redraws the home page); this one re-renders only when one of the parts it
 * asked for changes. Actions are stable, so asking for them costs nothing.
 */
export function useDataSlice<K extends keyof DataState>(...keys: K[]): Pick<DataState, K> {
  return useDataStore(
    useShallow((state) => {
      const slice = {} as Pick<DataState, K>;
      for (const key of keys) slice[key] = state[key];
      return slice;
    }),
  );
}
