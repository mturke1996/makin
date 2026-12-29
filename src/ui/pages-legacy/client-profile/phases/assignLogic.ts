import { getStatusLabel } from '../../../../core/utils-formatters';
import {
  addToFacetEntries,
  amountSearchText,
  compareRecords,
  dayOf,
  debtPartyKey,
  formatDayText,
  inRange,
  matchesSearch,
  monthOf,
  toFacetList,
  toPhaseFacets,
  type DateRange,
  type FacetEntry,
  type FacetOption,
} from '../../../../core/finance/clientRecords';
import { sumMoney } from '../../../../core/finance/money';
import {
  isAccountKind,
  isPhaseClosed,
  phaseKeyLabel,
  phaseKeyOf,
  phaseOf,
  suggestPhaseByDate,
  type PhaseAssignment,
  type PhaseRecordKind,
} from '../../../../core/finance/projectPhases';
import type { Expense, Invoice, Payment, ProjectPhase, StandaloneDebt, Worker } from '../../../../types';
import { paymentMethodLabel } from '../records/PaymentRow';
import { expenseCategoryLabel } from '../records/recordLabels';

/** The records this person may file under a phase, by kind. A kind they may not move is left out. */
export interface AssignRecords {
  expense?: readonly Expense[];
  payment?: readonly Payment[];
  debt?: readonly StandaloneDebt[];
  worker?: readonly Worker[];
  invoice?: readonly Invoice[];
}

export const ASSIGN_KINDS: readonly PhaseRecordKind[] = ['expense', 'payment', 'debt', 'worker', 'invoice'];

/** How each kind is named on the screen, and what its records are grouped by in the filter. */
export const ASSIGN_COPY: Record<PhaseRecordKind, { plural: string; search: string; filed: string; group: string }> = {
  expense: { plural: 'المصروفات', search: 'ابحث في المصروفات', filed: 'كل المصروفات موزعة على مراحلها', group: 'التصنيف' },
  payment: { plural: 'المدفوعات', search: 'ابحث في المدفوعات', filed: 'كل المدفوعات موزعة على مراحلها', group: 'طريقة الدفع' },
  debt: { plural: 'الديون', search: 'ابحث في الديون', filed: 'كل الديون موزعة على مراحلها', group: 'الطرف' },
  worker: { plural: 'العمال', search: 'ابحث في العمال', filed: 'كل اتفاقات العمال موزعة على مراحلها', group: 'نوع العمل' },
  invoice: { plural: 'الفواتير', search: 'ابحث في الفواتير', filed: 'كل الفواتير موزعة على مراحلها', group: 'الحالة' },
};

/** One movable record, of any kind, as the distribution screen shows it. */
export interface AssignRow {
  kind: PhaseRecordKind;
  id: string;
  title: string;
  /** Category, payment method, what the debt is for, the worker's trade or the invoice's state. */
  detail: string;
  /** What the filter groups it by. */
  groupKey: string;
  groupLabel: string;
  date: string;
  createdAt: string;
  amount: number;
  /** The phase it is in now, or null. */
  phase: ProjectPhase | null;
  /** Part of the account of a closed phase: it stays where it is until the phase is opened again. */
  frozen: boolean;
  /** The one phase whose dates hold the day of this record, when it has no phase yet. */
  suggested: ProjectPhase | null;
  /** More text the search looks in. */
  extra: readonly unknown[];
}

export type AssignSource =
  | { kind: 'expense'; item: Expense }
  | { kind: 'payment'; item: Payment }
  | { kind: 'debt'; item: StandaloneDebt }
  | { kind: 'worker'; item: Worker }
  | { kind: 'invoice'; item: Invoice };

type Described = Pick<AssignRow, 'title' | 'detail' | 'groupKey' | 'groupLabel' | 'date' | 'amount' | 'extra'>;

function describe(source: AssignSource): Described {
  switch (source.kind) {
    case 'expense': {
      const e = source.item;
      const label = expenseCategoryLabel(e.category);
      return { title: e.description, detail: label, groupKey: e.category, groupLabel: label, date: e.date, amount: e.amount, extra: [e.notes, e.invoiceNumber, e.supplierName, e.workerName, e.createdBy] };
    }
    case 'payment': {
      const p = source.item;
      const label = paymentMethodLabel(p.paymentMethod);
      return { title: label, detail: p.notes || '', groupKey: p.paymentMethod, groupLabel: label, date: p.paymentDate, amount: p.amount, extra: [p.receiptNumber, p.createdBy] };
    }
    case 'debt': {
      const d = source.item;
      return { title: d.partyName, detail: d.description, groupKey: debtPartyKey(d), groupLabel: d.partyName, date: d.date, amount: d.amount, extra: [d.notes, d.createdBy] };
    }
    case 'worker': {
      const w = source.item;
      const trade = w.jobType?.trim() || 'عامل / مقاول';
      return { title: w.name, detail: trade, groupKey: trade, groupLabel: trade, date: w.startDate || w.createdAt, amount: w.totalAmount, extra: [w.phone, w.notes] };
    }
    case 'invoice': {
      const i = source.item;
      const label = getStatusLabel(i.status);
      return { title: `فاتورة ${i.invoiceNumber}`, detail: label, groupKey: i.status, groupLabel: label, date: i.issueDate, amount: i.total, extra: [i.notes, ...i.items.map((item) => item.description)] };
    }
  }
}

export function toAssignRow(source: AssignSource, phases: readonly ProjectPhase[]): AssignRow {
  const phase = phaseOf(source.item, phases);
  const described = describe(source);
  return {
    kind: source.kind,
    id: source.item.id,
    createdAt: source.item.createdAt,
    ...described,
    phase,
    frozen: !!phase && isPhaseClosed(phase) && isAccountKind(source.kind),
    suggested: phase ? null : suggestPhaseByDate(described.date, phases),
  };
}

/** Every record of one kind, newest first. */
export const assignRows = (records: AssignRecords, kind: PhaseRecordKind, phases: readonly ProjectPhase[]): AssignRow[] =>
  ((records[kind] ?? []) as readonly AssignSource['item'][])
    .map((item) => toAssignRow({ kind, item } as AssignSource, phases))
    .sort(compareRecords<AssignRow>('newest', (r) => dayOf(r.date), (r) => r.amount));

export interface AssignQuery {
  search: string;
  /** Keys of the kind's own grouping; empty keeps them all. */
  groups: readonly string[];
  /** A phase id, `none`, or empty for every phase. */
  phase: string;
  range: DateRange;
}

const phaseKey = (r: AssignRow) => phaseKeyOf({ phaseId: r.phase?.id }, r.phase ? [r.phase] : []);

function rowMatches(r: AssignRow, q: AssignQuery, skip?: 'groups' | 'phase'): boolean {
  if (skip !== 'groups' && q.groups.length > 0 && !q.groups.includes(r.groupKey)) return false;
  if (skip !== 'phase' && q.phase && phaseKey(r) !== q.phase) return false;
  if (!inRange(dayOf(r.date), q.range)) return false;
  return matchesSearch(q.search, () => [r.title, r.detail, r.groupLabel, amountSearchText(r.amount), formatDayText(r.date), ...r.extra]);
}

export const filterAssignRows = (rows: readonly AssignRow[], q: AssignQuery): AssignRow[] => rows.filter((r) => rowMatches(r, q));

/** The choices of the phase and group filters, each counting what it would leave given the other filters. */
export function assignFacets(rows: readonly AssignRow[], q: AssignQuery, phases: readonly ProjectPhase[]): { phases: FacetOption[]; groups: FacetOption[] } {
  const byPhase = new Map<string, FacetEntry>();
  const byGroup = new Map<string, FacetEntry>();
  const groupNames = new Map(rows.map((r) => [r.groupKey, r.groupLabel]));
  for (const r of rows) {
    if (rowMatches(r, q, 'phase')) addToFacetEntries(byPhase, phaseKey(r), phaseKeyLabel(phaseKey(r), phases), r.amount);
    if (rowMatches(r, q, 'groups')) addToFacetEntries(byGroup, r.groupKey, r.groupLabel, r.amount);
  }
  return { phases: toPhaseFacets(byPhase, q.phase, phases), groups: toFacetList(byGroup, q.groups, (key) => groupNames.get(key) ?? key) };
}

export interface PhaseSuggestion {
  phase: ProjectPhase;
  ids: string[];
  total: number;
}

/** The unassigned records whose day falls inside exactly one phase, grouped by that phase in the project's order. */
export function groupSuggestions(rows: readonly AssignRow[], phases: readonly ProjectPhase[]): PhaseSuggestion[] {
  return phases
    .map((phase) => {
      const mine = rows.filter((r) => r.suggested?.id === phase.id);
      return { phase, ids: mine.map((r) => r.id), total: sumMoney(mine.map((r) => r.amount)) };
    })
    .filter((s) => s.ids.length > 0);
}

/** The records of a selection that the target would really move: not frozen, and not already there. */
export function movableRows(rows: readonly AssignRow[], selected: ReadonlySet<string>, targetId: string | null): AssignRow[] {
  return rows.filter((r) => selected.has(r.id) && !r.frozen && (r.phase?.id ?? null) !== targetId);
}

export const toChanges = (rows: readonly AssignRow[], phaseId: string | null): PhaseAssignment[] =>
  rows.map((r) => ({ kind: r.kind, id: r.id, phaseId }));

/** What puts the rows back where they were. */
export const toUndo = (rows: readonly AssignRow[]): PhaseAssignment[] =>
  rows.map((r) => ({ kind: r.kind, id: r.id, phaseId: r.phase?.id ?? null }));

export interface AssignMonth {
  key: string;
  rows: AssignRow[];
  total: number;
}

/** Months in the order the rows come; records without a valid date go last. */
export function groupByMonth(rows: readonly AssignRow[]): AssignMonth[] {
  const months = new Map<string, AssignRow[]>();
  const undated: AssignRow[] = [];
  for (const r of rows) {
    const key = monthOf(r.date);
    if (!key) undated.push(r);
    else months.set(key, [...(months.get(key) ?? []), r]);
  }
  const out = [...months.entries()].map(([key, list]) => ({ key, rows: list, total: sumMoney(list.map((r) => r.amount)) }));
  if (undated.length > 0) out.push({ key: '', rows: undated, total: sumMoney(undated.map((r) => r.amount)) });
  return out;
}

export const assignDayText = (value: string): string => (dayOf(value) ? formatDayText(value) : 'بدون تاريخ');
