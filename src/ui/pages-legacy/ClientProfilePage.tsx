import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowForward, ExpandMore, PostAdd, Payment as PaymentIcon, PersonOff, ReceiptLong } from '../../design-system/icons';
import { Button, Card, CardHeader, CardTitle, CardDescription, ClientProfileHero, EmptyState, PageShell, WhileOpen } from '../../design-system/primitives';
import { cn } from '../../design-system/primitives/cn';
import { expenseReadOnlyNotice, isExpenseLocked } from '../../core/finance/expenseLock';
import { NO_PHASE_KEY, NO_PHASE_LABEL, existingRecordPhaseProblem, isPhaseClosed, type PhaseRecordKind } from '../../core/finance/projectPhases';
import { todayDay } from '../../core/finance/clientRecords';
import { useDataStore } from '../../stores/useDataStore';
import { useAccess } from '../../core/access/useAccess';
import { useAuthStore } from '../../stores/useAuthStore';
import { sumBoqItems } from '../../core/finance/projectBudget';
import { scheduleHighlights } from '../../core/finance/paymentSchedule';
import { advanceTotal, workerProgressView } from '../../core/finance/workerProgress';
import { buildAttendance, attendanceOfDay } from '../../core/finance/workerAttendance';
import { buildCategoryBudgetRows } from '../../core/finance/budgetStatus';
import { getExpenseCategoryLabel } from '../../core/utils-formatters';
import { PROFIT_BASE_LABELS, resolveProfitBase } from '../../core/finance/clientProfitTotals';
import { CLIENT_STATUS_LABEL, resolveClientStatus } from '../../core/finance/clientProject';
import { subtractMoney, sumMoney } from '../../core/finance/money';
import type {
  BoqLineItem,
  ClientProfitBase,
  Expense,
  Payment,
  PaymentMilestone,
  ProjectPhase,
  SiteReport,
  StandaloneDebt,
  UserBalance,
} from '../../types';
import { BalanceFormSheet } from './client-profile/BalanceFormSheet';
import { AttendanceSheet } from './client-profile/AttendanceSheet';
import { BalancesSheet } from './client-profile/BalancesSheet';
import { BoqFormSheet } from './client-profile/BoqFormSheet';
import { BoqSheet } from './client-profile/BoqSheet';
import { ClientModules } from './client-profile/ClientModules';
import { ClientPersonalSummary } from './client-profile/ClientPersonalSummary';
import { ClientProfileSkeleton } from './client-profile/ClientProfileSkeleton';
import { ClientActivitySheet, ClientStatementSheet } from './client-profile/activity';
import { ClientDetailsCard } from './client-profile/details';
import { DebtFormSheet } from './client-profile/DebtFormSheet';
import { DebtsSheet } from './client-profile/DebtsSheet';
import { EditClientFormSheet } from './client-profile/EditClientFormSheet';
import { ExpenseFormSheet } from './client-profile/ExpenseFormSheet';
import { ExpensesSheet } from './client-profile/ExpensesSheet';
import { buildClientInvoices } from './client-profile/invoices/clientInvoices';
import { ClientInvoicesSheet } from './client-profile/invoices';
import { ClientLettersSheet } from './client-profile/letters';
import { PdfActions } from './client-profile/LedgerParts';
import { ClientOverview, type InsightAction } from './client-profile/overview';
import { PaymentFormSheet } from './client-profile/PaymentFormSheet';
import { PaymentsSheet } from './client-profile/PaymentsSheet';
import { GenerateScheduleSheet } from './client-profile/GenerateScheduleSheet';
import { MilestoneFormSheet } from './client-profile/MilestoneFormSheet';
import { PhaseFormSheet } from './client-profile/PhaseFormSheet';
import { PhasesSheet } from './client-profile/PhasesSheet';
import { AssignPhaseSheet } from './client-profile/phases/AssignPhaseSheet';
import type { AssignRecords } from './client-profile/phases/assignLogic';
import { ClosePhaseSheet } from './client-profile/phases/ClosePhaseSheet';
import { PhasePicker } from './client-profile/phases/PhasePicker';
import { PhaseScopeContext, WHOLE_PROJECT, type PhaseScope } from './client-profile/phases/phaseScope';
import { PhaseSheet } from './client-profile/phases/PhaseSheet';
import { ProfitRuleModal } from './client-profile/ProfitRuleModal';
import { ScheduleSheet } from './client-profile/ScheduleSheet';
import { SiteReportFormSheet } from './client-profile/SiteReportFormSheet';
import { SiteReportsSheet } from './client-profile/SiteReportsSheet';
import { WorkersFlow } from './client-profile/workers';
import { useOverlay } from './client-profile/useOverlay';
import { useClientDeletes } from './client-profile/useClientDeletes';
import { useClientExtras } from './client-profile/useClientExtras';
import { useClientPdf } from './client-profile/useClientPdf';
import { useClientProfileData } from './client-profile/useClientProfileData';
import { useClientSaves, type ProfileSheetKey } from './client-profile/useClientSaves';
import { QuickAddFab } from '../quick-expense/QuickAddFab';
import { ReceiptPanel } from './money/ReceiptPanel';
import { useReceipt } from './money/useReceipt';
import { DebtPaySheet } from './money/DebtPaySheet';
import { getDebtState } from './money/debtState';

/** The form open over the page (and the record it edits, when it edits one). */
type ActiveForm =
  | { kind: 'payment'; edit?: Payment | null; phaseId?: string }
  | { kind: 'expense'; edit?: Expense | null; phaseId?: string }
  | { kind: 'debt'; edit?: StandaloneDebt | null; phaseId?: string }
  | { kind: 'balance'; edit?: UserBalance | null; userId?: string }
  | { kind: 'phase'; edit?: ProjectPhase | null }
  | { kind: 'boq'; edit?: BoqLineItem | null }
  | { kind: 'milestone'; edit?: PaymentMilestone | null }
  | { kind: 'generateSchedule' }
  | { kind: 'siteReport'; edit?: SiteReport | null }
  | { kind: 'editClient' }
  | { kind: 'profit' };

/** Custody is given for the project, so the activity of one phase lists none. */
const NO_CUSTODY: UserBalance[] = [];

/** Client profile: who the client is, how their account stands, and every record type behind it. */
export const ClientProfilePage = () => {
  const { id: clientId } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const user = useAuthStore((s) => s.user);
  const access = useAccess();
  const receipt = useReceipt();
  const approveExpenses = useDataStore((s) => s.approveExpenses);
  const markAttendance = useDataStore((s) => s.markAttendance);
  const clearAttendance = useDataStore((s) => s.clearAttendance);
  const rejectExpense = useDataStore((s) => s.rejectExpense);
  const payStandaloneDebt = useDataStore((s) => s.payStandaloneDebt);
  const updateProjectPhase = useDataStore((s) => s.updateProjectPhase);
  const closeProjectPhase = useDataStore((s) => s.closeProjectPhase);
  const reopenProjectPhase = useDataStore((s) => s.reopenProjectPhase);
  const assignPhase = useDataStore((s) => s.assignPhase);
  // The phase the page shows is part of the address: a link opens it, and «back» returns to the whole project.
  const data = useClientProfileData(clientId, searchParams.get('phase') ?? '');
  const { client, summary, userBalancesSummary, clientPhases, caps, project, phaseKey, scopedPhase } = data;
  const { clientInvoices, projectInvoices, clientLetters } = useClientExtras(clientId, caps, { phaseKey, phases: data.recordPhases });
  const scopeLabel = scopedPhase ? scopedPhase.name : phaseKey === NO_PHASE_KEY ? NO_PHASE_LABEL : '';
  const scope = useMemo<PhaseScope>(() => (phaseKey ? { key: phaseKey, label: scopeLabel } : WHOLE_PROJECT), [phaseKey, scopeLabel]);
  const showPhase = (key: string) =>
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      next.delete('section');
      next.delete('worker');
      if (key) next.set('phase', key);
      else next.delete('phase');
      return next;
    });
  // What is added from a phase starts in it. A closed phase takes no new record; its final invoice can still be issued.
  const phaseClosed = !!scopedPhase && isPhaseClosed(scopedPhase);
  const defaultPhaseId = scopedPhase && !phaseClosed ? scopedPhase.id : undefined;
  const newInvoiceLink = `/invoices/new?clientId=${clientId}${scopedPhase ? `&phaseId=${scopedPhase.id}` : ''}`;
  const invoiceView = useMemo(
    () => buildClientInvoices({ invoices: clientInvoices, payments: project.payments, paymentsKnown: caps.payments }),
    [clientInvoices, project.payments, caps.payments]
  );

  // Each action appears only for the exact permission the Firestore rules ask for.
  const may = {
    editClient: access.can('clients.manage'),
    deleteClient: access.can('clients.delete'),
    addExpense: access.can('expenses.create'),
    managePayments: access.can('payments.manage'),
    deletePayments: access.can('payments.delete'),
    manageDebts: access.can('debts.manage'),
    deleteDebts: access.can('debts.delete'),
    manageCustody: access.can('custody.manage'),
    manageProjects: access.can('projects.manage'),
    manageInvoices: access.can('invoices.manage'),
    manageSchedule: access.can('payments.manage'),
    manageWorkers: access.can('workers.manage'),
    manageLetters: access.can('letters.manage'),
  };
  // The agreed percentage is a client edit, and only makes sense next to the full account it is computed from.
  const canEditProfit = may.editClient && caps.showSummary;

  // The estimate by category is a comparison, so it needs every expense of the client.
  const categoryRows = useMemo(
    () => (caps.expenseScope === 'all' && caps.projects ? buildCategoryBudgetRows(data.clientBoqItems, data.clientExpenses, getExpenseCategoryLabel) : []),
    [caps.expenseScope, caps.projects, data.clientBoqItems, data.clientExpenses],
  );

  // The late and coming instalments, for the attention list.
  const insightSchedule = useMemo(() => scheduleHighlights(data.schedule), [data.schedule]);

  // Workers whose payments run ahead of the progress the supervisor approved.
  const workersAhead = useMemo(
    () =>
      data.workerEntries
        .map(({ worker, ledger }) => ({ worker, view: workerProgressView({ agreed: ledger.agreed, paid: ledger.paid, percent: worker.workProgressPercent, advances: advanceTotal(ledger.payments) }) }))
        .filter(({ worker, view }) => !worker.archivedAt && (view.state === 'ahead' || view.state === 'far_ahead'))
        .map(({ worker, view }) => ({ name: worker.name, aheadBy: view.aheadBy, far: view.state === 'far_ahead' })),
    [data.workerEntries],
  );

  // The roll call is for workers still on the job.
  const scopedAttendance = useMemo(() => {
    if (!phaseKey) return data.clientAttendance;
    const ids = new Set(data.workerEntries.map((e) => e.worker.id));
    return data.clientAttendance.filter((r) => ids.has(r.workerId));
  }, [phaseKey, data.clientAttendance, data.workerEntries]);
  const onJobWorkers = useMemo(() => data.workerEntries.filter((e) => !e.worker.archivedAt && e.worker.status !== 'completed').map((e) => e.worker), [data.workerEntries]);

  const [activeSheet, setActiveSheet] = useState<ProfileSheetKey | null>(null);
  // A link may open a section straight away (?section=workers|phases|boq|expenses), when this person may see it.
  useEffect(() => {
    const wanted = searchParams.get('section');
    const allowed: Record<string, boolean> = { schedule: caps.payments, attendance: caps.workers, invoices: caps.invoices, workers: caps.workers, phases: caps.projects, boq: caps.projects, expenses: caps.expenseScope !== 'none' };
    if (wanted && allowed[wanted]) setActiveSheet(wanted as ProfileSheetKey);
  }, [searchParams, caps.workers, caps.projects, caps.payments, caps.invoices, caps.expenseScope]);
  const [activeForm, setActiveForm] = useState<ActiveForm | null>(null);
  // The debt a repayment is being recorded on (by id: the sheet always shows the debt as it stands now).
  const [payDebtId, setPayDebtId] = useState<string | null>(null);
  const payingDebt = useMemo(() => project.debts.find((d) => d.id === payDebtId) ?? null, [project.debts, payDebtId]);
  const payingState = useMemo(() => (payingDebt ? getDebtState(payingDebt) : null), [payingDebt]);
  // One phase opened on its own, its closing, and the screen that files records under phases.
  const phaseView = useOverlay<{ id: string }>();
  const phaseClosing = useOverlay<{ id: string }>();
  const assigning = useOverlay<{ kind?: PhaseRecordKind; phaseId?: string }>();
  const viewedPhase = clientPhases.find((p) => p.id === phaseView.value?.id);
  const scopedAccount = data.phaseAccounts.rows.find((a) => a.id === scopedPhase?.id);
  const viewedAccount = data.phaseAccounts.rows.find((a) => a.id === viewedPhase?.id);
  // What this person may move between phases, by kind. Moving someone's expense is editing it, and a worker's payment
  // also takes the workers permission.
  const movable = useMemo<AssignRecords>(
    () => ({
      expense:
        access.can('expenses.edit.all') && caps.expenseScope === 'all'
          ? project.expenses.filter((e) => !e.workerId || access.can('workers.manage'))
          : undefined,
      payment: access.can('payments.manage') && caps.payments ? project.payments : undefined,
      debt: access.can('debts.manage') && caps.debts ? project.debts : undefined,
      worker: access.can('workers.manage') && caps.workers ? project.workers : undefined,
      invoice: access.can('invoices.manage') && caps.invoices ? projectInvoices : undefined,
    }),
    [access, caps, project.expenses, project.payments, project.debts, project.workers, projectInvoices],
  );
  const openAssign = (kind?: PhaseRecordKind, phaseId?: string) =>
    data.recordPhases.length > 0 && (kind ? movable[kind] : Object.values(movable).some(Boolean))
      ? () => assigning.show({ kind, phaseId })
      : undefined;
  const [profitPercentage, setProfitPercentage] = useState('');
  const [profitBase, setProfitBase] = useState<ClientProfitBase>('expenses');

  // The percentage editor starts from what is saved on the client.
  const loadedId = client?.id;
  const savedPercentage = client?.profitPercentage;
  const savedBase = client?.profitBase;
  useEffect(() => {
    if (!loadedId) return;
    setProfitPercentage(savedPercentage?.toString() || '');
    setProfitBase(resolveProfitBase({ profitBase: savedBase }));
  }, [loadedId, savedPercentage, savedBase]);

  // A form opened from the activity feed or the statement returns there when it is saved or dismissed.
  const returnSheet = useRef<ProfileSheetKey | null>(null);
  const closeForm = () => {
    returnSheet.current = null;
    setActiveForm(null);
  };
  const pdf = useClientPdf({
    client,
    expenses: data.clientExpenses,
    payments: data.clientPayments,
    debts: data.clientDebts,
    workers: data.clientWorkers,
    budget: caps.expenseScope === 'all' && caps.projects ? { phases: data.phaseBudgetRows, categories: categoryRows } : undefined,
    schedule: caps.payments ? data.schedule : undefined,
    phases: caps.showSummary ? data.phaseAccounts : undefined,
    summary,
    scope,
    project,
  });
  const deletes = useClientDeletes({ closeForm });
  const saves = useClientSaves({
    clientId,
    systemUsers: data.systemUsers,
    phaseCount: clientPhases.length,
    milestoneCount: project.milestones.length,
    afterSave: (sheet) => {
      const back = returnSheet.current;
      returnSheet.current = null;
      setActiveForm(null);
      const next = back ?? sheet;
      if (next) setActiveSheet(next);
    },
  });

  if (!client) {
    if (data.isLoading) return <ClientProfileSkeleton />;
    return (
      <PageShell>
        <EmptyState
          Icon={PersonOff}
          title="العميل غير موجود"
          description="ربما حُذف هذا العميل أو أن الرابط غير صحيح. ارجع إلى قائمة العملاء واختر من هناك."
          action={<Button onClick={() => navigate('/clients')}>العودة إلى العملاء</Button>}
        />
      </PageShell>
    );
  }

  // Only the top layer may close (a form over a sheet, a dialog over a form).
  const closeSheet = () => {
    if (activeForm || deletes.confirmOpen || payDebtId || phaseView.open || assigning.open) return;
    setActiveSheet(null);
  };
  const dismissForm = () => {
    if (!deletes.confirmOpen) closeForm();
  };
  const closePhaseView = () => {
    if (activeForm || deletes.confirmOpen || payDebtId || phaseClosing.open || assigning.open) return;
    phaseView.hide();
  };
  // A form opened from the phase returns to it: the sheet underneath stays the one that is open now.
  const openFromPhase = (form: ActiveForm) => {
    returnSheet.current = activeSheet;
    setActiveForm(form);
  };
  const closeProfit = () => {
    setProfitPercentage(client.profitPercentage?.toString() || '');
    setProfitBase(resolveProfitBase(client));
    closeForm();
  };

  // What is left of the contract after every scheduled instalment, whatever phase it is for.
  const unscheduled = client.contractValue ? subtractMoney(client.contractValue, sumMoney(project.milestones.map((m) => m.amount))) : 0;

  // One primary action: the most common one this user is allowed to do.
  const quickActions = [
    may.addExpense && !phaseClosed && {
      key: 'expense',
      label: 'إضافة مصروف',
      shortLabel: 'مصروف',
      Icon: ReceiptLong,
      run: () => setActiveForm({ kind: 'expense', edit: null }),
    },
    may.managePayments && !phaseClosed && {
      key: 'payment',
      label: 'إضافة دفعة',
      shortLabel: 'دفعة',
      Icon: PaymentIcon,
      run: () => setActiveForm({ kind: 'payment', edit: null }),
    },
    may.manageInvoices && {
      key: 'invoice',
      label: 'فاتورة جديدة',
      shortLabel: 'فاتورة',
      Icon: PostAdd,
      run: () => navigate(newInvoiceLink),
    },
  ].filter((a): a is NonNullable<typeof a> => !!a);

  const latestProgress = data.clientSiteReports.find((r) => r.progressPercent != null)?.progressPercent;

  // A row tapped in the activity feed or the statement opens its form (read-only for what this person may not
  // change); a record they have no form for opens the sheet it belongs to.
  const openFromFeed = (kind: 'expense' | 'worker' | 'payment' | 'debt' | 'custody' | 'siteReport' | 'phase', id: string) => {
    const from = activeSheet === 'activity' || activeSheet === 'statement' ? activeSheet : null;
    const openForm = (form: ActiveForm) => {
      returnSheet.current = from;
      setActiveForm(form);
    };
    switch (kind) {
      case 'expense':
      case 'worker': {
        const edit = data.clientExpenses.find((e) => e.id === id);
        if (edit) openForm({ kind: 'expense', edit });
        else setActiveSheet(kind === 'worker' ? 'workers' : 'expenses');
        return;
      }
      case 'payment': {
        const edit = data.clientPayments.find((p) => p.id === id);
        if (edit && may.managePayments) openForm({ kind: 'payment', edit });
        else setActiveSheet('payments');
        return;
      }
      case 'debt': {
        const edit = data.clientDebts.find((d) => d.id === id);
        if (edit && may.manageDebts) openForm({ kind: 'debt', edit });
        else setActiveSheet('debts');
        return;
      }
      case 'custody': {
        const edit = data.clientUserBalances.find((b) => b.id === id);
        if (edit && may.manageCustody) openForm({ kind: 'balance', edit });
        else setActiveSheet('balances');
        return;
      }
      case 'siteReport': {
        const edit = data.clientSiteReports.find((r) => r.id === id);
        if (edit && may.manageProjects) openForm({ kind: 'siteReport', edit });
        else setActiveSheet('siteReports');
        return;
      }
      case 'phase': {
        if (clientPhases.some((p) => p.id === id)) phaseView.show({ id });
        else setActiveSheet('phases');
        return;
      }
    }
  };

  // A tapped insight opens the sheet or form it is about; ones this person has no way into stay plain text.
  const openInsight = (action: InsightAction) => {
    if (action === 'profit') {
      if (canEditProfit) setActiveForm({ kind: 'profit' });
      return;
    }
    // Inside one phase the list of phases is not on the page: its budget is on its own screen.
    if (action === 'phases' && scopedPhase) {
      phaseView.show({ id: scopedPhase.id });
      return;
    }
    setActiveSheet(action);
  };
  const unavailableInsights: InsightAction[] = [
    !canEditProfit && 'profit',
    caps.expenseScope === 'none' && 'expenses',
    !caps.payments && 'payments',
    !caps.payments && 'schedule',
    !caps.debts && 'debts',
    !caps.workers && 'workers',
    !caps.custody && 'balances',
    !caps.projects && 'phases',
    !caps.projects && 'boq',
    !caps.invoices && 'invoices',
    !caps.showSummary && 'statement',
  ].filter((a): a is InsightAction => !!a);

  const renderModules = (section: 'all' | 'shortcuts') => (
    <ClientModules
      section={section}
      scoped={!!phaseKey}
      loose={phaseKey === NO_PHASE_KEY}
      summary={summary}
      caps={caps}
      canEditProfit={canEditProfit}
      onOpenSheet={setActiveSheet}
      onOpenProfit={() => setActiveForm({ kind: 'profit' })}
      stats={{
        expenses: data.clientExpenses.length,
        payments: data.clientPayments.length,
        debts: data.clientDebts.length,
        workers: data.clientWorkers.length,
        balances: data.clientUserBalances.length,
        phases: clientPhases.length,
        boq: data.clientBoqItems.length,
        reports: data.clientSiteReports.length,
        custodyRemaining: sumMoney(Object.values(userBalancesSummary).map((b) => b.remaining)),
        custodyGiven: sumMoney(Object.values(userBalancesSummary).map((b) => b.given)),
        custodyExact: data.custodyExact,
        phasesBudget: sumMoney(data.phaseBudgetRows.map((r) => r.budget)),
        boqTotal: sumBoqItems(data.clientBoqItems),
        latestProgress,
        invoices: clientInvoices.length,
        invoicesRemaining: caps.payments ? invoiceView.totals.remaining : null,
        invoicesOverdue: invoiceView.totals.overdueCount,
        letters: clientLetters.length,
        attendanceToday: [...attendanceOfDay(scopedAttendance, new Date().toLocaleDateString('en-CA')).values()].filter((r) => r.status !== 'absent').length,
        workersOnJob: onJobWorkers.length,
        milestones: data.schedule.rows.length,
        scheduleRemaining: data.schedule.remaining,
        scheduleOverdue: data.schedule.overdueCount,
      }}
    />
  );

  return (
    <PhaseScopeContext.Provider value={scope}>
    <PageShell width="7xl">
          <ClientProfileHero
            desktopCompact
            initial={client.name.charAt(0)}
            isCompany={client.type === 'company'}
            clientName={client.name}
            statusLabel={CLIENT_STATUS_LABEL[resolveClientStatus(client)]}
            phone={client.phone}
            address={client.address}
            profitPercentage={summary.profitPercentage}
            profitBaseLabel={PROFIT_BASE_LABELS[summary.profitBase]}
            showProfitBadge={caps.showSummary && summary.profitPercentage > 0}
            onSettings={may.editClient ? () => setActiveForm({ kind: 'editClient' }) : undefined}
            actions={
              quickActions.length > 0 ? (
                <div className={cn('grid w-full gap-2', quickActions.length === 3 ? 'grid-cols-3' : quickActions.length === 2 ? 'grid-cols-2' : 'grid-cols-1')}>
                  {quickActions.map(({ key, label, shortLabel, Icon, run }) => (
                    <button
                      key={key}
                      type="button"
                      aria-label={label}
                      className={cn('client-hero-action flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-md border px-2 text-2xs font-semibold focus:outline-none focus-visible:shadow-focus', key === 'invoice' ? 'client-hero-action-primary' : 'border-[var(--client-hero-border)] bg-[var(--client-hero-tint)] text-[var(--client-hero-fg)]')}
                      onClick={run}
                    >
                      <Icon sx={{ fontSize: 18 }} aria-hidden />
                      {shortLabel}
                    </button>
                  ))}
                </div>
              ) : undefined
            }
          />

      <PhasePicker
        accounts={data.phaseAccounts}
        value={phaseKey}
        onChange={showPhase}
        spentKnown={caps.expenseScope === 'all'}
        collectedKnown={caps.payments}
        full={caps.showSummary}
        onManage={scopedPhase && clientPhases.some((p) => p.id === scopedPhase.id) ? () => phaseView.show({ id: scopedPhase.id }) : undefined}
        onAssign={openAssign()}
      />

      <div className="flex flex-col gap-4 lg:grid lg:grid-cols-12 lg:items-start lg:gap-6 xl:gap-8">
        <div className="min-w-0 space-y-4 lg:order-2 lg:col-span-8 xl:col-span-9">
          {/* What belongs to no phase is a leftover to file, not an account: no balance and no alerts are drawn from it. */}
          {phaseKey === NO_PHASE_KEY ? (
            renderModules('all')
          ) : caps.showSummary ? (
            <ClientOverview
              summary={summary}
              expenses={data.clientExpenses}
              payments={data.clientPayments}
              debts={data.clientDebts}
              workerSummary={caps.workers ? { remaining: summary.totalWorkersDue } : undefined}
              phaseBudgetRows={data.phaseBudgetRows}
              categoryBudgetRows={categoryRows}
              // Custody is given for the project, so one phase says nothing about it.
              custody={phaseKey ? {} : userBalancesSummary}
              invoices={caps.invoices ? clientInvoices : undefined}
              invoicePayments={project.payments}
              schedule={insightSchedule}
              workersAhead={caps.workers ? workersAhead : undefined}
              expenseScope={caps.expenseScope}
              onAction={openInsight}
              unavailableActions={unavailableInsights}
              onAddPayment={may.managePayments && !phaseClosed ? () => setActiveForm({ kind: 'payment', edit: null }) : undefined}
              onAddExpense={may.addExpense && !phaseClosed ? () => setActiveForm({ kind: 'expense', edit: null }) : undefined}
              loading={data.isLoading}
              afterInsights={renderModules('all')}
            />
          ) : (
            <>
              {(caps.expenseScope !== 'none' || data.currentUserBalanceInfo) && (
                <ClientPersonalSummary
                  scope={caps.expenseScope}
                  expensesTotal={summary.totalExpenses}
                  expensesCount={data.clientExpenses.length}
                  custody={data.currentUserBalanceInfo}
                />
              )}
              {renderModules('all')}
            </>
          )}
          <details open className="group rounded-lg border border-border bg-surface-panel">
            <summary className="flex min-h-14 cursor-pointer items-center justify-between gap-3 px-4 py-3 text-sm font-semibold text-fg">بيانات المشروع<ExpandMore className="shrink-0 text-fg-muted transition-transform group-open:rotate-180" sx={{ fontSize: 20 }} aria-hidden /></summary>
            <ClientDetailsCard client={client} caps={caps} collected={project.summary.totalPaid} onEdit={may.editClient ? () => setActiveForm({ kind: 'editClient' }) : undefined} className="rounded-none border-0 border-t" />
          </details>
        </div>

        <aside aria-label="إجراءات العميل وتقاريره" className="min-w-0 space-y-4 lg:order-1 lg:col-span-4 lg:sticky lg:top-4 xl:col-span-3">
          <Card padding="none" className="hidden lg:block">
            <CardHeader><div><CardTitle>إجراءات سريعة</CardTitle><CardDescription className="mt-1">تسجيل حركة جديدة على هذا العميل</CardDescription></div></CardHeader>
            <div className="space-y-2 border-t border-border p-3.5">
              <Button block variant="outline" leftIcon={<ArrowForward sx={{ fontSize: 18 }} className="ltr:rotate-180" />} onClick={() => navigate('/clients')}>العودة للعملاء</Button>
              {quickActions.map(({ key, label, Icon, run }) => <Button key={key} block variant={key === 'invoice' ? 'primary' : 'outline'} leftIcon={<Icon sx={{ fontSize: 18 }} />} onClick={run}>{label}</Button>)}
            </div>
          </Card>
          <div className="hidden lg:block">{renderModules('shortcuts')}</div>
          {caps.showSummary && phaseKey !== NO_PHASE_KEY && (
            <Card padding="none">
              <CardHeader><div><CardTitle>{!scopedPhase ? 'التقرير الشامل' : phaseClosed ? 'الكشف النهائي للمرحلة' : 'كشف المرحلة'}</CardTitle><CardDescription className="mt-1">{scopedPhase ? 'حساب هذه المرحلة ومصروفاتها ومدفوعاتها وديونها وحدها' : 'المصروفات والمدفوعات والديون وسجل العمال'}</CardDescription></div></CardHeader>
              <div className="border-t border-border p-3.5 [&>div]:gap-2 lg:[&>div]:grid-cols-1 xl:[&>div]:grid-cols-2">
              <PdfActions
                loading={pdf.pdfLoading}
                onDownload={() => (scopedAccount ? pdf.phaseStatement(scopedAccount, 'download') : pdf.download('full'))}
                onShare={() => (scopedAccount ? pdf.phaseStatement(scopedAccount, 'share') : pdf.share('full'))}
                downloadLabel="تحميل PDF"
                shareLabel={scopedPhase ? 'مشاركة الكشف' : 'مشاركة التقرير'}
              />
              </div>
            </Card>
          )}
        </aside>
      </div>

      {/* Record sheets: each exists only for a permission this person holds, and offers only the actions they may take. */}
      {caps.expenseScope !== 'none' && (
        <WhileOpen open={activeSheet === 'expenses'}><ExpensesSheet
          open={activeSheet === 'expenses'}
          loading={data.isLoading}
          onClose={closeSheet}
          client={client}
          clientExpenses={data.clientExpenses}
          phases={data.recordPhases}
          onAssignPhases={openAssign('expense')}
          systemUsers={data.systemUsers}
          globalFundStats={data.globalFundStats}
          currentUserBalanceInfo={data.currentUserBalanceInfo}
          userName={user?.displayName || data.currentUserBalanceInfo?.name || ''}
          totalExpenses={summary.totalExpenses}
          pdfLoading={pdf.pdfLoading}
          onAdd={phaseClosed ? undefined : () => setActiveForm({ kind: 'expense', edit: null })}
          onEdit={(e) => setActiveForm({ kind: 'expense', edit: e })}
          onDelete={(e) => deletes.expense(e)}
          onDownloadPdf={caps.showSummary ? () => pdf.download('expenses') : undefined}
          onSharePdf={caps.showSummary ? () => pdf.share('expenses') : undefined}
        /></WhileOpen>
      )}

      {caps.payments && (
        <WhileOpen open={activeSheet === 'payments'}><PaymentsSheet
          open={activeSheet === 'payments'}
          loading={data.isLoading}
          onClose={closeSheet}
          client={client}
          clientPayments={data.clientPayments}
          phases={data.recordPhases}
          onAssignPhases={openAssign('payment')}
          totalPaid={summary.totalPaid}
          pdfLoading={pdf.pdfLoading}
          onAdd={may.managePayments && !phaseClosed ? () => setActiveForm({ kind: 'payment', edit: null }) : undefined}
          onEdit={may.managePayments ? (p) => setActiveForm({ kind: 'payment', edit: p }) : undefined}
          onDelete={may.deletePayments ? (p) => deletes.payment(p) : undefined}
          onDownloadPdf={caps.showSummary ? () => pdf.download('payments') : undefined}
          onSharePdf={caps.showSummary ? () => pdf.share('payments') : undefined}
        /></WhileOpen>
      )}

      {caps.payments && (
        <WhileOpen open={activeSheet === 'schedule'}><ScheduleSheet
          open={activeSheet === 'schedule'}
          loading={data.isLoading}
          onClose={closeSheet}
          client={client}
          schedule={data.schedule}
          contractValue={phaseKey ? undefined : client.contractValue}
          onAdd={may.manageSchedule && !phaseClosed ? () => setActiveForm({ kind: 'milestone', edit: null }) : undefined}
          onGenerate={may.manageSchedule && !phaseClosed ? () => setActiveForm({ kind: 'generateSchedule' }) : undefined}
          onEdit={
            may.manageSchedule
              ? (id) => {
                  const edit = data.clientMilestones.find((m) => m.id === id);
                  if (edit) setActiveForm({ kind: 'milestone', edit });
                }
              : undefined
          }
          onDelete={
            may.manageSchedule
              ? (id) => {
                  const milestone = data.clientMilestones.find((m) => m.id === id);
                  if (milestone) deletes.milestone(milestone);
                }
              : undefined
          }
        /></WhileOpen>
      )}

      {caps.workers && (
        <WhileOpen open={activeSheet === 'attendance'}><AttendanceSheet
          open={activeSheet === 'attendance'}
          loading={data.isLoading}
          onClose={closeSheet}
          client={client}
          workers={onJobWorkers}
          records={scopedAttendance}
          canMark={may.manageWorkers}
          onMark={(worker, day, status) => {
            const previous = data.clientAttendance.find((r) => r.id === `${worker.id}_${day}`);
            if (status === null) {
              if (previous) void clearAttendance(previous.id).catch(() => undefined);
              return;
            }
            void markAttendance(buildAttendance({ worker, day, status, by: user?.displayName || user?.email || 'المستخدم', previous })).catch(() => undefined);
          }}
        /></WhileOpen>
      )}

      {caps.debts && (
        <WhileOpen open={activeSheet === 'debts'}><DebtsSheet
          open={activeSheet === 'debts'}
          loading={data.isLoading}
          onClose={closeSheet}
          client={client}
          clientDebts={data.clientDebts}
          phases={data.recordPhases}
          onAssignPhases={openAssign('debt')}
          totalDebts={summary.totalDebts}
          pdfLoading={pdf.pdfLoading}
          onAdd={may.manageDebts && !phaseClosed ? () => setActiveForm({ kind: 'debt', edit: null }) : undefined}
          onEdit={may.manageDebts ? (d) => setActiveForm({ kind: 'debt', edit: d }) : undefined}
          onPay={may.manageDebts ? (d) => setPayDebtId(d.id) : undefined}
          onDelete={may.deleteDebts ? (d) => deletes.debt(d) : undefined}
          onDownloadPdf={caps.showSummary ? () => pdf.download('debts') : undefined}
          onSharePdf={caps.showSummary ? () => pdf.share('debts') : undefined}
        /></WhileOpen>
      )}

      {caps.workers && (
        <WhileOpen open={activeSheet === 'workers'}><WorkersFlow
          open={activeSheet === 'workers'}
          initialWorkerId={searchParams.get('worker') ?? undefined}
          onClose={closeSheet}
          clientId={client.id}
          clientName={client.name}
          phaseName={scope.label || undefined}
          defaultPhaseId={defaultPhaseId}
          addingClosed={phaseClosed}
          entries={data.workerEntries}
          attendance={scopedAttendance}
          fundStats={data.globalFundStats}
          pdfLoading={pdf.pdfLoading}
          onDownloadPdf={caps.showSummary ? () => pdf.download('workers') : undefined}
          onSharePdf={caps.showSummary ? () => pdf.share('workers') : undefined}
          onStatementPdf={caps.showSummary ? (entry, period) => pdf.workerStatement(entry, 'download', period) : undefined}
          onShareStatement={caps.showSummary ? (entry, period) => pdf.workerStatement(entry, 'share', period) : undefined}
        /></WhileOpen>
      )}

      {caps.custody && (
        <WhileOpen open={activeSheet === 'balances'}><BalancesSheet
          open={activeSheet === 'balances'}
          onClose={closeSheet}
          client={client}
          clientUserBalances={data.clientUserBalances}
          userBalancesSummary={userBalancesSummary}
          onAdd={may.manageCustody ? (userId) => setActiveForm({ kind: 'balance', edit: null, userId }) : undefined}
          onEdit={may.manageCustody ? (b) => setActiveForm({ kind: 'balance', edit: b }) : undefined}
          onDelete={may.manageCustody ? (b) => deletes.balance(b) : undefined}
        /></WhileOpen>
      )}

      {caps.projects && (
        <>
          <WhileOpen open={activeSheet === 'phases'}><PhasesSheet
            open={activeSheet === 'phases'}
          loading={data.isLoading}
            onClose={closeSheet}
            client={client}
            phases={clientPhases}
            budgetRows={project.budgetRows}
            actualKnown={caps.expenseScope === 'all'}
            onAdd={may.manageProjects ? () => setActiveForm({ kind: 'phase', edit: null }) : undefined}
            accounts={data.phaseAccounts}
            collectedKnown={caps.payments}
            onOpen={(p) => phaseView.show({ id: p.id })}
            onAssign={openAssign()}
          /></WhileOpen>

          <WhileOpen open={activeSheet === 'boq'}><BoqSheet
            open={activeSheet === 'boq'}
          loading={data.isLoading}
            onClose={closeSheet}
            client={client}
            phases={clientPhases}
            items={data.clientBoqItems}
            categoryRows={categoryRows}
            onAdd={may.manageProjects && !phaseClosed ? () => setActiveForm({ kind: 'boq', edit: null }) : undefined}
            onEdit={may.manageProjects ? (item) => setActiveForm({ kind: 'boq', edit: item }) : undefined}
            onDelete={
              may.manageProjects
                ? (id) => {
                    const item = data.clientBoqItems.find((i) => i.id === id);
                    if (item) deletes.boqItem(item);
                  }
                : undefined
            }
          /></WhileOpen>

          <WhileOpen open={activeSheet === 'siteReports'}><SiteReportsSheet
            open={activeSheet === 'siteReports'}
          loading={data.isLoading}
            onClose={closeSheet}
            client={client}
            reports={data.clientSiteReports}
            onAdd={may.manageProjects && !phaseClosed ? () => setActiveForm({ kind: 'siteReport', edit: null }) : undefined}
            onEdit={may.manageProjects ? (r) => setActiveForm({ kind: 'siteReport', edit: r }) : undefined}
            onDelete={
              may.manageProjects
                ? (id) => {
                    const report = data.clientSiteReports.find((r) => r.id === id);
                    if (report) deletes.siteReport(report);
                  }
                : undefined
            }
          /></WhileOpen>
        </>
      )}

      <WhileOpen open={activeSheet === 'activity'}><ClientActivitySheet
        open={activeSheet === 'activity'}
        onClose={closeSheet}
        client={client}
        caps={caps}
        custodyScope={may.manageCustody ? 'all' : 'own'}
        expenses={data.clientExpenses}
        workerPayments={data.workerPayments}
        payments={data.clientPayments}
        debts={data.clientDebts}
        custodies={phaseKey ? NO_CUSTODY : data.clientUserBalances}
        siteReports={data.clientSiteReports}
        phases={phaseKey ? clientPhases.filter((p) => p.id === phaseKey) : clientPhases}
        loading={data.isLoading}
        onOpen={openFromFeed}
      /></WhileOpen>

      <WhileOpen open={activeSheet === 'statement'}><ClientStatementSheet
        open={activeSheet === 'statement'}
        onClose={closeSheet}
        client={client}
        caps={caps}
        payments={data.clientPayments}
        expenses={data.clientExpenses}
        debts={data.clientDebts}
        phases={data.recordPhases}
        loading={data.isLoading}
        onOpen={openFromFeed}
      /></WhileOpen>

      {caps.invoices && (
        <WhileOpen open={activeSheet === 'invoices'}><ClientInvoicesSheet
          open={activeSheet === 'invoices'}
          onClose={closeSheet}
          client={client}
          invoices={clientInvoices}
          payments={project.payments}
          paymentsKnown={caps.payments}
          loading={data.isLoading}
          onOpenInvoice={(id) => navigate(`/invoices/${id}`)}
          onCreate={may.manageInvoices ? () => navigate(newInvoiceLink) : undefined}
        /></WhileOpen>
      )}

      {caps.letters && (
        <WhileOpen open={activeSheet === 'letters'}><ClientLettersSheet
          open={activeSheet === 'letters'}
          onClose={closeSheet}
          client={client}
          letters={clientLetters}
          loading={data.isLoading}
          onOpenLetter={(l) => navigate(`/letters?open=${l.id}`)}
          onCreate={may.manageLetters ? () => navigate(`/letters?new=1&clientId=${clientId}`) : undefined}
        /></WhileOpen>
      )}

      {/* One phase, over the list it was opened from; then closing it and filing records under it. */}
      {viewedPhase && viewedAccount && (
        <WhileOpen open={phaseView.open}>
          <PhaseSheet
            key={`phase-${phaseView.session}`}
            open={phaseView.open}
            onClose={closePhaseView}
            client={client}
            phase={viewedPhase}
            account={viewedAccount}
            expenses={project.expenses}
            payments={project.payments}
            debts={project.debts}
            spentKnown={caps.expenseScope === 'all'}
            collectedKnown={caps.payments}
            full={caps.showSummary}
            showExpenses={caps.expenseScope !== 'none'}
            showDebts={caps.debts}
            onAddExpense={may.addExpense ? () => openFromPhase({ kind: 'expense', edit: null, phaseId: viewedPhase.id }) : undefined}
            onAddPayment={may.managePayments ? () => openFromPhase({ kind: 'payment', edit: null, phaseId: viewedPhase.id }) : undefined}
            onAddDebt={may.manageDebts ? () => openFromPhase({ kind: 'debt', edit: null, phaseId: viewedPhase.id }) : undefined}
            onOpenExpense={(e) => openFromPhase({ kind: 'expense', edit: e })}
            onOpenPayment={may.managePayments ? (p) => openFromPhase({ kind: 'payment', edit: p }) : undefined}
            onOpenDebt={may.manageDebts ? (d) => openFromPhase({ kind: 'debt', edit: d }) : undefined}
            onPayDebt={may.manageDebts ? (d) => setPayDebtId(d.id) : undefined}
            onDeleteExpense={(e) => deletes.expense(e)}
            onDeletePayment={may.deletePayments ? (p) => deletes.payment(p) : undefined}
            onDeleteDebt={may.deleteDebts ? (d) => deletes.debt(d) : undefined}
            onShowAlone={
              viewedPhase.id === phaseKey
                ? undefined
                : () => {
                    phaseView.hide();
                    setActiveSheet(null);
                    showPhase(viewedPhase.id);
                  }
            }
            onEdit={may.manageProjects ? () => openFromPhase({ kind: 'phase', edit: viewedPhase }) : undefined}
            onDelete={may.manageProjects ? () => deletes.phase(viewedPhase, phaseView.hide) : undefined}
            onStart={
              may.manageProjects
                ? async () => {
                    const today = todayDay();
                    const starts = viewedPhase.startDate?.slice(0, 10);
                    await updateProjectPhase(viewedPhase.id, {
                      status: 'in_progress',
                      startDate: starts && starts <= today ? starts : today,
                      updatedAt: new Date().toISOString(),
                    });
                  }
                : undefined
            }
            onClosePhase={may.manageProjects ? () => phaseClosing.show({ id: viewedPhase.id }) : undefined}
            onReopen={
              may.manageProjects
                ? () =>
                    deletes.ask({
                      title: `إعادة فتح مرحلة «${viewedPhase.name}»؟`,
                      description: 'تعود المرحلة مفتوحة، فتقبل المصروفات والمدفوعات وتعديل ما سُجّل فيها.',
                      details: <p>أي كشف أصدرته للمرحلة من قبل قد يختلف عن حسابها إذا تغيّرت سجلاتها بعد الفتح.</p>,
                      confirmLabel: 'إعادة الفتح',
                      tone: 'primary',
                      onConfirm: () => reopenProjectPhase(viewedPhase.id),
                    })
                : undefined
            }
            onAssign={openAssign(undefined, viewedPhase.id)}
            pdfLoading={pdf.pdfLoading}
            onDownloadPdf={caps.showSummary ? () => pdf.phaseStatement(viewedAccount, 'download') : undefined}
            onSharePdf={caps.showSummary ? () => pdf.phaseStatement(viewedAccount, 'share') : undefined}
          />
        </WhileOpen>
      )}
      {viewedPhase && viewedAccount && may.manageProjects && (
        <WhileOpen open={phaseClosing.open}>
          <ClosePhaseSheet
            key={`close-${phaseClosing.session}`}
            open={phaseClosing.open}
            account={viewedAccount}
            unassignedCount={data.looseCount}
            spentKnown={caps.expenseScope === 'all'}
            collectedKnown={caps.payments}
            full={caps.showSummary}
            onClose={() => {
              if (!assigning.open) phaseClosing.hide();
            }}
            onAssign={openAssign(undefined, viewedPhase.id)}
            onConfirm={(closing) => closeProjectPhase(viewedPhase.id, closing)}
          />
        </WhileOpen>
      )}
      <WhileOpen open={assigning.open}>
        <AssignPhaseSheet
          key={`assign-${assigning.session}`}
          open={assigning.open}
          onClose={assigning.hide}
          client={client}
          phases={data.recordPhases}
          records={movable}
          initialKind={assigning.value?.kind}
          initialPhaseId={assigning.value?.phaseId}
          onAssign={assignPhase}
        />
      </WhileOpen>

      {/* Forms (open over the sheets) */}
      {activeForm?.kind === 'payment' && may.managePayments && (
        <PaymentFormSheet
          edit={activeForm.edit}
          clientId={client.id}
          phases={data.recordPhases}
          defaultPhaseId={activeForm.phaseId ?? defaultPhaseId}
          readOnlyNotice={activeForm.edit ? existingRecordPhaseProblem(activeForm.edit, data.recordPhases) : null}
          onClose={dismissForm}
          onSubmit={(values, operation) => saves.savePayment(activeForm.edit, values, operation)}
          onDelete={may.deletePayments && activeForm.edit ? () => deletes.payment(activeForm.edit!, true) : undefined}
          receiptPanel={
            activeForm.edit && (
              <ReceiptPanel
                payment={receipt.live(activeForm.edit)}
                busy={receipt.busyId === activeForm.edit.id}
                canIssue={receipt.canIssue}
                onDownload={() => void receipt.issue(activeForm.edit!, 'download')}
                onShare={() => void receipt.issue(activeForm.edit!, 'share')}
              />
            )
          }
        />
      )}

      {activeForm?.kind === 'expense' && (
        <ExpenseFormSheet
          edit={activeForm.edit}
          clientId={client.id}
          clientWorkers={project.workers}
          clientPhases={data.recordPhases}
          defaultPhaseId={activeForm.phaseId ?? defaultPhaseId}
          currentUserBalanceInfo={data.currentUserBalanceInfo}
          userName={user?.displayName || data.currentUserBalanceInfo?.name || ''}
          // The warning follows the custody this screen shows (the person's custody on this client), else their general fund.
          fundStats={
            !activeForm.edit || activeForm.edit.userId === user?.id
              ? data.currentUserBalanceInfo?.exact
                ? data.currentUserBalanceInfo
                : data.globalFundStats
              : null
          }
          fundLabel={data.currentUserBalanceInfo?.exact ? 'عهدتك على هذا المشروع' : 'عهدتك العامة'}
          fundOriginalAmount={activeForm.edit?.amount || 0}
          canLinkWorker={access.can('workers.manage')}
          // A closed expense, one in a closed phase, or one this person may not change, opens read-only and says why.
          readOnlyNotice={
            activeForm.edit
              ? expenseReadOnlyNotice(
                  activeForm.edit,
                  access.canEditExpense(activeForm.edit),
                  existingRecordPhaseProblem(activeForm.edit, data.recordPhases),
                )
              : null
          }
          review={
            activeForm.edit
              ? {
                  canDecide: access.can('expenses.edit.all') && !isExpenseLocked(activeForm.edit),
                  onApprove: async () => {
                    await approveExpenses([activeForm.edit!.id]);
                    dismissForm();
                  },
                  onReject: async (reason) => {
                    await rejectExpense(activeForm.edit!.id, reason);
                    dismissForm();
                  },
                }
              : undefined
          }
          onClose={dismissForm}
          onSubmit={(values, operation) => saves.saveExpense(activeForm.edit, values, operation)}
          onDelete={
            activeForm.edit && access.canDeleteExpense(activeForm.edit) && !existingRecordPhaseProblem(activeForm.edit, data.recordPhases)
              ? () => deletes.expense(activeForm.edit!, true)
              : undefined
          }
        />
      )}

      {activeForm?.kind === 'debt' && may.manageDebts && (
        <DebtFormSheet
          edit={activeForm.edit}
          clientId={client.id}
          phases={data.recordPhases}
          defaultPhaseId={activeForm.phaseId ?? defaultPhaseId}
          readOnlyNotice={activeForm.edit ? existingRecordPhaseProblem(activeForm.edit, data.recordPhases) : null}
          onClose={dismissForm}
          onSubmit={(values) => saves.saveDebt(activeForm.edit, values)}
          onDelete={may.deleteDebts && activeForm.edit && !existingRecordPhaseProblem(activeForm.edit, data.recordPhases) ? () => deletes.debt(activeForm.edit!, true) : undefined}
        />
      )}

      {caps.debts && may.manageDebts && (
        <DebtPaySheet
          open={!!payingDebt}
          debt={payingDebt}
          state={payingState}
          onClose={() => setPayDebtId(null)}
          onPay={(debt, amount, options) => payStandaloneDebt(debt.id, amount, options)}
        />
      )}

      {activeForm?.kind === 'balance' && may.manageCustody && (
        <BalanceFormSheet
          edit={activeForm.edit}
          systemUsers={data.systemUsers}
          userBalancesSummary={userBalancesSummary}
          defaultUserId={activeForm.userId}
          onClose={dismissForm}
          onSubmit={(values) => saves.saveBalance(activeForm.edit, values)}
          onDelete={activeForm.edit ? () => deletes.balance(activeForm.edit!, true) : undefined}
        />
      )}

      {activeForm?.kind === 'phase' && may.manageProjects && (
        <PhaseFormSheet
          edit={activeForm.edit}
          nextOrder={clientPhases.length + 1}
          onClose={dismissForm}
          onSubmit={(values) => saves.savePhase(activeForm.edit, values)}
        />
      )}

      {activeForm?.kind === 'boq' && may.manageProjects && (
        <BoqFormSheet
          edit={activeForm.edit}
          phases={clientPhases}
          defaultPhaseId={defaultPhaseId}
          onClose={dismissForm}
          onSubmit={(values) => saves.saveBoq(activeForm.edit, values)}
        />
      )}

      {activeForm?.kind === 'milestone' && may.manageSchedule && (
        <MilestoneFormSheet
          edit={activeForm.edit}
          clientId={client.id}
          phases={data.recordPhases}
          defaultPhaseId={defaultPhaseId}
          nextOrder={project.milestones.length + 1}
          suggestedAmount={unscheduled > 0 ? unscheduled : undefined}
          onClose={dismissForm}
          onSubmit={(values) => saves.saveMilestone(activeForm.edit, values)}
          onDelete={activeForm.edit ? () => deletes.milestone(activeForm.edit!) : undefined}
        />
      )}

      {activeForm?.kind === 'generateSchedule' && may.manageSchedule && (
        <GenerateScheduleSheet
          suggestedTotal={Math.max(0, unscheduled)}
          contractValue={client.contractValue}
          existingCount={project.milestones.length}
          onClose={dismissForm}
          onSubmit={(drafts) => saves.saveSchedule(drafts, defaultPhaseId)}
        />
      )}

      {activeForm?.kind === 'siteReport' && may.manageProjects && (
        <SiteReportFormSheet
          edit={activeForm.edit}
          clientId={client.id}
          phases={data.recordPhases}
          defaultPhaseId={defaultPhaseId}
          onClose={dismissForm}
          onSubmit={(values) => saves.saveSiteReport(activeForm.edit, values)}
        />
      )}

      {activeForm?.kind === 'editClient' && may.editClient && (
        <EditClientFormSheet
          client={client}
          onClose={dismissForm}
          onSubmit={(values) => saves.saveClient(values)}
          onDelete={may.deleteClient ? () => deletes.client(client) : undefined}
        />
      )}

      {canEditProfit && (
        <ProfitRuleModal
          open={activeForm?.kind === 'profit'}
          onClose={closeProfit}
          percentage={profitPercentage}
          onPercentageChange={setProfitPercentage}
          base={profitBase}
          onBaseChange={setProfitBase}
          totals={{ totalExpenses: project.summary.totalExpenses, totalPaid: project.summary.totalPaid }}
          onSave={() => saves.saveProfit(profitPercentage, profitBase)}
        />
      )}

      {deletes.modal}
      {!phaseClosed && <QuickAddFab initialClientId={client.id} initialPhaseId={defaultPhaseId} />}
    </PageShell>
    </PhaseScopeContext.Provider>
  );
};
