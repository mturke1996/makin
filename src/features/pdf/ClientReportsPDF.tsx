// @ts-nocheck
import React from 'react';
import { Document, View } from '@react-pdf/renderer';
import { Text } from './PdfText';
import './pdfFonts';
import type { Client, Expense, Payment, StandaloneDebt, Worker } from '../../types';
import { expenseCategories, expenseHasQuantityLine, formatCurrencyDisplay, formatExpenseNotesOnly, formatQuantityWithUnit } from '../../core/utils-formatters';
import { buildWorkerLedgers, summarizeWorkerLedgers } from '../../core/finance/workerLedger';
import { sumMoney } from '../../core/finance/money';
import { APPROVAL_LABEL, approvalCounts, approvalStatusOf } from '../../core/finance/expenseApproval';
import { budgetState, type CategoryBudgetRow } from '../../core/finance/budgetStatus';
import { monthlyFlow } from '../../core/finance/monthlyFlow';
import type { PhaseBudgetRow } from '../../core/finance/projectBudget';
import { groupByPhase } from '../../core/finance/clientRecords';
import { NO_PHASE_KEY, accountRecordCount, PHASE_STATUS_LABELS, isPhaseClosed, phaseKeyOf, type PhaseAccount, type PhaseAccounts } from '../../core/finance/projectPhases';
import { milestoneStatusLabel, type MilestoneRow, type PaymentSchedule } from '../../core/finance/paymentSchedule';
import { ar, arDate } from './arabicPDF';
import { getPdfBrand } from './pdfBrand';
import { PDF_FONT_FAMILY, PDF_NUM_FONT } from './pdfFonts';
import {
  INK,
  countWord,
  decimalsFor,
  PdfAmount,
  PdfBreakdown,
  PdfDocTitle,
  PdfInfoCard,
  PdfNotesBox,
  PdfPage,
  PdfSectionHeading,
  PdfStatement,
  PdfStatementClosing,
  PdfSummaryStrip,
  makePdfStyles,
  onLine,
  pdfInfo,
} from './pdfKit';
import { PdfMeter, PdfMonthlyFlow } from './PdfCharts';
import { PdfTable, type PdfColumn } from './PdfTable';
import { useLabel } from './pdfI18n';
import { shareOfTotal, usedPercentLabel } from './pdfPercent';
import { workerSummaryRow } from './workerReportModel';
import { WorkerStatementPages } from './WorkerStatementPDF';

const REC = { one: 'سجل واحد', two: 'سجلان', few: 'سجلات', many: 'سجلاً' };
const PAYW = { one: 'دفعة واحدة', two: 'دفعتان', few: 'دفعات', many: 'دفعة' };
const DEBTW = { one: 'دين واحد', two: 'دينان', few: 'ديون', many: 'ديناً' };
const PHASEW = { one: 'مرحلة واحدة', two: 'مرحلتان', few: 'مراحل', many: 'مرحلة' };
const WORKW = { one: 'عامل واحد', two: 'عاملان', few: 'عمال', many: 'عاملاً' };
const catLabel = (cat: string) => (expenseCategories as any)[cat] || cat;
const PAY_LABEL: Record<string, string> = { cash: 'نقداً', check: 'شيك', bank_transfer: 'تحويل بنكي', credit_card: 'بطاقة ائتمان', mobile_payment: 'دفع إلكتروني' };
const payLabel = (m: string) => PAY_LABEL[m] || m;

const ymd = () => new Date().toISOString().slice(0, 10).replace(/-/g, '');
const docRef = (prefix: string, client: Client) => `MK-${prefix}-${ymd()}-${String(client.id).slice(-4).toUpperCase()}`;

/** «من 12/06/2026 إلى 23/10/2026» for a list of dated records. */
function periodOf(days: (string | undefined)[]): string | undefined {
  const valid = days.filter(Boolean).map((d) => String(d).slice(0, 10)).sort();
  if (valid.length === 0) return undefined;
  const [first, last] = [valid[0], valid[valid.length - 1]];
  // In words: a dash between two dates is read from either side on a right-to-left page.
  return first === last ? arDate(first) : `من ${arDate(first)} إلى ${arDate(last)}`;
}

/** A statement reads from the oldest record to the newest; records of one day keep the order they were entered in. */
const inOrder = <T extends { createdAt?: string }>(items: T[], date: (item: T) => string | undefined): T[] =>
  [...items].sort((a, b) => String(date(a) ?? '').slice(0, 10).localeCompare(String(date(b) ?? '').slice(0, 10)) || String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? '')));
const expensesInOrder = (items: Expense[]) => inOrder(items, (e) => e.date);
const paymentsInOrder = (items: Payment[]) => inOrder(items, (p) => p.paymentDate);
const debtsInOrder = (items: StandaloneDebt[]) => inOrder(items, (d) => d.date);

/** Largest groups first; the long tail is folded into «أخرى» so the chart stays readable. */
function topGroups(entries: Map<string, number>, max = 6) {
  const sorted = [...entries.entries()].map(([label, amount]) => ({ label, amount })).sort((a, b) => b.amount - a.amount);
  if (sorted.length <= max) return sorted;
  const head = sorted.slice(0, max - 1);
  const rest = sorted.slice(max - 1).reduce((sum, r) => sum + r.amount, 0);
  return [...head, { label: 'أخرى', amount: rest }];
}

const sumBy = <T,>(items: T[], pick: (item: T) => string, amount: (item: T) => number) => {
  const map = new Map<string, number>();
  for (const item of items) map.set(pick(item), (map.get(pick(item)) ?? 0) + amount(item));
  return map;
};

const EXP_COLS: PdfColumn[] = [
  { key: 'date', label: 'التاريخ', flex: 0.85, kind: 'date' },
  { key: 'desc', label: 'البيان', flex: 2.6, kind: 'stack', bold: true },
  { key: 'qty', label: 'الكمية', flex: 1.1, kind: 'stack' },
  { key: 'notes', label: 'ملاحظات', flex: 1.4, kind: 'text' },
  { key: 'amount', label: 'المبلغ', flex: 1, kind: 'money', bold: true },
];

const expenseRow = (e: Expense) => ({
  date: arDate(e.date),
  // An expense still waiting for approval, or sent back, says so; an approved one carries no mark.
  desc: { t: e.description, s: [catLabel(e.category), e.workerName, approvalStatusOf(e) === 'approved' ? '' : APPROVAL_LABEL[approvalStatusOf(e)]].filter(Boolean).join('  ·  ') },
  qty: expenseHasQuantityLine(e) ? { t: formatQuantityWithUnit(e.quantity!, e.unit), s: `بسعر ${formatCurrencyDisplay(e.unitPrice!)}` } : { t: '—' },
  notes: formatExpenseNotesOnly(e.notes) || '—',
  amount: e.amount,
});

const PAY_COLS: PdfColumn[] = [
  { key: 'date', label: 'التاريخ', flex: 0.9, kind: 'date' },
  { key: 'method', label: 'طريقة الدفع', flex: 1.1, kind: 'text' },
  { key: 'notes', label: 'ملاحظات', flex: 2.2, kind: 'text' },
  { key: 'by', label: 'سجّلها', flex: 1.1, kind: 'text' },
  { key: 'amount', label: 'المبلغ', flex: 1, kind: 'money', bold: true },
];

const paymentRow = (p: Payment) => ({ date: arDate(p.paymentDate), method: payLabel(p.paymentMethod), notes: p.notes || '—', by: p.createdBy || '—', amount: p.amount });

const DEBT_COLS: PdfColumn[] = [
  { key: 'desc', label: 'الدين', flex: 2.4, kind: 'stack', bold: true },
  { key: 'due', label: 'الاستحقاق', flex: 0.9, kind: 'date' },
  { key: 'amount', label: 'القيمة', flex: 1, kind: 'money' },
  { key: 'paid', label: 'المسدد', flex: 1, kind: 'money' },
  { key: 'remaining', label: 'المتبقي', flex: 1, kind: 'money', bold: true },
];

const debtRow = (d: StandaloneDebt) => ({
  desc: { t: d.description, s: d.partyName },
  due: d.dueDate ? arDate(d.dueDate) : '—',
  amount: d.amount,
  paid: d.paidAmount || 0,
  remaining: d.remainingAmount,
});

/** Budget against spending: a phase or a category per row, with where it stands and how much of it is used. */
const BUDGET_COLS: PdfColumn[] = [
  { key: 'item', label: 'البند', flex: 2.4, kind: 'stack', bold: true },
  { key: 'budget', label: 'الميزانية', flex: 1, kind: 'money' },
  { key: 'actual', label: 'الفعلي', flex: 1, kind: 'money' },
  { key: 'left', label: 'المتبقي', flex: 1, kind: 'money', bold: true },
  { key: 'used', label: 'المستهلك', flex: 0.9, kind: 'meter' },
];

const usedMeter = (budget: number, actual: number) => ({ label: usedPercentLabel(actual, budget), ratio: budget > 0 ? actual / budget : null, state: budgetState(budget, actual) });

const BUDGET_STATE_LABEL = { over: 'تجاوز', near: 'قارب النفاد', unbudgeted: 'بلا تقدير', ok: '', none: '' } as const;

const phaseBudgetRow = (r: PhaseBudgetRow) => {
  const state = budgetState(r.budget, r.actual);
  return {
    item: { t: r.phase.name, s: BUDGET_STATE_LABEL[state] || undefined },
    budget: r.budget,
    actual: r.actual,
    left: r.variance,
    used: usedMeter(r.budget, r.actual),
  };
};

const categoryBudgetRow = (r: CategoryBudgetRow) => ({
  item: { t: r.label, s: BUDGET_STATE_LABEL[r.state] || undefined },
  budget: r.budget,
  actual: r.actual,
  left: r.state === 'unbudgeted' ? 0 : r.variance,
  used: usedMeter(r.budget, r.actual),
});

/** The agreed payment schedule: what was agreed, by when, how much of it is covered. */
const SCHEDULE_COLS: PdfColumn[] = [
  { key: 'n', label: '#', flex: 0.35, kind: 'num' },
  { key: 'item', label: 'الدفعة', flex: 2.1, kind: 'stack', bold: true },
  { key: 'due', label: 'الاستحقاق', flex: 0.9, kind: 'date' },
  { key: 'amount', label: 'القيمة', flex: 1, kind: 'money' },
  { key: 'covered', label: 'المحصّل', flex: 1, kind: 'money' },
  { key: 'remaining', label: 'المتبقي', flex: 1, kind: 'money', bold: true },
];

const scheduleRow = (r: MilestoneRow, i: number) => ({
  n: String(i + 1),
  item: { t: r.milestone.title, s: milestoneStatusLabel(r) },
  due: arDate(r.milestone.dueDate),
  amount: r.milestone.amount,
  covered: r.covered,
  remaining: r.remaining,
});

const WORKER_COLS: PdfColumn[] = [
  { key: 'name', label: 'العامل', flex: 2, kind: 'stack', bold: true },
  { key: 'state', label: 'الحالة', flex: 1.5, kind: 'stack' },
  { key: 'agreed', label: 'الاتفاق', flex: 1, kind: 'money' },
  { key: 'paid', label: 'المدفوع', flex: 1, kind: 'money' },
  { key: 'due', label: 'المتبقي', flex: 1, kind: 'money', bold: true },
];

const workerRow = (entry) => {
  const r = workerSummaryRow(entry);
  return { name: { t: r.name, s: r.job }, state: { t: r.account, s: r.work }, agreed: r.agreed, paid: r.paid, due: r.due };
};

/** What each phase collected and spent. The sum of the rows is the client's own totals, to the thousandth. */
const phaseCols = (withDebts: boolean): PdfColumn[] => [
  { key: 'item', label: 'المرحلة', flex: 2.4, kind: 'stack', bold: true },
  { key: 'collected', label: 'المحصّل', flex: 1, kind: 'money' },
  { key: 'spent', label: 'المصروف', flex: 1, kind: 'money' },
  { key: 'net', label: 'الفرق', flex: 1, kind: 'money', bold: true },
  ...(withDebts ? [{ key: 'debts', label: 'الديون المتبقية', flex: 1, kind: 'money' as const }] : []),
];

/** «مغلقة في 12/10/2026», or the state alone for a phase that is not closed. */
const phaseStateText = (a: PhaseAccount) =>
  !a.phase ? 'لم تُحدَّد مرحلتها' : isPhaseClosed(a.phase) && a.phase.closedAt ? `أُغلقت في ${arDate(a.phase.closedAt)}` : PHASE_STATUS_LABELS[a.phase.status];

const phaseRow = (a: PhaseAccount) => ({ item: { t: a.name, s: phaseStateText(a) }, collected: a.collected, spent: a.spent, net: a.net, debts: a.debts });

const hasRecords = (a: PhaseAccount) => accountRecordCount(a) > 0;

/** The phases that hold records, then what belongs to none; empty when the project has no phases or nothing is filed under them. */
const phaseSections = (phases?: PhaseAccounts): PhaseAccount[] =>
  phases && phases.rows.some(hasRecords) ? [...phases.rows, phases.unassigned].filter(hasRecords) : [];

const phaseListOf = (phases?: PhaseAccounts) => (phases?.rows ?? []).map((a) => a.phase!);

/** The records of one section, by the same rule that built its totals. */
const recordsOf = <T extends { phaseId?: string | null; clientId?: string }>(items: T[], a: PhaseAccount, phases?: PhaseAccounts) =>
  items.filter((i) => phaseKeyOf(i, phaseListOf(phases)) === (a.phase?.id ?? NO_PHASE_KEY));

/** Where a phase begins inside a longer report: its name and state, and its own figures on the far side. */
const PhaseBand = ({ account: a, first }: { account: PhaseAccount; first: boolean }) => {
  const lb = useLabel();
  const decimals = decimalsFor([a.collected, a.spent, a.net, a.debts]);
  const figures = [
    { label: 'المحصّل', amount: a.collected, color: INK.success },
    { label: 'المصروف', amount: a.spent, color: INK.danger },
    { label: 'الفرق', amount: a.net, color: a.net < 0 ? INK.danger : INK.text },
    ...(a.debts > 0 ? [{ label: 'الديون المتبقية', amount: a.debts, color: INK.warning }] : []),
  ];
  return (
    <View
      wrap={false}
      bookmark={a.name}
      style={{ flexShrink: 0, marginTop: first ? 18 : 26, flexDirection: 'row-reverse', alignItems: 'flex-start', gap: 14, paddingTop: 7, paddingBottom: 9, paddingHorizontal: 11, backgroundColor: INK.panel, borderTopWidth: 1.2, borderTopColor: INK.gold }}
    >
      <View style={{ flex: 1, alignItems: 'flex-end' }}>
        <Text style={{ fontSize: 12, fontWeight: 'bold', color: INK.text, textAlign: 'right', lineHeight: 1.35, fontFamily: PDF_FONT_FAMILY, ...onLine(10, 12) }}>{ar(a.name)}</Text>
        <Text style={{ marginTop: 2, fontSize: 7.8, color: INK.muted, textAlign: 'right', fontFamily: PDF_FONT_FAMILY }}>{ar(phaseStateText(a))}</Text>
      </View>
      {figures.map((f) => (
        <View key={f.label} style={{ width: figures.length > 3 ? 74 : 82, alignItems: 'flex-end' }}>
          <Text style={{ fontSize: 7.4, color: INK.muted, textAlign: 'right', fontFamily: PDF_FONT_FAMILY, ...onLine(10, 7.4) }}>{ar(lb(f.label))}</Text>
          <PdfAmount amount={f.amount} decimals={decimals} size={10} color={f.color} bare containerStyle={onLine(12, 10, PDF_NUM_FONT)} />
        </View>
      ))}
    </View>
  );
};

const amountTotal = (items: { amount: number }[]) => ({ amount: sumMoney(items.map((i) => i.amount)) });
const debtTotals = (items: StandaloneDebt[]) => ({
  amount: sumMoney(items.map((d) => d.amount)),
  paid: sumMoney(items.map((d) => d.paidAmount || 0)),
  remaining: sumMoney(items.map((d) => d.remainingAmount)),
});

/** The total under a list of records. One record is its own total. */
const totalRow = <T,>(items: T[], totalsOf: (items: T[]) => Record<string, number>) => (items.length > 1 ? { label: 'الإجمالي', values: totalsOf(items) } : undefined);

/** «كشف المصروفات · العميل · المرحلة» on the slim header of the pages after the first. */
const runTitle = (title: string, client: Client, scopeName?: string) => [title, client.name, scopeName].filter(Boolean).join('  ·  ');

/** A list of records printed phase by phase, each with its own total; one plain table when nothing is filed under a phase. */
const PhasedTable = ({ s, heading, items, phases, columns, toRow, words, totalsOf = amountTotal, closing }: any) => {
  const groups = groupByPhase(items, phaseListOf(phases), (i: any) => i.amount);
  if (!groups.some((g) => g.key !== NO_PHASE_KEY)) {
    return <PdfTable s={s} heading={heading} hint={countWord(items.length, words)} columns={columns} rows={items.map(toRow)} footer={totalRow(items, totalsOf)} closing={closing} />;
  }
  return (
    <>
      {groups.map((g, i) => (
        <PdfTable
          key={g.key}
          s={s}
          heading={g.label!}
          hint={countWord(g.count, words)}
          columns={columns}
          rows={g.items.map(toRow)}
          footer={totalRow(g.items, totalsOf)}
          closing={i === groups.length - 1 ? closing : undefined}
        />
      ))}
    </>
  );
};

/** Breakdown rows by phase, in the project's order. */
const phaseShares = (items: any[], phases?: PhaseAccounts) => {
  const groups = groupByPhase(items, phaseListOf(phases), (i) => i.amount);
  return groups.some((g) => g.key !== NO_PHASE_KEY) ? groups.map((g) => ({ label: g.label!, amount: g.total })) : [];
};

/** `scopeName` is the one phase the document is about, when it is not about the whole project. */
const ClientCard = ({ s, client, period, scopeName }: { s: any; client: Client; period?: string; scopeName?: string }) => (
  <PdfInfoCard
    s={s}
    items={[
      { label: 'المشروع / العميل', value: client.name },
      { label: 'المرحلة', value: scopeName },
      { label: 'الهاتف', value: client.phone },
      { label: 'العنوان', value: client.address },
      { label: 'الفترة', value: period },
    ]}
  />
);

const Breakdown = ({ s, title, hint, groups, color }: any) =>
  groups.length > 1 ? (
    <View wrap={false}>
      <PdfSectionHeading s={s}>{title}</PdfSectionHeading>
      {hint ? <Text style={{ fontSize: 7.8, color: INK.faint, textAlign: 'right', marginBottom: 6, fontFamily: PDF_FONT_FAMILY }}>{ar(hint)}</Text> : null}
      <PdfBreakdown rows={groups} color={color} />
    </View>
  ) : null;

/* ═══ Expenses ═══ */
export const ExpensesPDF: React.FC<{ client: Client; expenses: Expense[]; total: number; phases?: PhaseAccounts; scopeName?: string }> = ({ client, expenses, total, phases, scopeName }) => {
  const B = getPdfBrand();
  const s = makePdfStyles(B);
  const ref = docRef('EXP', client);
  const groups = topGroups(sumBy(expenses, (e) => catLabel(e.category), (e) => e.amount));
  const average = expenses.length ? total / expenses.length : 0;
  const awaiting = approvalCounts(expenses);
  return (
    <Document {...pdfInfo(B, ['كشف المصروفات', client.name, scopeName])}>
      <PdfPage B={B} s={s} letterhead runningTitle={runTitle('كشف المصروفات', client, scopeName)} docRef={ref}>
        <PdfDocTitle s={s} titleAr="كشف المصروفات" meta={[{ label: 'المرجع', value: ref }, { label: 'تاريخ الإصدار', value: arDate(new Date().toISOString()) }]} />
        <ClientCard s={s} client={client} period={periodOf(expenses.map((e) => e.date))} scopeName={scopeName} />
        <PdfSummaryStrip
          s={s}
          cells={[
            {
              label: 'إجمالي المصروفات',
              value: total,
              color: INK.danger,
              accent: true,
              hint: awaiting.pending > 0 ? `منها ${formatCurrencyDisplay(awaiting.pendingAmount)} بانتظار الاعتماد` : undefined,
            },
            { label: 'عدد السجلات', value: expenses.length, count: true },
            { label: 'متوسط السجل', value: average },
            { label: 'أكبر تصنيف', value: groups[0]?.label ?? '—', count: true, hint: groups[0] && total > 0 ? `${shareOfTotal(groups.map((g) => g.amount))[0]} بالمئة من الإجمالي` : undefined },
          ]}
        />
        <Breakdown s={s} title="توزيع المصروفات حسب التصنيف" groups={groups} color={INK.text} />
        <Breakdown s={s} title="توزيع المصروفات حسب المرحلة" groups={phaseShares(expenses, phases)} color={INK.text} />
        <PhasedTable s={s} heading="تفاصيل المصروفات" items={expensesInOrder(expenses)} phases={phases} columns={EXP_COLS} toRow={expenseRow} words={REC} closing={<PdfStatementClosing />} />
      </PdfPage>
    </Document>
  );
};

/* ═══ Payments ═══ */
export const PaymentsPDF: React.FC<{ client: Client; payments: Payment[]; total: number; phases?: PhaseAccounts; scopeName?: string }> = ({ client, payments, total, phases, scopeName }) => {
  const B = getPdfBrand();
  const s = makePdfStyles(B);
  const ref = docRef('PAY', client);
  const groups = topGroups(sumBy(payments, (p) => payLabel(p.paymentMethod), (p) => p.amount));
  const last = [...payments].sort((a, b) => String(b.paymentDate).localeCompare(String(a.paymentDate)))[0];
  return (
    <Document {...pdfInfo(B, ['كشف المدفوعات', client.name, scopeName])}>
      <PdfPage B={B} s={s} letterhead runningTitle={runTitle('كشف المدفوعات', client, scopeName)} docRef={ref}>
        <PdfDocTitle s={s} titleAr="كشف المدفوعات" meta={[{ label: 'المرجع', value: ref }, { label: 'تاريخ الإصدار', value: arDate(new Date().toISOString()) }]} />
        <ClientCard s={s} client={client} period={periodOf(payments.map((p) => p.paymentDate))} scopeName={scopeName} />
        <PdfSummaryStrip
          s={s}
          cells={[
            { label: 'إجمالي المدفوعات', value: total, color: INK.success, accent: true },
            { label: 'عدد الدفعات', value: payments.length, count: true },
            { label: 'متوسط الدفعة', value: payments.length ? total / payments.length : 0 },
            { label: 'آخر دفعة', value: last ? arDate(last.paymentDate) : '—', count: true, hint: last ? formatCurrencyDisplay(last.amount) : undefined },
          ]}
        />
        <Breakdown s={s} title="توزيع المدفوعات حسب الطريقة" groups={groups} color={INK.success} />
        <Breakdown s={s} title="توزيع المدفوعات حسب المرحلة" groups={phaseShares(payments, phases)} color={INK.success} />
        <PhasedTable s={s} heading="تفاصيل الدفعات" items={paymentsInOrder(payments)} phases={phases} columns={PAY_COLS} toRow={paymentRow} words={PAYW} closing={<PdfStatementClosing />} />
      </PdfPage>
    </Document>
  );
};

/* ═══ Workers ═══ */
export const WorkersPDF: React.FC<{ client: Client; workers: Worker[]; expenses: Expense[]; scopeName?: string }> = ({ client, workers, expenses, scopeName }) => {
  const B = getPdfBrand();
  const s = makePdfStyles(B);
  const ref = docRef('WRK', client);
  const entries = buildWorkerLedgers(workers, expenses);
  const totals = summarizeWorkerLedgers(entries.map((entry) => entry.ledger));
  return (
    <Document {...pdfInfo(B, ['كشف العمال والمقاولين', client.name, scopeName])}>
      <PdfPage B={B} s={s} letterhead runningTitle={runTitle('كشف العمال والمقاولين', client, scopeName)} docRef={ref}>
        <PdfDocTitle s={s} titleAr="كشف العمال والمقاولين" meta={[{ label: 'المرجع', value: ref }, { label: 'تاريخ الإصدار', value: arDate(new Date().toISOString()) }]} />
        <ClientCard s={s} client={client} scopeName={scopeName} />
        <PdfSummaryStrip
          s={s}
          cells={[
            { label: 'إجمالي الاتفاقيات', value: totals.agreed },
            { label: 'المدفوع للعمال', value: totals.paid, color: INK.success, accent: true },
            { label: 'المستحق للعمال', value: totals.owed, color: INK.danger, accent: true },
            ...(totals.overpaid > 0 ? [{ label: 'زيادة مدفوعة', value: totals.overpaid, color: INK.warning }] : []),
          ]}
        />
        <PdfTable s={s} heading="العمال والمقاولون" hint={countWord(entries.length, WORKW)} columns={WORKER_COLS} rows={entries.map(workerRow)} closing={<PdfStatementClosing />} />
      </PdfPage>
      {entries.map((entry) => (
        <WorkerStatementPages key={entry.worker.id} client={client} entry={entry} />
      ))}
    </Document>
  );
};

/* ═══ Debts ═══ */
export const DebtsPDF: React.FC<{ client: Client; debts: StandaloneDebt[]; total: number; phases?: PhaseAccounts; scopeName?: string }> = ({ client, debts, total, phases, scopeName }) => {
  const B = getPdfBrand();
  const s = makePdfStyles(B);
  const ref = docRef('DBT', client);
  // Exact to the thousandth, and a record saved without a paid amount counts as nothing paid (not NaN).
  const value = sumMoney(debts.map((d) => d.amount));
  const paid = sumMoney(debts.map((d) => d.paidAmount || 0));
  return (
    <Document {...pdfInfo(B, ['كشف الديون', client.name, scopeName])}>
      <PdfPage B={B} s={s} letterhead runningTitle={runTitle('كشف الديون', client, scopeName)} docRef={ref}>
        <PdfDocTitle s={s} titleAr="كشف الديون" meta={[{ label: 'المرجع', value: ref }, { label: 'تاريخ الإصدار', value: arDate(new Date().toISOString()) }]} />
        <ClientCard s={s} client={client} scopeName={scopeName} />
        <PdfSummaryStrip
          s={s}
          cells={[
            { label: 'المتبقي', value: total, color: INK.warning, accent: true },
            { label: 'إجمالي الديون', value },
            { label: 'المسدد', value: paid, color: INK.success },
            { label: 'عدد الديون', value: debts.length, count: true },
          ]}
        />
        <PhasedTable s={s} heading="تفاصيل الديون" items={debtsInOrder(debts)} phases={phases} columns={DEBT_COLS} toRow={debtRow} words={DEBTW} totalsOf={debtTotals} closing={<PdfStatementClosing />} />
      </PdfPage>
    </Document>
  );
};

/* ═══ One phase ═══ */
export interface PhaseStatementPDFProps {
  client: Client;
  account: PhaseAccount;
  /** The records of this phase only. */
  expenses: Expense[];
  payments: Payment[];
  debts: StandaloneDebt[];
}

/**
 * The statement of one phase on its own, to hand to the client: its account, its budget, and every expense and payment
 * filed under it. A closed phase prints as its final statement, with the closing day and two signatures.
 */
export const PhaseStatementPDF: React.FC<PhaseStatementPDFProps> = ({ client, account: a, expenses, payments, debts }) => {
  const B = getPdfBrand();
  const s = makePdfStyles(B);
  const phase = a.phase!;
  const closed = isPhaseClosed(phase);
  const ref = docRef('PHS', phase as unknown as Client);
  const title = closed ? 'الكشف النهائي للمرحلة' : 'كشف مرحلة';
  const groups = topGroups(sumBy(expenses, (e) => catLabel(e.category), (e) => e.amount));
  const balance = a.account.remaining;
  const over = a.budget > 0 && a.spent > a.budget;
  const awaiting = approvalCounts(expenses);
  const baseLabel = a.account.profitBase === 'payments' ? 'من المدفوعات' : 'من المصروفات';
  const notes = [
    awaiting.pending > 0 ? `في المصروفات ${formatCurrencyDisplay(awaiting.pendingAmount)} بانتظار الاعتماد.` : '',
    closed && a.openDebtsCount > 0 ? 'بقيت على المرحلة ديون لم تُسدد كاملة وقت إصدار هذا الكشف، ويتغير رصيدها بسدادها.' : '',
    !closed ? 'المرحلة ما زالت مفتوحة، وقد يتغير حسابها حتى إغلاقها.' : '',
    phase.closeNote || '',
  ].filter(Boolean);
  return (
    <Document {...pdfInfo(B, [title, phase.name, client.name])}>
      <PdfPage B={B} s={s} letterhead runningTitle={`${title}: ${phase.name}  ·  ${client.name}`} docRef={ref}>
        <PdfDocTitle s={s} titleAr={title} subject={phase.name} meta={[{ label: 'المرجع', value: ref }, { label: 'تاريخ الإصدار', value: arDate(new Date().toISOString()) }]} />
        <PdfInfoCard
          s={s}
          items={[
            { label: 'المشروع / العميل', value: client.name },
            { label: 'الهاتف', value: client.phone },
            { label: 'العنوان', value: client.address },
            { label: 'حالة المرحلة', value: PHASE_STATUS_LABELS[phase.status] },
            { label: 'تاريخ البدء', value: phase.startDate ? arDate(phase.startDate) : undefined },
            closed
              ? { label: 'تاريخ الإغلاق', value: phase.closedAt ? arDate(phase.closedAt) : undefined }
              : { label: 'النهاية المتوقعة', value: phase.endDate ? arDate(phase.endDate) : undefined },
            { label: 'فترة الحركات', value: periodOf([a.firstDay, a.lastDay]) },
          ]}
        />

        <PdfSectionHeading s={s}>حساب المرحلة</PdfSectionHeading>
        <PdfStatement
          lines={[
            { label: 'المدفوعات المحصّلة من العميل', sign: '+', amount: a.collected, color: INK.success, note: countWord(a.collectedCount, PAYW) },
            { label: 'المصروفات', sign: '−', amount: a.spent, color: INK.danger, note: countWord(a.spentCount, REC) },
            ...(a.debts > 0 ? [{ label: 'الديون المتبقية', sign: '−', amount: a.debts, color: INK.warning, note: countWord(a.openDebtsCount, DEBTW) }] : []),
            ...(a.account.profitPercentage > 0 ? [{ label: 'النسبة المتفق عليها', sign: '−', amount: a.account.profit, note: `${a.account.profitPercentage} بالمئة ${baseLabel}` }] : []),
          ]}
          net={{ label: balance < 0 ? 'عجز المرحلة' : 'رصيد المرحلة', amount: balance, color: balance < 0 ? INK.danger : undefined }}
        />

        {a.budget > 0 ? (
          <View wrap={false}>
            <PdfSectionHeading s={s}>ميزانية المرحلة</PdfSectionHeading>
            <PdfSummaryStrip
              s={s}
              cells={[
                { label: 'الميزانية', value: a.budget },
                { label: 'المصروف', value: a.spent },
                { label: over ? 'تجاوز الميزانية' : 'المتبقي من الميزانية', value: Math.abs(a.budgetLeft), color: over ? INK.danger : INK.success },
                { label: 'المستهلك', value: usedPercentLabel(a.spent, a.budget), count: true },
              ]}
            />
            <PdfMeter ratio={a.spent / a.budget} state={budgetState(a.budget, a.spent)} />
          </View>
        ) : null}

        <Breakdown s={s} title="توزيع المصروفات حسب التصنيف" groups={groups} color={INK.text} />
        {expenses.length > 0 ? <PdfTable s={s} heading="المصروفات" hint={countWord(expenses.length, REC)} columns={EXP_COLS} rows={expensesInOrder(expenses).map(expenseRow)} footer={totalRow(expenses, amountTotal)} /> : null}
        {payments.length > 0 ? <PdfTable s={s} heading="المدفوعات" hint={countWord(payments.length, PAYW)} columns={PAY_COLS} rows={paymentsInOrder(payments).map(paymentRow)} footer={totalRow(payments, amountTotal)} /> : null}
        {debts.length > 0 ? <PdfTable s={s} heading="الديون" hint={countWord(debts.length, DEBTW)} columns={DEBT_COLS} rows={debtsInOrder(debts).map(debtRow)} footer={totalRow(debts, debtTotals)} /> : null}

        {notes.length > 0 ? (
          <PdfNotesBox s={s}>
            {notes.map((n) => (
              <Text key={n} style={s.notesTxt}>
                {ar(n)}
              </Text>
            ))}
          </PdfNotesBox>
        ) : null}
        <PdfStatementClosing signers={closed ? [{ role: 'اعتماد الإدارة', name: phase.closedBy }, { role: 'العميل', name: client.name }] : undefined} />
      </PdfPage>
    </Document>
  );
};

/* ═══ Full report ═══ */
interface FullReportPDFProps {
  client: Client;
  expenses: Expense[];
  payments: Payment[];
  debts: StandaloneDebt[];
  workers: Worker[];
  /** Phase budgets and the estimate by category, when the viewer sees every expense. */
  budget?: { phases: PhaseBudgetRow[]; categories: CategoryBudgetRow[] };
  /** The agreed payment schedule, when the viewer sees the payments that cover it. */
  schedule?: PaymentSchedule;
  /** The account of each phase. With it the records are printed phase by phase; without it, as one list. */
  phases?: PhaseAccounts;
  summary: {
    totalPaid: number; profit: number; profitPercentage: number; profitBase?: 'expenses' | 'payments';
    totalExpenses: number; totalDebts: number; totalObligations: number;
    remaining: number; totalWorkersAgreed: number; totalWorkersPaid: number; totalWorkersDue: number;
    clientDeficit?: number; agreedPercentageDeficit?: number; requiredCollection?: number;
  };
}

export const FullReportPDF: React.FC<FullReportPDFProps> = ({ client, expenses, payments, debts, workers, budget, schedule, phases, summary }) => {
  const B = getPdfBrand();
  const s = makePdfStyles(B);
  const ref = docRef('RPT', client);
  const workerEntries = buildWorkerLedgers(workers, expenses);
  const workerTotals = summarizeWorkerLedgers(workerEntries.map((entry) => entry.ledger));
  const groups = topGroups(sumBy(expenses, (e) => catLabel(e.category), (e) => e.amount));
  const sections = phaseSections(phases);
  const flow = monthlyFlow(payments, expenses);
  // The part that ends the report carries the signatures with it, so that they never stand alone on a page.
  const lastPart = workers.length > 0 ? 'workers' : sections.length === 0 && debts.length > 0 ? 'debts' : schedule && schedule.rows.length > 0 ? 'schedule' : null;
  const baseLabel = summary.profitBase === 'payments' ? 'من المدفوعات' : 'من المصروفات';

  return (
    <Document {...pdfInfo(B, ['التقرير الشامل', client.name])} pageMode="useOutlines">
      <PdfPage B={B} s={s} letterhead runningTitle={`التقرير الشامل  ·  ${client.name}`} docRef={ref}>
        <PdfDocTitle s={s} titleAr="التقرير الشامل" meta={[{ label: 'المرجع', value: ref }, { label: 'تاريخ الإصدار', value: arDate(new Date().toISOString()) }]} />
        <ClientCard s={s} client={client} period={periodOf([...expenses.map((e) => e.date), ...payments.map((p) => p.paymentDate)])} />

        <PdfSectionHeading s={s}>ملخص الحساب</PdfSectionHeading>
        <PdfStatement
          lines={[
            { label: 'المدفوعات المحصّلة من العميل', sign: '+', amount: summary.totalPaid, color: INK.success, note: countWord(payments.length, PAYW) },
            { label: 'المصروفات', sign: '−', amount: summary.totalExpenses, color: INK.danger, note: countWord(expenses.length, REC) },
            ...(summary.totalDebts > 0 ? [{ label: 'الديون المتبقية', sign: '−', amount: summary.totalDebts, color: INK.warning, note: countWord(debts.length, DEBTW) }] : []),
            ...(summary.profitPercentage > 0 ? [{ label: 'النسبة المتفق عليها', sign: '−', amount: summary.profit, note: `${summary.profitPercentage} بالمئة ${baseLabel}` }] : []),
          ]}
          net={{ label: summary.remaining < 0 ? 'العجز' : 'الصافي المتبقي', amount: summary.remaining, color: summary.remaining < 0 ? INK.danger : undefined }}
        />
        {workerTotals.owed > 0 ? (
          <Text style={{ fontSize: 8.2, color: INK.muted, textAlign: 'right', marginBottom: 4, fontFamily: PDF_FONT_FAMILY }}>
            {ar(`مستحقات عمال لم تُسدَّد بعد: ${formatCurrencyDisplay(workerTotals.owed)}، وهي غير محتسبة في الصافي أعلاه.`)}
          </Text>
        ) : null}
        {(summary.agreedPercentageDeficit ?? 0) > 0 ? (
          <Text style={{ fontSize: 8.2, color: INK.warning, textAlign: 'right', marginBottom: 4, fontFamily: PDF_FONT_FAMILY }}>
            {ar(`عجز النسبة المتفق عليها: ${formatCurrencyDisplay(summary.agreedPercentageDeficit)}`)}
          </Text>
        ) : null}

        {flow.months.length > 1 ? (
          <View wrap={false}>
            <PdfSectionHeading s={s}>المحصّل والمصروف شهرياً</PdfSectionHeading>
            <PdfMonthlyFlow flow={flow} />
          </View>
        ) : null}

        <Breakdown s={s} title="توزيع المصروفات حسب التصنيف" groups={groups} color={INK.text} />

        {sections.length > 0 && phases ? (
          <>
            <PdfTable
              s={s}
              heading="ملخص المراحل"
              hint={countWord(phases.rows.length, PHASEW)}
              columns={phaseCols(phases.totals.debts > 0)}
              rows={[...phases.rows, ...(hasRecords(phases.unassigned) ? [phases.unassigned] : [])].map(phaseRow)}
              footer={{ label: 'الإجمالي', values: { collected: phases.totals.collected, spent: phases.totals.spent, net: phases.totals.net, debts: phases.totals.debts } }}
            />
            <Text style={{ marginTop: 2, fontSize: 7.8, color: INK.faint, textAlign: 'right', fontFamily: PDF_FONT_FAMILY }}>
              {ar(['الفرق هو المحصّل ناقص المصروف', summary.profitPercentage > 0 ? 'قبل النسبة المتفق عليها' : '', summary.totalDebts > 0 ? 'دون الديون' : ''].filter(Boolean).join('، ') + '.')}
            </Text>
          </>
        ) : null}

        {budget && budget.phases.some((r) => r.budget > 0) ? (
          <PdfTable
            s={s}
            heading="الميزانية مقابل الفعلي حسب المرحلة"
            hint={countWord(budget.phases.length, PHASEW)}
            columns={BUDGET_COLS}
            rows={budget.phases.filter((r) => r.budget > 0 || r.actual > 0).map(phaseBudgetRow)}
          />
        ) : null}
        {budget && budget.categories.length > 0 ? (
          <PdfTable s={s} heading="التقدير مقابل الفعلي حسب التصنيف" columns={BUDGET_COLS} rows={budget.categories.map(categoryBudgetRow)} />
        ) : null}

        {sections.map((a, i) => {
          const spent = recordsOf(expenses, a, phases);
          const collected = recordsOf(payments, a, phases);
          const owed = recordsOf(debts, a, phases);
          const band = <PhaseBand account={a} first={i === 0} />;
          return (
            <React.Fragment key={a.id || NO_PHASE_KEY}>
              {spent.length > 0 ? <PdfTable s={s} lead={band} heading="المصروفات" hint={countWord(spent.length, REC)} columns={EXP_COLS} rows={expensesInOrder(spent).map(expenseRow)} footer={totalRow(spent, amountTotal)} /> : null}
              {collected.length > 0 ? <PdfTable s={s} lead={spent.length > 0 ? undefined : band} heading="المدفوعات" hint={countWord(collected.length, PAYW)} columns={PAY_COLS} rows={paymentsInOrder(collected).map(paymentRow)} footer={totalRow(collected, amountTotal)} /> : null}
              {owed.length > 0 ? <PdfTable s={s} lead={spent.length + collected.length > 0 ? undefined : band} heading="الديون" hint={countWord(owed.length, DEBTW)} columns={DEBT_COLS} rows={debtsInOrder(owed).map(debtRow)} footer={totalRow(owed, debtTotals)} /> : null}
            </React.Fragment>
          );
        })}
        {sections.length === 0 && expenses.length > 0 ? (
          <PdfTable s={s} heading="المصروفات" hint={countWord(expenses.length, REC)} columns={EXP_COLS} rows={expensesInOrder(expenses).map(expenseRow)} footer={totalRow(expenses, amountTotal)} />
        ) : null}
        {sections.length === 0 && payments.length > 0 ? (
          <PdfTable s={s} heading="المدفوعات" hint={countWord(payments.length, PAYW)} columns={PAY_COLS} rows={paymentsInOrder(payments).map(paymentRow)} footer={totalRow(payments, amountTotal)} />
        ) : null}
        {schedule && schedule.rows.length > 0 ? (
          <PdfTable
            s={s}
            heading="جدول الدفعات"
            hint={[countWord(schedule.rows.length, PAYW), schedule.overdueAmount > 0 ? `المتأخر ${formatCurrencyDisplay(schedule.overdueAmount)}` : ''].filter(Boolean).join('  ·  ')}
            columns={SCHEDULE_COLS}
            rows={schedule.rows.map(scheduleRow)}
            closing={lastPart === 'schedule' ? <PdfStatementClosing /> : undefined}
          />
        ) : null}
        {sections.length === 0 && debts.length > 0 ? (
          <PdfTable s={s} heading="الديون" hint={countWord(debts.length, DEBTW)} columns={DEBT_COLS} rows={debtsInOrder(debts).map(debtRow)} footer={totalRow(debts, debtTotals)} closing={lastPart === 'debts' ? <PdfStatementClosing /> : undefined} />
        ) : null}
        {workers.length > 0 ? (
          <PdfTable s={s} heading="العمال والمقاولون" hint={countWord(workers.length, WORKW)} columns={WORKER_COLS} rows={workerEntries.map(workerRow)} closing={<PdfStatementClosing />} />
        ) : null}
        {lastPart ? null : <PdfStatementClosing />}
      </PdfPage>
      {workerEntries.map((entry) => (
        <WorkerStatementPages key={`worker-${entry.worker.id}`} client={client} entry={entry} />
      ))}
    </Document>
  );
};
