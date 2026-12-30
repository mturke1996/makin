import dayjs from 'dayjs';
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
  changeDebtExpenseAtomic,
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
import { formatCurrencyDisplay, formatDate } from '../core/utils-formatters';
import { writeAuditLog } from '../services/auditService';
import { countsText, describeAudit, diffChanges, namesFrom, recordLines, type AuditNames, type AuditNote, type DescribeInput } from '../core/audit/describeAudit';
import {
  deriveInvoiceStatus,
  sumInvoicePayments,
} from '../core/finance/invoicePayments';
import { subtractMoney, sumMoney, toMilli } from '../core/finance/money';
import { DEBT_CHANGE_NOT_ALLOWED, debtBelowExpensesMessage, debtExpenseClientId, spentOnDebt } from '../core/finance/debtPayment';
import { EXPENSE_CLOSED_MESSAGE, isExpenseLocked } from '../core/finance/expenseLock';
import { existingRecordPhaseProblem, newRecordPhaseProblem, phaseOf, planPhaseAssignment, type PhaseAssignment } from '../core/finance/projectPhases';
import { approvalDecision, approvalFieldsForNew, approvalPatchOnEdit, approvalPhrase, type ApprovalActor } from '../core/finance/expenseApproval';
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
// `audit` is what the audit trail keeps: which record, whose, how much, and each field before and after. It is worked
// out BEFORE the write, while the store still holds the record as it was (a function is for what only the result tells).
const handleAsync = async <T,>(
  operation: () => Promise<T>,
  said: string | ((result: T) => string),
  audit: AuditNote | ((result: T) => AuditNote)
) => {
  try {
    const result = await operation();
    const successMessage = typeof said === 'function' ? said(result) : said;
    toast.success(successMessage);
    useNotificationStore.getState().push({ type: 'success', title: successMessage });
    void writeAuditLog({ summary: successMessage, ...(typeof audit === 'function' ? audit(result) : audit) });
  } catch (error) {
    console.error(error);
    const msg = formatFirebaseError(error);
    toast.error(msg);
    useNotificationStore.getState().push({ type: 'error', title: msg });
    throw error;
  }
};

type Note = (input: Omit<DescribeInput, 'names'>) => AuditNote;

/** What the person paying a debt chose. The project and the phase count only when the debt names none. */
export interface DebtPayOptions {
  /** One per operation: a repeat after a lost answer pays nothing twice. */
  operationId?: string;
  createdAt?: string;
  date?: string;
  clientId?: string;
  phaseId?: string;
}

/** The expense of a debt payment never changes its amount, or goes, without its debt. */
const changeDebtExpense = (id: string, patch: Partial<Expense> | null) => {
  if (!can(buildPrincipal(useAuthStore.getState().user), 'debts.manage')) throw new Error(DEBT_CHANGE_NOT_ALLOWED);
  return boundOnline(changeDebtExpenseAtomic(db, id, patch), 15000, SLOW_NETWORK_MESSAGE);
};

const withDebtNote = (trail: AuditNote, debt: Awaited<ReturnType<typeof changeDebtExpense>>): AuditNote =>
  debt
    ? { ...trail, details: `تسديد دين «${debt.partyName}»: المسدد منه الآن ${formatCurrencyDisplay(debt.paidAmount)} والمتبقي ${formatCurrencyDisplay(debt.remainingAmount)}` }
    : trail;

/** What a record that moved between phases can be called by, whichever kind it is. */
interface MovedRecord {
  id: string; phaseId?: string; description?: string; partyName?: string; name?: string; invoiceNumber?: string; paymentDate?: string;
  amount?: number; totalAmount?: number; total?: number;
}

/** One expense approved reads like any other operation; a pile approved together lists what it held and its total. */
function approvalNote(note: Note, targets: readonly Expense[], names: AuditNames): AuditNote {
  if (targets.length === 1) return note({ kind: 'expense', action: 'approve', before: targets[0], after: { approvalStatus: 'approved' } });
  const clients = [...new Set(targets.map((e) => e.clientId))];
  return {
    action: 'approve', entity: 'expense', summary: approvalPhrase(targets.length),
    clientId: clients.length === 1 ? clients[0] : undefined, clientName: clients.length === 1 ? names.client(clients[0]) : undefined,
    amount: sumMoney(targets.map((e) => e.amount)),
    ...recordLines(targets.map((e) => ({ label: e.createdBy ? `${e.description} (سجّله ${e.createdBy})` : e.description, amount: e.amount }))),
  };
}

/** Archiving and finishing a worker are edits of one field each; the trail calls them by what they mean. */
function workerNote(note: Note, id: string, before: Worker | undefined, data: Partial<Worker>): AuditNote {
  const revision = data.agreementHistory?.[data.agreementHistory.length - 1];
  const reason = revision?.kind === 'revised' ? revision.reason?.trim() : undefined;
  const base = note({ kind: 'worker', action: 'update', id, before, after: data, details: reason ? `سبب تعديل الاتفاق: ${reason}` : undefined });
  const said =
    data.archivedAt ? 'أرشفة عامل'
      : data.archivedAt === '' && before?.archivedAt ? 'إعادة عامل من الأرشيف'
        : data.status === 'completed' && before && before.status !== 'completed' ? 'إنهاء عمل'
          : data.status === 'active' && before?.status === 'completed' ? 'إعادة تفعيل عامل' : undefined;
  return said ? { ...base, summary: before ? `${said} «${before.name}»` : said } : base;
}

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
  payStandaloneDebt: (id: string, payAmount: number, options?: DebtPayOptions) => Promise<void>;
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

export const useDataStore = create<DataState>((set, get) => {
  /** Names of the records an audited record points at, as this device knows them now. */
  const names = namesFrom(get);
  const note = (input: Omit<DescribeInput, 'names'>): AuditNote => describeAudit({ ...input, names });
  const byId = <R extends { id: string }>(list: readonly R[], id: string): R | undefined => list.find((r) => r.id === id);

  return {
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
    await handleAsync(() => clientsService.add(client), 'تم إضافة العميل بنجاح', note({ kind: 'client', action: 'create', after: client }));
  },
  updateClient: async (id, data) => {
    await handleAsync(() => clientsService.update(id, data), 'تم تحديث بيانات العميل', note({ kind: 'client', action: 'update', id, before: byId(get().clients, id), after: data }));
  },
  deleteClient: async (id) => {
    const held = get();
    const ofClient = (list: readonly { clientId?: string }[]) => list.filter((r) => r.clientId === id).length;
    const went = countsText([
      ['المصروفات', ofClient(held.expenses)], ['المدفوعات', ofClient(held.payments)], ['الفواتير', ofClient(held.invoices)],
      ['الديون', ofClient(held.standaloneDebts)], ['العمال', ofClient(held.workers)], ['العهد', ofClient(held.userBalances)],
      ['المراحل', ofClient(held.projectPhases)], ['بنود الكميات', ofClient(held.boqItems)], ['الدفعات المجدولة', ofClient(held.paymentMilestones)],
      ['تقارير الموقع', ofClient(held.siteReports)], ['الرسائل', ofClient(held.letters)], ['فواتير المصروفات', ofClient(held.expenseInvoices)],
    ]);
    const trail = note({
      kind: 'client', action: 'delete', id, before: byId(held.clients, id), details: went ? `حُذف معه: ${went}` : undefined,
    });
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
    }, 'تم حذف العميل وجميع بياناته نهائياً من النظام', trail);
  },

  // Invoice Actions
  addInvoice: async (invoice) => {
    await handleAsync(() => invoicesService.add(invoice), 'تم إنشاء الفاتورة بنجاح', note({ kind: 'invoice', action: 'create', after: invoice }));
  },
  updateInvoice: async (id, data) => {
    await handleAsync(() => invoicesService.update(id, data), 'تم تحديث الفاتورة', note({ kind: 'invoice', action: 'update', id, before: byId(get().invoices, id), after: data }));
  },
  deleteInvoice: async (id) => {
    const paid = get().payments.filter((p) => p.invoiceId === id);
    const trail: AuditNote = {
      ...note({ kind: 'invoice', action: 'delete', id, before: byId(get().invoices, id), details: paid.length > 0 ? 'حُذفت معها مدفوعاتها' : undefined }),
      ...(paid.length > 0 ? recordLines(paid.map((p) => ({ label: `دفعة بتاريخ ${formatDate(p.paymentDate)}`, amount: p.amount }))) : {}),
    };
    await handleAsync(async () => {
      const relatedPayments = get().payments.filter((p) => p.invoiceId === id);
      for (const p of relatedPayments) refusePhaseProblem(existingRecordPhaseProblem(p, get().projectPhases));
      await Promise.all(relatedPayments.map((p) => paymentsService.delete(p.id)));
      await invoicesService.delete(id);
    }, 'تم حذف الفاتورة ومدفوعاتها نهائياً', trail);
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
    }, 'تم تسجيل الدفعة بنجاح', note({ kind: 'payment', action: 'create', after: payment }));
  },
  updatePayment: async (id, data) => {
    const trail = note({ kind: 'payment', action: 'update', id, before: byId(get().payments, id), after: data });
    await handleAsync(async () => {
      const prev = get().payments.find((p) => p.id === id);
      refusePhaseProblem(existingRecordPhaseProblem(prev, get().projectPhases, data));
      await paymentsService.update(id, { ...data, updatedAt: new Date().toISOString() });
      const ids = new Set([prev?.invoiceId, data.invoiceId].filter(Boolean) as string[]);
      for (const invoiceId of ids) {
        await syncInvoiceStatusFromPayments(invoiceId, get);
      }
    }, 'تم تحديث الدفعة', trail);
  },
  deletePayment: async (id) => {
    const trail = note({ kind: 'payment', action: 'delete', id, before: byId(get().payments, id) });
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
    }, 'تم حذف الدفعة', trail);
  },

  // Expense Actions
  addExpense: async (expense) => {
    // The same operation id always gets the same approval fields, so a retry rewrites the same record.
    const stamped: Expense = { ...withoutApproval(expense), ...approvalFieldsForNew(approvalActor(), expense.createdAt) } as Expense;
    await handleAsync(async () => {
      refusePhaseProblem(newRecordPhaseProblem(stamped, get().projectPhases));
      await expensesService.add(stamped);
    }, 'تم تسجيل المصروف بنجاح', note({ kind: 'expense', action: 'create', after: stamped }));
  },
  updateExpense: async (id, data) => {
    const existing = byId(get().expenses, id);
    // A change by anyone who cannot approve sends an approved or rejected expense back to review.
    const sendBack = existing ? approvalPatchOnEdit(existing, approvalActor()) : {};
    const patch = { ...withoutApproval(data), ...sendBack };
    // The amount and the project of a debt payment are the debt's business too; its name, date or notes are not.
    const movesDebt = !!existing?.debtId
      && ((data.amount !== undefined && toMilli(data.amount) !== toMilli(existing.amount)) || (!!data.clientId && data.clientId !== existing.clientId));
    const trail = note({ kind: 'expense', action: 'update', id, before: existing, after: patch });
    await handleAsync(async () => {
      if (isExpenseLocked(existing)) throw new Error(EXPENSE_CLOSED_MESSAGE);
      refusePhaseProblem(existingRecordPhaseProblem(existing, get().projectPhases, data));
      if (movesDebt) return changeDebtExpense(id, patch);
      await expensesService.update(id, patch);
      return null;
    }, (debt) => (debt ? 'تم تحديث المصروف والمسدد من الدين' : 'تم تحديث المصروف'), (debt) => withDebtNote(trail, debt));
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
    const message = targets.length === 1 ? `تم اعتماد المصروف «${targets[0].description}»` : `تم ${approvalPhrase(targets.length)}`;
    await handleAsync(async () => {
      const now = new Date().toISOString();
      const decision = approvalDecision('approved', approvalActor(), now);
      await expensesService.updateMany(targets.map((e) => e.id), { ...decision, updatedAt: now });
    }, message, approvalNote(note, targets, names));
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
    await handleAsync(() => expensesService.update(id, { ...decision, updatedAt: now }), `تم رفض المصروف «${target!.description}»`,
      note({ kind: 'expense', action: 'reject', before: target, after: decision }));
  },
  deleteExpense: async (id) => {
    const trail = note({ kind: 'expense', action: 'delete', id, before: byId(get().expenses, id) });
    await handleAsync(async () => {
      const exp = get().expenses.find((e) => e.id === id);
      if (isExpenseLocked(exp)) throw new Error(EXPENSE_CLOSED_MESSAGE);
      refusePhaseProblem(existingRecordPhaseProblem(exp, get().projectPhases));
      if (exp?.debtId) {
        const debt = await changeDebtExpense(id, null);
        void deleteStorageFileByUrl(exp.attachmentUrl);
        return debt;
      }
      // An old attachment is removed in the background: it must not hold the delete up (and it never fails the delete).
      void deleteStorageFileByUrl(exp?.attachmentUrl);
      await expensesService.delete(id);
      return null;
    }, (debt) => (debt ? 'تم حذف المصروف، وعاد مبلغه إلى المتبقي من الدين' : 'تم حذف المصروف نهائياً'), (debt) => withDebtNote(trail, debt));
  },

  // Expense Invoice Actions
  addExpenseInvoice: async (invoice) => {
    await handleAsync(() => expenseInvoicesService.add(invoice), 'تم إنشاء فاتورة المصروفات', note({ kind: 'expense_invoice', action: 'create', after: invoice }));
  },
  updateExpenseInvoice: async (id, data) => {
    await handleAsync(() => expenseInvoicesService.update(id, data), 'تم تحديث فاتورة المصروفات', note({ kind: 'expense_invoice', action: 'update', id, before: byId(get().expenseInvoices, id), after: data }));
  },
  deleteExpenseInvoice: async (id) => {
    await handleAsync(() => boundOnline(deleteExpenseInvoiceAtomic(db, id), 15000, SLOW_NETWORK_MESSAGE), 'تم حذف فاتورة المصروفات وإعادة فتح مصروفاتها',
      note({ kind: 'expense_invoice', action: 'delete', id, before: byId(get().expenseInvoices, id), details: 'فُتحت مصروفاتها للتعديل من جديد' }));
  },
  createExpenseInvoiceBatch: async ({ clientId, expenseIds, invoiceNumber, notes, createdBy }) => {
    await handleAsync(() => boundOnline(createExpenseInvoiceAtomic(db, {
      id: crypto.randomUUID(), clientId, expenseIds, invoiceNumber, notes, createdBy,
    }), 15000, SLOW_NETWORK_MESSAGE), 'تم إنشاء فاتورة المصروفات المجمعة', (invoice) => ({
      ...note({ kind: 'expense_invoice', action: 'create', after: invoice }),
      ...recordLines(invoice.expenses.map((e) => ({ label: e.description, amount: e.amount }))),
    }));
  },

  // Standalone Debt Actions
  addStandaloneDebt: async (debt) => {
    await handleAsync(async () => {
      refusePhaseProblem(newRecordPhaseProblem(debt, get().projectPhases));
      await standaloneDebtsService.add(debt);
    }, 'تم تسجيل الدين بنجاح', note({ kind: 'debt', action: 'create', after: debt }));
  },
  updateStandaloneDebt: async (id, data) => {
    const trail = note({ kind: 'debt', action: 'update', id, before: byId(get().standaloneDebts, id), after: data });
    await handleAsync(async () => {
      const existing = get().standaloneDebts.find((d) => d.id === id);
      refusePhaseProblem(existingRecordPhaseProblem(existing, get().projectPhases, data));
      const spent = spentOnDebt(id, get().expenses);
      if (data.amount !== undefined && toMilli(data.amount) < toMilli(spent)) throw new Error(debtBelowExpensesMessage(spent));
      await standaloneDebtsService.update(id, data);
    }, 'تم تحديث الدين', trail);
  },
  // The payment is added to the debt the server holds right now (one transaction), so a stale screen or two people
  // paying at once can never lose a payment or push the debt past its amount. A debt outlives its phase: it is paid
  // off after the phase is closed too.
  // What a project's debt is paid becomes an expense of that project in the same transaction (see core/finance/debtPayment).
  payStandaloneDebt: async (id, payAmount, options = {}) => {
    const held = byId(get().standaloneDebts, id);
    const user = useAuthStore.getState().user;
    const actor = approvalActor();
    const createdAt = options.createdAt ?? new Date().toISOString();
    const draft = user && can(buildPrincipal(user), 'expenses.create')
      ? {
          id: options.operationId ?? crypto.randomUUID(),
          date: options.date || dayjs().locale('en').format('YYYY-MM-DD'),
          createdAt,
          createdBy: user.displayName || 'غير معروف',
          userId: user.id,
          clientId: options.clientId,
          phaseId: options.phaseId,
          ...approvalFieldsForNew(actor, createdAt),
        }
      : undefined;
    const target = held && debtExpenseClientId(held, options.clientId);
    await handleAsync(
      async () => {
        // With several phases open an expense names its phase. A debt that has one already answers for it.
        if (target && !phaseOf(held, get().projectPhases)) refusePhaseProblem(newRecordPhaseProblem({ clientId: target, phaseId: options.phaseId }, get().projectPhases));
        const receipt = await boundOnline(payDebtAtomic(db, id, payAmount, draft), 15000, SLOW_NETWORK_MESSAGE);
        const closed = receipt.expense?.closedPhaseId;
        if (!receipt.expense || !closed || !actor.canApprove) return receipt;
        // A closed phase takes no new record, but whoever edits every expense may file one under it. The debt was in the
        // account of that phase, so its payment belongs there: the total the phase closed with stays the same.
        try {
          await expensesService.update(receipt.expense.id, { phaseId: closed, updatedAt: createdAt });
          return { ...receipt, expense: { ...receipt.expense, phaseId: closed, closedPhaseId: undefined } };
        } catch {
          return receipt; // recorded all the same, without a phase: the message says so
        }
      },
      (r) =>
        !r.expense
          ? 'تم تسجيل السداد'
          : r.expense.closedPhaseId
            ? 'تم تسجيل السداد في المصروفات بدون مرحلة، لأن مرحلة الدين مغلقة'
            : 'تم تسجيل السداد وإضافته إلى المصروفات',
      // The trail says which debt, how much was paid and what is left (not just «payment recorded»).
      (r) => ({
        action: 'pay',
        entity: 'debt',
        entityId: id,
        clientId: r.expense?.clientId ?? r.clientId,
        clientName: names.client(r.expense?.clientId ?? r.clientId ?? ''),
        phaseName: names.phase(r.expense?.phaseId ?? held?.phaseId ?? ''),
        entityName: r.partyName,
        amount: r.applied,
        // The figures of the server at that moment, not of this screen.
        changes: diffChanges(
          'debt',
          { paidAmount: subtractMoney(r.paidAmount, r.applied), remainingAmount: sumMoney([r.remainingAmount, r.applied]), status: held?.status },
          { paidAmount: r.paidAmount, remainingAmount: r.remainingAmount, ...(held ? { status: r.status } : {}) },
          names,
        ),
        summary: `تسديد دين «${r.partyName}»`,
        details: `المسدد الآن ${formatCurrencyDisplay(r.applied)} · إجمالي المسدد ${formatCurrencyDisplay(r.paidAmount)} · المتبقي ${formatCurrencyDisplay(r.remainingAmount)} · ${r.expense ? 'سُجّل في المصروفات' : 'لم يُسجَّل مصروفاً'}`,
      })
    );
  },
  deleteStandaloneDebt: async (id) => {
    const trail = note({ kind: 'debt', action: 'delete', id, before: byId(get().standaloneDebts, id) });
    await handleAsync(async () => {
      refusePhaseProblem(existingRecordPhaseProblem(get().standaloneDebts.find((d) => d.id === id), get().projectPhases));
      await standaloneDebtsService.delete(id);
    }, 'تم حذف الدين', trail);
  },

  // Debt Party Actions
  addDebtParty: async (party) => {
    await handleAsync(() => debtPartiesService.add(party), 'تم إضافة الطرف بنجاح', note({ kind: 'debt_party', action: 'create', after: party }));
  },
  updateDebtParty: async (id, data) => {
    await handleAsync(() => debtPartiesService.update(id, data), 'تم تحديث بيانات الطرف', note({ kind: 'debt_party', action: 'update', id, before: byId(get().debtParties, id), after: data }));
  },
  deleteDebtParty: async (id) => {
    await handleAsync(() => debtPartiesService.delete(id), 'تم حذف الطرف', note({ kind: 'debt_party', action: 'delete', id, before: byId(get().debtParties, id) }));
  },

  // Worker Actions
  addWorker: async (worker) => {
    await handleAsync(() => workersService.add(worker), 'تم إضافة العامل بنجاح', note({ kind: 'worker', action: 'create', after: worker }));
  },
  updateWorker: async (id, data, expectedUpdatedAt) => {
    await handleAsync(() => expectedUpdatedAt !== undefined
      ? workersService.updateIfUnchanged(id, data, expectedUpdatedAt)
      : workersService.update(id, data), 'تم تحديث بيانات العامل', workerNote(note, id, byId(get().workers, id), data));
  },
  deleteWorker: async (id) => {
    await handleAsync(() => workersService.delete(id), 'تم حذف العامل', note({ kind: 'worker', action: 'delete', id, before: byId(get().workers, id) }));
  },

  // User Balance Actions
  addUserBalance: async (balance) => {
    await handleAsync(() => userBalancesService.add(balance), 'تم إضافة الرصيد للمستخدم بنجاح', note({ kind: 'balance', action: 'create', after: balance }));
  },
  updateUserBalance: async (id, data) => {
    await handleAsync(() => userBalancesService.update(id, data), 'تم تحديث الرصيد بنجاح', note({ kind: 'balance', action: 'update', id, before: byId(get().userBalances, id), after: data }));
  },
  deleteUserBalance: async (id) => {
    await handleAsync(() => userBalancesService.delete(id), 'تم حذف الرصيد', note({ kind: 'balance', action: 'delete', id, before: byId(get().userBalances, id) }));
  },

  // Letter Actions
  addLetter: async (letter) => {
    await handleAsync(() => lettersService.add(letter), 'تم إنشاء الرسالة', note({ kind: 'letter', action: 'create', after: letter }));
  },
  updateLetter: async (id, data) => {
    await handleAsync(() => lettersService.update(id, data), 'تم تحديث الرسالة', note({ kind: 'letter', action: 'update', id, before: byId(get().letters, id), after: data }));
  },
  deleteLetter: async (id) => {
    await handleAsync(() => lettersService.delete(id), 'تم حذف الرسالة', note({ kind: 'letter', action: 'delete', id, before: byId(get().letters, id) }));
  },

  addProjectPhase: async (phase) => {
    await handleAsync(() => projectPhasesService.add(phase), 'تم إضافة المرحلة', note({ kind: 'phase', action: 'create', after: phase }));
  },
  updateProjectPhase: async (id, data) => {
    await handleAsync(() => projectPhasesService.update(id, data), 'تم تحديث المرحلة', note({ kind: 'phase', action: 'update', id, before: byId(get().projectPhases, id), after: data }));
  },
  deleteProjectPhase: async (id) => {
    const trail = note({ kind: 'phase', action: 'delete', id, before: byId(get().projectPhases, id) });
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
    }, 'تم حذف المرحلة', trail);
  },
  closeProjectPhase: async (id, { closedAt, note: closeNote }) => {
    const held = byId(get().projectPhases, id);
    const trail = (action: 'close', before: object, after: object) => note({ kind: 'phase', action, before: { ...held, ...before }, after });
    await handleAsync(
      () => boundOnline(closePhaseAtomic(db, id, { closedAt, note: closeNote, closedBy: approvalActor().name }), 15000, SLOW_NETWORK_MESSAGE),
      'أُغلقت المرحلة',
      (r) => trail('close', { id, ...r, status: 'in_progress' }, { status: 'completed', closedAt, closeNote: closeNote?.trim() }),
    );
  },
  reopenProjectPhase: async (id) => {
    const held = byId(get().projectPhases, id);
    await handleAsync(
      () => boundOnline(reopenPhaseAtomic(db, id), 15000, SLOW_NETWORK_MESSAGE),
      'أُعيد فتح المرحلة',
      (r) => note({ kind: 'phase', action: 'reopen', before: { ...held, id, ...r }, after: { status: 'in_progress', closedAt: '', closeNote: '' } }),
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
    const targets = [...new Set(plan.batches.map((b) => projectPhases.find((p) => p.id === b.phaseId)?.name ?? 'بدون مرحلة'))];
    const target = targets.length === 1 ? `«${targets[0]}»` : 'مراحلها';
    // Every record moved belongs to one client (its own profile), so the first says whose it is.
    const first = plan.batches[0];
    const lists = { expense: expenses, payment: payments, debt: standaloneDebts, worker: workers, invoice: invoices };
    const clientId = (lists[first.kind] as readonly { id: string; clientId?: string }[]).find((r) => r.id === first.ids[0])?.clientId;
    // Which records moved, and from where: the way back if someone asks later.
    const moved = plan.batches.flatMap((batch) =>
      batch.ids.map((recordId) => {
        const record = (lists[batch.kind] as readonly MovedRecord[]).find((r) => r.id === recordId);
        const from = (record?.phaseId && names.phase(record.phaseId)) || 'بدون مرحلة';
        const to = (batch.phaseId && names.phase(batch.phaseId)) || 'بدون مرحلة';
        const label = record?.description || record?.partyName || record?.name || record?.invoiceNumber || (record?.paymentDate ? `دفعة ${formatDate(record.paymentDate)}` : 'سجل');
        return { label: `${label}: من «${from}» إلى «${to}»`, amount: record?.amount ?? record?.totalAmount ?? record?.total };
      }),
    );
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
    }, options?.undo ? 'تم التراجع عن النقل' : `نُقلت السجلات (${plan.count}) إلى ${target}`, {
      action: 'move', entity: 'phase', clientId, clientName: clientId && names.client(clientId), phaseName: targets.length === 1 ? targets[0] : undefined,
      summary: options?.undo ? `تراجع عن نقل ${plan.count} من السجلات` : `نقل ${plan.count} من السجلات إلى ${target}`,
      ...recordLines(moved),
    });
  },

  addBoqItem: async (item) => {
    await handleAsync(() => boqItemsService.add(item), 'تم إضافة البند', note({ kind: 'boq', action: 'create', after: item }));
  },
  updateBoqItem: async (id, data) => {
    await handleAsync(() => boqItemsService.update(id, data), 'تم تحديث البند', note({ kind: 'boq', action: 'update', id, before: byId(get().boqItems, id), after: data }));
  },
  deleteBoqItem: async (id) => {
    await handleAsync(() => boqItemsService.delete(id), 'تم حذف البند', note({ kind: 'boq', action: 'delete', id, before: byId(get().boqItems, id) }));
  },

  addPaymentMilestone: async (milestone) => {
    await handleAsync(() => paymentMilestonesService.add(milestone), 'تمت إضافة الدفعة إلى الجدول', note({ kind: 'milestone', action: 'create', after: milestone }));
  },
  addPaymentMilestones: async (milestones) => {
    await handleAsync(
      () => Promise.all(milestones.map((m) => paymentMilestonesService.add(m))),
      `تم إنشاء جدول من ${milestones.length} دفعات`,
      {
        ...note({ kind: 'milestone', action: 'create', after: { clientId: milestones[0]?.clientId, phaseId: milestones[0]?.phaseId }, summary: `إنشاء جدول من ${milestones.length} دفعات` }),
        changes: undefined,
        amount: sumMoney(milestones.map((m) => m.amount)),
        ...recordLines(milestones.map((m) => ({ label: `${m.title}، تستحق ${formatDate(m.dueDate)}`, amount: m.amount }))),
      },
    );
  },
  updatePaymentMilestone: async (id, data) => {
    await handleAsync(() => paymentMilestonesService.update(id, data), 'تم تحديث الدفعة', note({ kind: 'milestone', action: 'update', id, before: byId(get().paymentMilestones, id), after: data }));
  },
  deletePaymentMilestone: async (id) => {
    await handleAsync(() => paymentMilestonesService.delete(id), 'تم حذف الدفعة من الجدول', note({ kind: 'milestone', action: 'delete', id, before: byId(get().paymentMilestones, id) }));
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
    await handleAsync(() => suppliersService.add(supplier), 'تمت إضافة المورّد', note({ kind: 'supplier', action: 'create', after: supplier }));
  },
  updateSupplier: async (id, data) => {
    await handleAsync(() => suppliersService.update(id, data), 'تم تحديث المورّد', note({ kind: 'supplier', action: 'update', id, before: byId(get().suppliers, id), after: data }));
  },
  deleteSupplier: async (id) => {
    await handleAsync(() => suppliersService.delete(id), 'تم حذف المورّد', note({ kind: 'supplier', action: 'delete', id, before: byId(get().suppliers, id) }));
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
      void writeAuditLog({ summary: `إضافة فئة مصروفات: ${label}`, ...note({ kind: 'category', action: 'create', after: record }) });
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
    await handleAsync(() => siteReportsService.add(report), 'تم تسجيل تقرير الموقع', note({ kind: 'site_report', action: 'create', after: report }));
  },
  updateSiteReport: async (id, data) => {
    await handleAsync(() => siteReportsService.update(id, data), 'تم تحديث تقرير الموقع', note({ kind: 'site_report', action: 'update', id, before: byId(get().siteReports, id), after: data }));
  },
  deleteSiteReport: async (id) => {
    await handleAsync(() => siteReportsService.delete(id), 'تم حذف تقرير الموقع', note({ kind: 'site_report', action: 'delete', id, before: byId(get().siteReports, id) }));
  },
};
});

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
