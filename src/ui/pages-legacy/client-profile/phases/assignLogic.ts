import type { Expense, Payment, ProjectPhase } from '../../../../types';
import { dayOf, formatDayText, monthOf } from '../../../../core/finance/clientRecords';
import { sumMoney } from '../../../../core/finance/money';
import { isPhaseClosed, phaseOf, suggestPhaseByDate, type PhaseAssignment } from '../../../../core/finance/projectPhases';

/** One movable record, expense or payment, as the distribution screen shows it. */
export interface AssignRow {
  kind: 'expense' | 'payment';
  id: string;
  title: string;
  /** Category or payment method. */
  detail: string;
  date: string;
  amount: number;
  /** The phase it is in now, or null. */
  phase: ProjectPhase | null;
  /** In a closed phase: it stays where it is until the phase is opened again. */
  frozen: boolean;
  /** The one phase whose dates hold the day of this record, when it has no phase yet. */
  suggested: ProjectPhase | null;
}

export function toAssignRow(
  record: { kind: 'expense'; item: Expense } | { kind: 'payment'; item: Payment },
  phases: readonly ProjectPhase[],
  detail: string,
): AssignRow {
  const { kind, item } = record;
  const date = kind === 'expense' ? (item as Expense).date : (item as Payment).paymentDate;
  const phase = phaseOf(item, phases);
  return {
    kind,
    id: item.id,
    title: kind === 'expense' ? (item as Expense).description : detail,
    detail: kind === 'expense' ? detail : (item as Payment).notes || '',
    date,
    amount: item.amount,
    phase,
    frozen: !!phase && isPhaseClosed(phase),
    suggested: phase ? null : suggestPhaseByDate(date, phases),
  };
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
