import { useMemo, useState } from 'react';
import { Add, Delete, Edit, Lock, LockOutlined, ReceiptLong, Restore, Visibility } from '../../../../design-system/icons';
import { Amount, Badge, Button, EmptyState, IconButton, Segmented, Sheet } from '../../../../design-system/primitives';
import { useAccess } from '../../../../core/access/useAccess';
import {
  EMPTY_DEBT_QUERY,
  EMPTY_EXPENSE_QUERY,
  EMPTY_PAYMENT_QUERY,
  expenseSerials,
  filterDebts,
  filterExpenses,
  filterPayments,
  formatDayText,
  groupRecords,
  limitGroups,
} from '../../../../core/finance/clientRecords';
import { PHASE_STATUS_LABELS, isPhaseClosed, isPhaseOpen, type PhaseAccount } from '../../../../core/finance/projectPhases';
import type { Client, Expense, Payment, ProjectPhase, StandaloneDebt } from '../../../../types';
import { LedgerGroup, PdfActions } from '../LedgerParts';
import { countPhrase } from '../moduleCopy';
import { ProfileCallout } from '../profileUi';
import { DebtRecordRow } from '../records/DebtRecordRow';
import { ExpenseRow } from '../records/ExpenseRow';
import { PaymentRow, paymentMethodLabel } from '../records/PaymentRow';
import { expenseCategoryLabel } from '../records/recordLabels';
import { groupTitle, ShowMore } from '../records/RecordsList';
import { usePagedLimit } from '../records/useRecordsView';
import { PhaseAccountPanel } from './PhaseAccountPanel';
import { PHASE_STATUS_TONE, phaseDates } from './phaseText';

type Tab = 'expenses' | 'payments' | 'debts';

const EMPTY_TITLE: Record<Tab, string> = {
  expenses: 'لا مصروفات في هذه المرحلة',
  payments: 'لا مدفوعات في هذه المرحلة',
  debts: 'لا ديون على هذه المرحلة',
};

interface PhaseSheetProps {
  open: boolean;
  onClose: () => void;
  client: Pick<Client, 'name'>;
  phase: ProjectPhase;
  account: PhaseAccount;
  /** The client's expenses, payments and debts this person may list; the sheet keeps those of this phase. */
  expenses: Expense[];
  payments: Payment[];
  debts: StandaloneDebt[];
  /** Whether those lists are everything there is, so their totals are real figures. */
  spentKnown: boolean;
  collectedKnown: boolean;
  full: boolean;
  showExpenses: boolean;
  showDebts: boolean;
  /** The actions below are omitted when this person may not take them. */
  onAddExpense?: () => void;
  onAddPayment?: () => void;
  onAddDebt?: () => void;
  onOpenExpense: (expense: Expense) => void;
  onOpenPayment?: (payment: Payment) => void;
  onOpenDebt?: (debt: StandaloneDebt) => void;
  /** Paying a debt off stays possible in a closed phase. */
  onPayDebt?: (debt: StandaloneDebt) => void;
  onDeleteExpense: (expense: Expense) => void;
  onDeletePayment?: (payment: Payment) => void;
  onDeleteDebt?: (debt: StandaloneDebt) => void;
  /** Shows the client page for this phase alone. Omitted when it already does. */
  onShowAlone?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  /** Turns a planned or paused phase into an open one. */
  onStart?: () => Promise<void>;
  onClosePhase?: () => void;
  onReopen?: () => void;
  onAssign?: () => void;
  pdfLoading: boolean;
  onDownloadPdf?: () => void;
  onSharePdf?: () => void;
}

/** One phase of the project on its own: its account, its records, its statement, and opening or closing it. */
export function PhaseSheet({
  open,
  onClose,
  client,
  phase,
  account,
  expenses,
  payments,
  debts,
  spentKnown,
  collectedKnown,
  full,
  showExpenses,
  showDebts,
  onAddExpense,
  onAddPayment,
  onAddDebt,
  onOpenExpense,
  onOpenPayment,
  onOpenDebt,
  onPayDebt,
  onDeleteExpense,
  onDeletePayment,
  onDeleteDebt,
  onShowAlone,
  onEdit,
  onDelete,
  onStart,
  onClosePhase,
  onReopen,
  onAssign,
  pdfLoading,
  onDownloadPdf,
  onSharePdf,
}: PhaseSheetProps) {
  const access = useAccess();
  const closed = isPhaseClosed(phase);
  const isOpen = isPhaseOpen(phase);
  const [picked, setTab] = useState<Tab>('expenses');
  const [starting, setStarting] = useState(false);

  // The newest first, as in the record sheets.
  const myExpenses = useMemo(
    () => filterExpenses(expenses, { ...EMPTY_EXPENSE_QUERY, phase: phase.id }, { categoryLabel: expenseCategoryLabel, phases: [phase] }),
    [expenses, phase],
  );
  const myPayments = useMemo(
    () => filterPayments(payments, { ...EMPTY_PAYMENT_QUERY, phase: phase.id }, { methodLabel: paymentMethodLabel, phases: [phase] }),
    [payments, phase],
  );
  const myDebts = useMemo(() => filterDebts(debts, { ...EMPTY_DEBT_QUERY, phase: phase.id }, { phases: [phase] }), [debts, phase]);
  const tabs = [
    showExpenses && { value: 'expenses' as const, label: spentKnown ? 'المصروفات' : 'مصروفاتي', count: myExpenses.length },
    collectedKnown && { value: 'payments' as const, label: 'المدفوعات', count: myPayments.length },
    showDebts && { value: 'debts' as const, label: 'الديون', count: myDebts.length },
  ].filter((t): t is { value: Tab; label: string; count: number } => !!t);
  const tab = tabs.some((t) => t.value === picked) ? picked : (tabs[0]?.value ?? 'expenses');
  const serials = useMemo(() => expenseSerials(expenses), [expenses]);
  const { limit, more } = usePagedLimit(`${phase.id}|${tab}`);
  const expensePage = useMemo(
    () => limitGroups(groupRecords(myExpenses, (e) => e.date, (e) => e.amount, 'month'), limit),
    [myExpenses, limit],
  );
  const paymentPage = useMemo(
    () => limitGroups(groupRecords(myPayments, (p) => p.paymentDate, (p) => p.amount, 'month'), limit),
    [myPayments, limit],
  );

  const start = async () => {
    if (!onStart || starting) return;
    setStarting(true);
    try {
      await onStart();
    } catch {
      /* toasted by the store */
    } finally {
      setStarting(false);
    }
  };

  const dates = phaseDates(phase);
  const empty = tabs.find((t) => t.value === tab)?.count === 0;
  const canClose = !closed && phase.status !== 'planned' && !!onClosePhase;
  // The button follows the records shown: a debt is added from the debts, a payment from the payments.
  const adders = closed
    ? []
    : [
        onAddExpense && { key: 'expenses', label: 'إضافة مصروف', run: onAddExpense },
        onAddPayment && { key: 'payments', label: 'إضافة دفعة', run: onAddPayment },
        onAddDebt && { key: 'debts', label: 'إضافة دين', run: onAddDebt },
      ].filter((a): a is { key: Tab; label: string; run: () => void } => !!a);
  const main = adders.find((a) => a.key === tab);
  const shownAdders = main ? [main, ...adders.filter((a) => a !== main)].slice(0, 2) : adders.slice(0, 2);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={phase.name}
      subtitle={client.name}
      maxWidth="lg"
      headerAction={
        onEdit || onDelete ? (
          <div className="flex">
            {onEdit && (
              <IconButton label="تعديل المرحلة" onClick={onEdit}>
                <Edit sx={{ fontSize: 20 }} />
              </IconButton>
            )}
            {onDelete && (
              <IconButton label="حذف المرحلة" onClick={onDelete}>
                <Delete sx={{ fontSize: 20 }} />
              </IconButton>
            )}
          </div>
        ) : undefined
      }
      footer={
        shownAdders.length > 0 ? (
          <div className={shownAdders.length === 2 ? 'grid grid-cols-2 gap-3' : undefined}>
            {shownAdders.map((a, index) => (
              <Button key={a.key} block variant={index === 0 ? 'primary' : 'outline'} leftIcon={<Add sx={{ fontSize: 20 }} />} onClick={a.run}>
                {a.label}
              </Button>
            ))}
          </div>
        ) : undefined
      }
    >
      <div className="min-h-[50vh] space-y-4 px-4 pb-8 pt-4 lg:px-6">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Badge dot tone={PHASE_STATUS_TONE[phase.status]}>
            {PHASE_STATUS_LABELS[phase.status]}
          </Badge>
          {dates && <span className="text-xs tabular-nums text-fg-muted">{dates}</span>}
          {account.pendingCount > 0 && <Badge tone="warning">بانتظار الاعتماد: {account.pendingCount}</Badge>}
        </div>

        {closed && (
          <ProfileCallout
            tone="info"
            icon={<LockOutlined sx={{ fontSize: 22 }} />}
            title={phase.closedAt ? `أُغلقت في ${formatDayText(phase.closedAt)}${phase.closedBy ? ` بواسطة ${phase.closedBy}` : ''}` : 'هذه المرحلة مغلقة'}
            action={
              onReopen ? (
                <Button size="sm" variant="outline" className="min-h-11" leftIcon={<Restore sx={{ fontSize: 18 }} />} onClick={onReopen}>
                  إعادة الفتح
                </Button>
              ) : undefined
            }
          >
            {phase.closeNote || 'سجلاتها محفوظة للاطلاع، ولا يُضاف إليها ولا يُعدَّل فيها حتى يُعاد فتحها.'}
          </ProfileCallout>
        )}
        {!closed && !isOpen && onStart && (
          <ProfileCallout
            tone="info"
            icon={<LockOutlined sx={{ fontSize: 22 }} />}
            title={phase.status === 'planned' ? 'لم تبدأ هذه المرحلة بعد' : 'هذه المرحلة متوقفة'}
            action={
              <Button size="sm" className="min-h-11" loading={starting} onClick={start}>
                {phase.status === 'planned' ? 'بدء المرحلة' : 'استئناف المرحلة'}
              </Button>
            }
          >
            المرحلة المفتوحة تظهر أولاً عند تسجيل مصروف أو دفعة. يمكن فتح أكثر من مرحلة معاً.
          </ProfileCallout>
        )}

        <PhaseAccountPanel account={account} spentKnown={spentKnown} collectedKnown={collectedKnown} full={full} />

        {phase.notes && <p className="whitespace-pre-line rounded-lg bg-surface-sunken px-4 py-3 text-sm leading-relaxed text-fg-subtle">{phase.notes}</p>}

        {onDownloadPdf && onSharePdf && (
          <PdfActions
            loading={pdfLoading}
            onDownload={onDownloadPdf}
            onShare={onSharePdf}
            downloadLabel={closed ? 'الكشف النهائي PDF' : 'كشف المرحلة PDF'}
            shareLabel="مشاركة الكشف"
          />
        )}
        {(onShowAlone || onAssign || canClose) && (
          <div className="grid gap-3 sm:grid-cols-2">
            {onShowAlone && (
              <Button block variant="outline" leftIcon={<Visibility sx={{ fontSize: 18 }} />} onClick={onShowAlone}>
                عرض صفحة المرحلة وحدها
              </Button>
            )}
            {onAssign && (
              <Button block variant="outline" onClick={onAssign}>
                نقل سجلات إلى المرحلة
              </Button>
            )}
            {canClose && (
              <Button block variant="outline" leftIcon={<Lock sx={{ fontSize: 18 }} />} onClick={onClosePhase}>
                إغلاق المرحلة
              </Button>
            )}
          </div>
        )}

        <section aria-label="سجلات المرحلة" className="space-y-4 pt-2">
          {tabs.length > 1 ? (
            <Segmented<Tab> aria-label="سجلات المرحلة" value={tab} onChange={setTab} options={tabs} />
          ) : (
            <h3 className="text-base font-bold text-fg">{tabs[0]?.label}</h3>
          )}
          {empty ? (
            <EmptyState
              Icon={ReceiptLong}
              title={EMPTY_TITLE[tab]}
              description={
                closed
                  ? 'أُغلقت المرحلة دون أن يُسجَّل فيها شيء من هذا النوع.'
                  : onAssign
                    ? 'أضف سجلاً جديداً من الأسفل، أو انقل إليها سجلات مسجلة من قبل.'
                    : 'ما يُسجَّل على هذه المرحلة يظهر هنا مرتباً بالأشهر.'
              }
            />
          ) : tab === 'debts' ? (
            <LedgerGroup title="الديون" count={countPhrase('debts', myDebts.length)} trailing={<Amount amount={account.debts} tone="danger" />}>
              {myDebts.map((d) => (
                <DebtRecordRow key={d.id} debt={d} locked={closed} onEdit={onOpenDebt} onPay={onPayDebt} onDelete={onDeleteDebt} />
              ))}
            </LedgerGroup>
          ) : tab === 'expenses' ? (
            expensePage.groups.map((group) => (
              <LedgerGroup key={group.key} title={groupTitle(group)} count={countPhrase('expenses', group.count)} trailing={<Amount amount={group.total} />}>
                {group.items.map((e) => (
                  <ExpenseRow
                    key={e.id}
                    expense={e}
                    serial={serials.get(e.id) ?? 0}
                    showAuthor={spentKnown}
                    authorRole={null}
                    canEdit={!closed && access.canEditExpense(e)}
                    canDelete={!closed && access.canDeleteExpense(e)}
                    onEdit={onOpenExpense}
                    onDelete={onDeleteExpense}
                  />
                ))}
              </LedgerGroup>
            ))
          ) : (
            paymentPage.groups.map((group) => (
              <LedgerGroup key={group.key} title={groupTitle(group)} count={countPhrase('payments', group.count)} trailing={<Amount amount={group.total} tone="success" />}>
                {group.items.map((p) => (
                  <PaymentRow key={p.id} payment={p} locked={closed} onEdit={onOpenPayment} onDelete={onDeletePayment} />
                ))}
              </LedgerGroup>
            ))
          )}
          <ShowMore hidden={tab === 'expenses' ? expensePage.hidden : tab === 'payments' ? paymentPage.hidden : 0} onMore={more} />
        </section>
      </div>
    </Sheet>
  );
}
