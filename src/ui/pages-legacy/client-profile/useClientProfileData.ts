import { useMemo } from 'react';
import dayjs from 'dayjs';
import { useDataSlice } from '../../../stores/useDataStore';
import { useAuthStore } from '../../../stores/useAuthStore';
import { useGlobalFundStore } from '../../../stores/useGlobalFundStore';
import { useAccess } from '../../../core/access/useAccess';
import { computeUserFundAllocTotals } from '../../../core/finance/custodyFifo';
import { NO_PHASE_KEY, accountRecordCount, buildPhaseAccounts, inPhaseScope, phasesOfClient, resolvePhaseScope, workerInPhaseScope } from '../../../core/finance/projectPhases';
import { buildPhaseBudgetRows } from '../../../core/finance/projectBudget';
import { buildPaymentSchedule } from '../../../core/finance/paymentSchedule';
import { buildWorkerLedgers, sumMoney, summarizeWorkerLedgers } from '../../../core/finance/workerLedger';
import { computeClientAccount } from '../../../core/finance/clientProfitTotals';
import type { Client, Expense, Payment, StandaloneDebt } from '../../../types';
import type { WorkerEntry } from './workers';
import { buildUserBalancesSummary, custodyIsExact, depletedLines } from './custodySummary';
import type { ClientProfileCaps, ClientSummary, FundStats, UserBalancesSummary } from './types';
import { useUsersDirectory } from './useUsersDirectory';

/**
 * Everything the client profile shows, derived once from the stores.
 *
 * The stores only hold what this person may download, so most people have a partial picture:
 * no payments without `payments.view`, only their own expenses without `expenses.view.all`, and so
 * on. Every group below is built only from the data its permission governs, and `caps` tells the
 * screen which groups are complete, so nothing partial is ever presented as a total.
 *
 * `wantedPhase` narrows the page to one phase of the project (`none` for what belongs to no phase, empty for the whole
 * project). Everything returned at the top level then belongs to that phase alone: its expenses, payments, debts, workers,
 * instalments, quantities, reports and the account made from them. `project` keeps the whole client, for what is never split
 * (custody, the contract, the phases themselves) and for the screens that move records between phases.
 */
export function useClientProfileData(clientId: string | undefined, wantedPhase = '') {
  const user = useAuthStore((s) => s.user);
  const access = useAccess();
  const fundTransactions = useGlobalFundStore((s) => s.transactions);
  const { clients, payments, expenses, standaloneDebts, workers, userBalances, projectPhases, boqItems, siteReports, paymentMilestones, workerAttendance, isLoading } = useDataSlice('clients', 'payments', 'expenses', 'standaloneDebts', 'workers', 'userBalances', 'projectPhases', 'boqItems', 'siteReports', 'paymentMilestones', 'workerAttendance', 'isLoading');

  const client = clients.find((c) => c.id === clientId);

  const caps = useMemo<ClientProfileCaps>(
    () => ({
      expenseScope: access.expenseScope,
      payments: access.can('payments.view'),
      debts: access.can('debts.view'),
      workers: access.can('workers.view'),
      custody: access.custodyScope !== 'none',
      projects: access.can('projects.view'),
      invoices: access.can('invoices.view'),
      letters: access.can('letters.view'),
      showSummary: access.canAll(['payments.view', 'expenses.view.all', 'debts.view']),
    }),
    [access]
  );

  // Colleagues' names and roles: only people who may read the directory ever subscribe to it.
  const systemUsers = useUsersDirectory(access.canViewDirectory);

  const projectExpenses = useMemo(
    () =>
      access
        .listableExpenses(expenses.filter((e) => e.clientId === clientId))
        .sort((a, b) => dayjs(b.createdAt).diff(dayjs(a.createdAt))),
    [access, expenses, clientId]
  );

  // Every expense of the client the store holds, listable or not: worker balances are computed from all
  // the payments made to the worker, while only the listable ones are shown as rows.
  const allClientExpenses = useMemo(() => expenses.filter((e) => e.clientId === clientId), [expenses, clientId]);

  const projectPayments = useMemo(
    () =>
      caps.payments
        ? payments.filter((p) => p.clientId === clientId).sort((a, b) => dayjs(b.paymentDate).diff(dayjs(a.paymentDate)))
        : [],
    [caps.payments, payments, clientId]
  );

  // The agreed instalments are laid against everything the client has paid, so they need the payments too.
  const projectMilestones = useMemo(
    () => (caps.payments ? paymentMilestones.filter((m) => m.clientId === clientId) : []),
    [caps.payments, paymentMilestones, clientId]
  );

  const projectDebts = useMemo(
    () =>
      caps.debts
        ? standaloneDebts.filter((d) => d.clientId === clientId).sort((a, b) => dayjs(b.date).diff(dayjs(a.date)))
        : [],
    [caps.debts, standaloneDebts, clientId]
  );

  // Attendance follows the workers permission: whoever sees the workers sees when they came.
  const clientAttendance = useMemo(
    () => (caps.workers ? workerAttendance.filter((r) => r.clientId === clientId) : []),
    [caps.workers, workerAttendance, clientId]
  );

  const projectWorkers = useMemo<WorkerEntry[]>(
    () =>
      !caps.workers
        ? []
        : buildWorkerLedgers(workers
            .filter((w) => w.clientId === clientId)
            .sort((a, b) => dayjs(b.createdAt).diff(dayjs(a.createdAt))),
            // Balances come from ALL of the client's payments so nobody pays a worker twice because a
            // colleague's or the admin's payment is hidden from them; only the visible rows are listed.
            allClientExpenses, (e) => access.canSeeWorkerPayment(e) || access.canListExpense(e)),
    [caps.workers, workers, allClientExpenses, clientId, access]
  );

  const clientUserBalances = useMemo(
    () =>
      caps.custody
        ? userBalances.filter((b) => b.clientId === clientId).sort((a, b) => dayjs(b.createdAt).diff(dayjs(a.createdAt)))
        : [],
    [caps.custody, userBalances, clientId]
  );

  /**
   * The phases a record can be filed under, for the forms and the phase name on a row. The store already holds only what
   * this person may read; whoever records an expense or a payment reads them even without the projects section.
   */
  const recordPhases = useMemo(() => phasesOfClient(projectPhases, clientId), [projectPhases, clientId]);

  const clientPhases = useMemo(
    () => (caps.projects ? recordPhases : []),
    [caps.projects, recordPhases]
  );

  // Every expense and payment under its phase once, and the rest under «no phase»: the parts always add up to the client.
  const phaseAccounts = useMemo(
    () =>
      buildPhaseAccounts({
        // recordPhases: an accountant without the projects section still issues statements split by phase.
        phases: recordPhases,
        expenses: projectExpenses,
        payments: projectPayments,
        debts: projectDebts,
        client: client ?? { id: clientId ?? '' },
      }),
    [recordPhases, projectExpenses, projectPayments, projectDebts, client, clientId]
  );

  /* ── the chosen phase ─────────────────────────────────────────────── */

  const looseCount = accountRecordCount(phaseAccounts.unassigned);
  const phaseKey = resolvePhaseScope(wantedPhase, recordPhases, looseCount > 0);
  const scopedPhase = phaseKey && phaseKey !== NO_PHASE_KEY ? (recordPhases.find((p) => p.id === phaseKey) ?? null) : null;

  const clientExpenses = useMemo(() => projectExpenses.filter((r) => inPhaseScope(r, phaseKey, recordPhases)), [projectExpenses, phaseKey, recordPhases]);
  const clientPayments = useMemo(() => projectPayments.filter((r) => inPhaseScope(r, phaseKey, recordPhases)), [projectPayments, phaseKey, recordPhases]);
  const clientDebts = useMemo(() => projectDebts.filter((r) => inPhaseScope(r, phaseKey, recordPhases)), [projectDebts, phaseKey, recordPhases]);
  const clientMilestones = useMemo(() => projectMilestones.filter((r) => inPhaseScope(r, phaseKey, recordPhases)), [projectMilestones, phaseKey, recordPhases]);
  const workerEntries = useMemo(
    () => projectWorkers.filter(({ worker, ledger }) => workerInPhaseScope(worker, ledger.payments.map((p) => p.expense), phaseKey, recordPhases)),
    [projectWorkers, phaseKey, recordPhases],
  );

  // The fields the PDF reports read: totalAmount = the agreed amount (sum of the agreement items when present).
  const clientWorkers = useMemo(() => workerEntries.map(withLedgerTotals), [workerEntries]);
  const projectWorkerRecords = useMemo(() => projectWorkers.map(withLedgerTotals), [projectWorkers]);
  // Every worker payment this person may see, for the activity feed: only those of the phase when one is chosen.
  const workerPayments = useMemo(
    () => workerEntries.flatMap(({ ledger }) => ledger.payments.map((p) => p.expense)).filter((e) => inPhaseScope(e, phaseKey, recordPhases)),
    [workerEntries, phaseKey, recordPhases],
  );

  const clientBoqItems = useMemo(
    () =>
      caps.projects
        ? boqItems.filter((i) => i.clientId === clientId && inPhaseScope(i, phaseKey, recordPhases)).sort((a, b) => dayjs(a.createdAt).diff(dayjs(b.createdAt)))
        : [],
    [caps.projects, boqItems, clientId, phaseKey, recordPhases]
  );

  const phaseBudgetRows = useMemo(
    () => (clientId && caps.projects ? buildPhaseBudgetRows(clientPhases, projectExpenses, clientId) : []),
    [caps.projects, clientPhases, projectExpenses, clientId]
  );
  const scopedBudgetRows = useMemo(() => (phaseKey ? phaseBudgetRows.filter((r) => r.phase.id === phaseKey) : phaseBudgetRows), [phaseBudgetRows, phaseKey]);

  const clientSiteReports = useMemo(
    () =>
      caps.projects
        ? siteReports.filter((r) => r.clientId === clientId && inPhaseScope(r, phaseKey, recordPhases)).sort((a, b) => dayjs(b.reportDate).diff(dayjs(a.reportDate)))
        : [],
    [caps.projects, siteReports, clientId, phaseKey, recordPhases]
  );

  // Custody per user, with every custody (deposit) and the expenses charged to it, from the same ledger as
  // the fund page. Custody is given for the project, not for a phase, so it is never narrowed.
  // `spent` is only true for users whose expenses the viewer sees in full (see custodySummary).
  const userBalancesSummary = useMemo<UserBalancesSummary>(
    () =>
      buildUserBalancesSummary({
        balances: clientUserBalances,
        expenses: projectExpenses,
        users: systemUsers,
        expenseScope: caps.expenseScope,
        viewerId: user?.id,
        clientId,
      }),
    [clientUserBalances, projectExpenses, systemUsers, caps.expenseScope, user?.id, clientId]
  );

  const currentUserBalanceInfo = user?.id ? (userBalancesSummary[user.id] ?? null) : null;
  const depletedBalances = useMemo(() => depletedLines(userBalancesSummary), [userBalancesSummary]);
  const custodyExact = useMemo(() => custodyIsExact(userBalancesSummary), [userBalancesSummary]);

  // The signed-in user's whole custody pool (all clients), FIFO: what the expense forms warn against.
  // Without any expense of theirs in the store the spent part is unknown, so there is no balance to warn about.
  const globalFundStats = useMemo<FundStats | null>(() => {
    if (!user || caps.expenseScope === 'none') return null;
    const uid = user.id;
    const userName = user.displayName || '';
    const deposits = fundTransactions
      .filter((t) => t.type === 'deposit' && ((uid && t.userId === uid) || (userName && t.userName === userName)))
      .map((t) => ({ createdAt: t.createdAt, amount: t.amount }));
    if (deposits.length === 0) return null;
    // Same ownership rule as the custody ledger: the id decides, the name only for records without one.
    const mine = expenses
      .filter((e) => (uid && e.userId === uid) || (userName && !e.userId && e.createdBy === userName))
      .map((e) => ({ createdAt: e.createdAt, amount: e.amount }));
    return computeUserFundAllocTotals(deposits, mine);
  }, [fundTransactions, expenses, user, caps.expenseScope]);

  const schedule = useMemo(
    () => buildPaymentSchedule(clientMilestones, sumMoney(clientPayments.map((p) => p.amount))),
    [clientMilestones, clientPayments]
  );

  const summary = useMemo(
    () => summarize(client, { expenses: clientExpenses, debts: clientDebts, payments: clientPayments, workers: workerEntries }),
    [client, clientExpenses, clientDebts, clientPayments, workerEntries],
  );
  const projectSummary = useMemo(
    () => (phaseKey ? summarize(client, { expenses: projectExpenses, debts: projectDebts, payments: projectPayments, workers: projectWorkers }) : summary),
    [phaseKey, summary, client, projectExpenses, projectDebts, projectPayments, projectWorkers],
  );

  /** The whole client, whatever phase the page shows. */
  const project = {
    expenses: projectExpenses,
    payments: projectPayments,
    debts: projectDebts,
    workers: projectWorkerRecords,
    milestones: projectMilestones,
    /** Every phase's budget against what was spent in it. */
    budgetRows: phaseBudgetRows,
    summary: projectSummary,
  };

  return {
    client,
    /** The phase the page is narrowed to: '' for the whole project, `none` for what has no phase. */
    phaseKey,
    /** That phase itself, or null. */
    scopedPhase,
    /** Expenses, payments and debts that belong to no phase. */
    looseCount,
    project,
    isLoading,
    caps,
    systemUsers,
    clientExpenses,
    clientPayments,
    clientMilestones,
    clientAttendance,
    schedule,
    clientDebts,
    workerEntries,
    clientWorkers,
    workerPayments,
    clientUserBalances,
    clientPhases,
    recordPhases,
    clientBoqItems,
    phaseBudgetRows: scopedBudgetRows,
    phaseAccounts,
    clientSiteReports,
    userBalancesSummary,
    custodyExact,
    currentUserBalanceInfo,
    depletedBalances,
    globalFundStats,
    summary,
  };
}

/** A worker with the totals of their ledger, the shape the PDF reports and the forms read. */
const withLedgerTotals = ({ worker, ledger }: WorkerEntry) => ({
  ...worker,
  totalAmount: ledger.agreed,
  paidAmount: ledger.paid,
  remainingAmount: ledger.remaining,
});

function summarize(
  client: Client | undefined,
  records: { expenses: readonly Expense[]; debts: readonly StandaloneDebt[]; payments: readonly Payment[]; workers: readonly WorkerEntry[] },
): ClientSummary {
  const totalExpenses = sumMoney(records.expenses.map((e) => e.amount));
  const totalDebts = sumMoney(records.debts.map((d) => d.remainingAmount));
  const totalPaid = sumMoney(records.payments.map((p) => p.amount));
  const workerTotals = summarizeWorkerLedgers(records.workers.map((e) => e.ledger));
  return {
    totalExpenses,
    totalDebts,
    totalPaid,
    totalWorkersDue: workerTotals.owed,
    totalWorkersOverpaid: workerTotals.overpaid,
    totalWorkersAgreed: workerTotals.agreed,
    totalWorkersPaid: workerTotals.paid,
    ...computeClientAccount({
      totalExpenses,
      totalDebts,
      totalPaid,
      profitPercentage: client?.profitPercentage,
      profitBase: client?.profitBase,
    }),
  };
}
