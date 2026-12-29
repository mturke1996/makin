import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Check, CheckCircle, LockOutlined, WarningAmber } from '../../../../design-system/icons';
import { Amount, Button, EmptyState, ListGroup, Segmented, Select, Sheet } from '../../../../design-system/primitives';
import { cn } from '../../../../design-system/primitives/cn';
import {
  EMPTY_EXPENSE_QUERY,
  EMPTY_PAYMENT_QUERY,
  expenseFacets,
  filterExpenses,
  filterPayments,
  inRange,
  dayOf,
  isOpenRange,
  paymentFacets,
  type DateRange,
} from '../../../../core/finance/clientRecords';
import { sumMoney } from '../../../../core/finance/money';
import {
  NO_PHASE_KEY,
  NO_PHASE_LABEL,
  isPhaseClosed,
  isPhaseOpen,
  type PhaseAssignment,
} from '../../../../core/finance/projectPhases';
import { formatDayText } from '../../../../core/finance/clientRecords';
import type { Client, Expense, Payment, ProjectPhase } from '../../../../types';
import { monthKeyLabel } from '../ledgerUtils';
import { countPhrase } from '../moduleCopy';
import { ProfileCallout } from '../profileUi';
import { DateRangeFilter, FilterGroup, MultiChips, SingleChips, rangeLabel } from '../records/filterControls';
import { expenseCategoryLabel } from '../records/recordLabels';
import { paymentMethodLabel } from '../records/PaymentRow';
import { RecordsFilterBar, type ActiveFilter } from '../records/RecordsFilterBar';
import { RecordsNoResults, ShowMore } from '../records/RecordsList';
import { usePagedLimit } from '../records/useRecordsView';
import { assignDayText, groupByMonth, groupSuggestions, movableRows, toAssignRow, toChanges, toUndo, type AssignRow } from './assignLogic';
import { recordsPhrase } from './phaseText';

export type AssignKind = 'expense' | 'payment';

interface AssignPhaseSheetProps {
  open: boolean;
  onClose: () => void;
  client: Pick<Client, 'name'>;
  /** Every phase of the client, in order. */
  phases: ProjectPhase[];
  /** The expenses this person may move; omitted when they may not move expenses. */
  expenses?: Expense[];
  payments?: Payment[];
  initialKind?: AssignKind;
  /** Opened from a phase: it starts as the target. */
  initialPhaseId?: string;
  onAssign: (changes: PhaseAssignment[], options?: { undo?: boolean }) => Promise<void>;
}

const NO_TARGET = '';

/**
 * Files records under a phase, many at once: the ones entered before the project had phases, or entered in the wrong
 * one. It starts from what has no phase; the person picks the records (one, a month, everything the filter leaves, or
 * what the phase dates suggest), picks the phase, sees how many and how much, and confirms. Undo puts them back.
 */
export function AssignPhaseSheet({
  open,
  onClose,
  client,
  phases,
  expenses,
  payments,
  initialKind = 'expense',
  initialPhaseId,
  onAssign,
}: AssignPhaseSheetProps) {
  const kinds = [expenses && ('expense' as const), payments && ('payment' as const)].filter((k): k is AssignKind => !!k);
  const [kind, setKind] = useState<AssignKind>(kinds.includes(initialKind) ? initialKind : (kinds[0] ?? 'expense'));
  const [source, setSource] = useState<string>(NO_PHASE_KEY);
  const [search, setSearch] = useState('');
  const [groups, setGroups] = useState<string[]>([]);
  const [range, setRange] = useState<DateRange>({ from: '', to: '' });
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const [target, setTarget] = useState<string>(
    initialPhaseId ?? (phases.filter(isPhaseOpen).length === 1 ? phases.find(isPhaseOpen)!.id : NO_TARGET),
  );
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ count: number; name: string; undo: PhaseAssignment[] } | null>(null);
  const saving = useRef(false);

  const deferredSearch = useDeferredValue(search);

  // The same filters as the record sheets, so a search finds here exactly what it finds there.
  const expenseCtx = useMemo(() => ({ categoryLabel: expenseCategoryLabel, phases }), [phases]);
  const paymentCtx = useMemo(() => ({ methodLabel: paymentMethodLabel, phases }), [phases]);
  const expenseQuery = useMemo(
    () => ({ ...EMPTY_EXPENSE_QUERY, search: deferredSearch, categories: groups, phase: source, range }),
    [deferredSearch, groups, source, range],
  );
  const paymentQuery = useMemo(
    () => ({ ...EMPTY_PAYMENT_QUERY, search: deferredSearch, methods: groups, phase: source }),
    [deferredSearch, groups, source],
  );
  const rangedPayments = useMemo(() => (payments ?? []).filter((p) => inRange(dayOf(p.paymentDate), range)), [payments, range]);

  /** Every record of this kind, filtered or not: the selection survives a change of filter. */
  const all = useMemo<AssignRow[]>(
    () =>
      kind === 'expense'
        ? (expenses ?? []).map((item) => toAssignRow({ kind: 'expense', item }, phases, expenseCategoryLabel(item.category)))
        : (payments ?? []).map((item) => toAssignRow({ kind: 'payment', item }, phases, paymentMethodLabel(item.paymentMethod))),
    [kind, expenses, payments, phases],
  );
  const byId = useMemo(() => new Map(all.map((r) => [r.id, r])), [all]);

  const visible = useMemo<AssignRow[]>(() => {
    const list: { id: string }[] =
      kind === 'expense'
        ? filterExpenses(expenses ?? [], expenseQuery, expenseCtx)
        : filterPayments(rangedPayments, paymentQuery, paymentCtx);
    return list.map((r) => byId.get(r.id)!).filter(Boolean);
  }, [kind, expenses, rangedPayments, expenseQuery, paymentQuery, expenseCtx, paymentCtx, byId]);

  const facets = useMemo(() => {
    if (kind === 'expense') {
      const f = expenseFacets(expenses ?? [], expenseQuery, expenseCtx);
      return { phases: f.phases, groups: f.categories };
    }
    const f = paymentFacets(rangedPayments, paymentQuery, paymentCtx);
    return { phases: f.phases, groups: f.methods };
  }, [kind, expenses, rangedPayments, expenseQuery, paymentQuery, expenseCtx, paymentCtx]);

  const looseCount = useMemo(() => all.filter((r) => !r.phase).length, [all]);
  const suggestions = useMemo(() => (source === NO_PHASE_KEY ? groupSuggestions(visible, phases) : []), [source, visible, phases]);

  // A record that was deleted or filed elsewhere meanwhile leaves the selection with it.
  useEffect(() => {
    setSelected((s) => {
      const kept = [...s].filter((id) => byId.has(id) && !byId.get(id)!.frozen);
      return kept.length === s.size ? s : new Set(kept);
    });
  }, [byId]);

  const { limit, more } = usePagedLimit(JSON.stringify([kind, source, deferredSearch, groups, range]));
  const months = useMemo(() => groupByMonth(visible.slice(0, limit)), [visible, limit]);

  const selectable = visible.filter((r) => !r.frozen);
  const visibleIds = new Set(visible.map((r) => r.id));
  const targetPhase = phases.find((p) => p.id === target);
  const targetId = target === NO_PHASE_KEY ? null : target;
  const chosen = all.filter((r) => selected.has(r.id));
  const moving = target === NO_TARGET ? chosen : movableRows(all, selected, targetId);
  const movingTotal = sumMoney(moving.map((r) => r.amount));
  const outside = chosen.filter((r) => !visibleIds.has(r.id)).length;
  const allSelected = selectable.length > 0 && selectable.every((r) => selected.has(r.id));

  const setMany = (rows: readonly AssignRow[], on: boolean) => {
    setDone(null);
    setSelected((s) => {
      const next = new Set(s);
      for (const r of rows) {
        if (r.frozen) continue;
        if (on) next.add(r.id);
        else next.delete(r.id);
      }
      return next;
    });
  };
  const resetFilters = () => {
    setSearch('');
    setGroups([]);
    setRange({ from: '', to: '' });
  };
  const switchKind = (next: AssignKind) => {
    setKind(next);
    setSelected(new Set());
    setDone(null);
    resetFilters();
    setSource(NO_PHASE_KEY);
  };

  const run = async (work: () => Promise<void>) => {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    try {
      await work();
    } catch {
      /* the store said what happened; the selection stays, less whatever was saved */
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };
  const submit = () => {
    setTried(true);
    if (target === NO_TARGET || moving.length === 0) return;
    const undo = toUndo(moving);
    const count = moving.length;
    void run(async () => {
      await onAssign(toChanges(moving, targetId));
      setSelected(new Set());
      setTried(false);
      setDone({ count, name: targetPhase?.name ?? NO_PHASE_LABEL, undo });
    });
  };
  const undo = () => {
    if (!done) return;
    void run(async () => {
      await onAssign(done.undo, { undo: true });
      setDone(null);
    });
  };

  const active: ActiveFilter[] = [
    ...groups.map((key) => ({
      key: `g:${key}`,
      label: kind === 'expense' ? `التصنيف: ${expenseCategoryLabel(key)}` : `الطريقة: ${paymentMethodLabel(key)}`,
      onRemove: () => setGroups((g) => g.filter((k) => k !== key)),
    })),
    ...(!isOpenRange(range)
      ? [{ key: 'range', label: rangeLabel(range, formatDayText), onRemove: () => setRange({ from: '', to: '' }) }]
      : []),
  ];

  const openPhases = phases.filter(isPhaseOpen);
  const idlePhases = phases.filter((p) => !isPhaseOpen(p) && !isPhaseClosed(p));
  const closedPhases = phases.filter(isPhaseClosed);
  const noun = kind === 'expense' ? 'expenses' : 'payments';
  const everythingFiled = source === NO_PHASE_KEY && looseCount === 0;

  return (
    <Sheet
      open={open}
      onClose={() => {
        if (!saving.current) onClose();
      }}
      title="توزيع السجلات على المراحل"
      subtitle={client.name}
      maxWidth="lg"
      footer={
        <div className="space-y-2.5">
          <div className="grid gap-2.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
            <Select
              label="انقل المحدد إلى"
              value={target}
              onChange={(e) => {
                setTarget(e.target.value);
                setDone(null);
              }}
              error={tried && target === NO_TARGET ? 'اختر المرحلة' : undefined}
              disabled={busy}
            >
              <option value={NO_TARGET} disabled>
                اختر المرحلة
              </option>
              {openPhases.length > 0 && (
                <optgroup label="المفتوحة">
                  {openPhases.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </optgroup>
              )}
              {idlePhases.length > 0 && (
                <optgroup label="لم تبدأ أو متوقفة">
                  {idlePhases.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </optgroup>
              )}
              {closedPhases.length > 0 && (
                <optgroup label="المغلقة">
                  {closedPhases.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </optgroup>
              )}
              {source !== NO_PHASE_KEY && <option value={NO_PHASE_KEY}>{NO_PHASE_LABEL}</option>}
            </Select>
            <Button className="sm:min-w-56" loading={busy} disabled={moving.length === 0} onClick={submit}>
              {moving.length === 0 ? (
                chosen.length > 0 ? 'المحدد في هذه المرحلة أصلاً' : 'حدد السجلات أولاً'
              ) : (
                <span className="inline-flex items-baseline gap-1.5">
                  نقل {recordsPhrase(moving.length)}
                  <span aria-hidden>·</span>
                  <Amount amount={movingTotal} />
                </span>
              )}
            </Button>
          </div>
          {targetPhase && isPhaseClosed(targetPhase) && moving.length > 0 && (
            <p role="status" className="flex items-start gap-2 text-xs leading-relaxed text-warning-ink">
              <WarningAmber aria-hidden sx={{ fontSize: 16 }} className="mt-0.5 flex-none" />
              هذه المرحلة مغلقة. سيتغير حسابها، ولا يمكن إخراج السجلات منها بعد ذلك إلا بإعادة فتحها.
            </p>
          )}
          {outside > 0 && (
            <p className="flex flex-wrap items-center justify-between gap-2 text-xs text-fg-muted">
              <span>من المحدد {recordsPhrase(outside)} لا تظهر في التصفية الحالية.</span>
              <button
                type="button"
                className="min-h-11 rounded-md px-2 font-semibold text-accent-ink hover:underline focus:outline-none focus-visible:shadow-focus"
                onClick={() => setSelected(new Set())}
              >
                إلغاء التحديد
              </button>
            </p>
          )}
        </div>
      }
    >
      <div className="min-h-[50vh]">
        <div className="space-y-4 px-4 pb-3 pt-4 lg:px-6">
          {kinds.length > 1 && (
            <Segmented<AssignKind>
              aria-label="نوع السجلات"
              value={kind}
              onChange={switchKind}
              options={[
                { value: 'expense', label: 'المصروفات', count: (expenses ?? []).length },
                { value: 'payment', label: 'المدفوعات', count: (payments ?? []).length },
              ]}
            />
          )}

          <div className="space-y-2">
            <p className="text-xs font-semibold text-fg-muted">اعرض السجلات التي في</p>
            <SingleChips
              scroll
              options={facets.phases}
              value={source}
              onChange={(key) => {
                setSource(key);
                setDone(null);
              }}
              allLabel="كل المراحل"
            />
          </div>

          {done && (
            <ProfileCallout
              tone="success"
              icon={<Check sx={{ fontSize: 22 }} />}
              title={`نُقل ${recordsPhrase(done.count)} إلى «${done.name}»`}
              action={
                <Button size="sm" variant="outline" className="min-h-11" loading={busy} onClick={undo}>
                  تراجع
                </Button>
              }
            >
              {source === NO_PHASE_KEY && (looseCount > 0 ? `بقي ${countPhrase(noun, looseCount)} بدون مرحلة.` : undefined)}
            </ProfileCallout>
          )}

          {suggestions.length > 0 && (
            <section aria-label="اقتراح حسب التاريخ" className="rounded-lg border border-border bg-surface-panel px-4 py-3.5">
              <h3 className="text-sm font-semibold text-fg">اقتراح حسب التاريخ</h3>
              <p className="mt-0.5 text-xs leading-relaxed text-fg-muted">
                سجلات يقع تاريخها داخل مدة مرحلة واحدة. اضغط لتحديدها، ثم راجعها قبل النقل.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {suggestions.map((s) => (
                  <Button
                    key={s.phase.id}
                    variant="outline"
                    className="max-w-full"
                    disabled={busy}
                    onClick={() => {
                      setSelected(new Set(s.ids));
                      setTarget(s.phase.id);
                    }}
                  >
                    <span className="truncate">{s.phase.name}</span>
                    <span className="ms-1.5 flex-none text-fg-muted">
                      {recordsPhrase(s.ids.length)} · <Amount amount={s.total} />
                    </span>
                  </Button>
                ))}
              </div>
            </section>
          )}
        </div>

        {everythingFiled ? (
          <div className="px-4 pb-8 lg:px-6">
            <EmptyState
              Icon={CheckCircle}
              title={kind === 'expense' ? 'كل المصروفات موزعة على مراحلها' : 'كل المدفوعات موزعة على مراحلها'}
              description="لنقل سجل من مرحلة إلى أخرى اختر المرحلة من الأعلى."
            />
          </div>
        ) : (
          <>
            <RecordsFilterBar
              searchLabel="بحث في السجلات"
              placeholder={kind === 'expense' ? 'ابحث في المصروفات' : 'ابحث في المدفوعات'}
              search={search}
              onSearchChange={setSearch}
              active={active}
              onClearAll={resetFilters}
              shown={visible.length}
              total={all.length}
            >
              <FilterGroup title="الفترة">
                <DateRangeFilter value={range} onChange={setRange} />
              </FilterGroup>
              {(facets.groups.length > 1 || groups.length > 0) && (
                <FilterGroup title={kind === 'expense' ? 'التصنيف' : 'طريقة الدفع'}>
                  <MultiChips
                    options={facets.groups}
                    selected={groups}
                    onToggle={(key) => setGroups((g) => (g.includes(key) ? g.filter((k) => k !== key) : [...g, key]))}
                    moreLabel="عرض الكل"
                  />
                </FilterGroup>
              )}
            </RecordsFilterBar>

            <div className="space-y-5 px-4 pb-8 pt-3 lg:px-6">
              {visible.length === 0 ? (
                <RecordsNoResults
                  description="لا يوجد سجل بهذه الشروط. جرّب كلمة أخرى، أو اختر مرحلة أخرى من الأعلى."
                  onReset={resetFilters}
                />
              ) : (
                <>
                  {selectable.length > 0 && (
                    <SelectRow
                      checked={allSelected}
                      partial={!allSelected && selectable.some((r) => selected.has(r.id))}
                      disabled={busy}
                      onChange={(on) => setMany(selectable, on)}
                      label={`تحديد كل المعروض (${selectable.length})`}
                      total={sumMoney(selectable.map((r) => r.amount))}
                      className="rounded-lg border border-border bg-surface-panel"
                    />
                  )}
                  {months.map((month) => {
                    // The month tick covers the whole month, drawn or not.
                    const rows = visible.filter((r) => !r.frozen && (month.key ? r.date.startsWith(month.key) : assignDayText(r.date) === 'بدون تاريخ'));
                    const on = rows.length > 0 && rows.every((r) => selected.has(r.id));
                    return (
                      <section key={month.key || 'undated'}>
                        <ListGroup>
                          <SelectRow
                            checked={on}
                            partial={!on && rows.some((r) => selected.has(r.id))}
                            disabled={busy || rows.length === 0}
                            onChange={(v) => setMany(rows, v)}
                            label={month.key ? monthKeyLabel(month.key) : 'بدون تاريخ'}
                            hint={recordsPhrase(rows.length || month.rows.length)}
                            total={sumMoney((rows.length ? rows : month.rows).map((r) => r.amount))}
                            className="bg-surface-sunken"
                          />
                          {month.rows.map((r) => (
                            <RecordTick
                              key={r.id}
                              row={r}
                              checked={selected.has(r.id)}
                              disabled={busy}
                              showPhase={source !== NO_PHASE_KEY}
                              onChange={(v) => setMany([r], v)}
                            />
                          ))}
                        </ListGroup>
                      </section>
                    );
                  })}
                  <ShowMore hidden={visible.length - Math.min(visible.length, limit)} onMore={more} />
                </>
              )}
            </div>
          </>
        )}
      </div>
    </Sheet>
  );
}

const TICK = 'size-5 flex-none cursor-pointer accent-[color:var(--accent)] disabled:cursor-not-allowed';

function SelectRow({
  checked,
  partial,
  disabled,
  onChange,
  label,
  hint,
  total,
  className,
}: {
  checked: boolean;
  partial: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
  label: string;
  hint?: string;
  total: number;
  className?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = partial;
  }, [partial]);
  return (
    <label className={cn('flex min-h-14 cursor-pointer items-center gap-3 px-4 py-2.5', className)}>
      <input ref={ref} type="checkbox" className={TICK} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
        <span className="text-sm font-bold text-fg">{label}</span>
        {hint && <span className="text-xs text-fg-muted">{hint}</span>}
      </span>
      <Amount amount={total} className="flex-none text-sm font-semibold text-fg-subtle" />
    </label>
  );
}

function RecordTick({
  row: r,
  checked,
  disabled,
  showPhase,
  onChange,
}: {
  row: AssignRow;
  checked: boolean;
  disabled?: boolean;
  showPhase: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label
      className={cn(
        'flex min-h-16 items-center gap-3 px-4 py-2.5 transition-colors duration-fast ease-out',
        r.frozen ? 'cursor-not-allowed' : 'cursor-pointer',
        checked ? 'bg-accent-soft' : !r.frozen && 'hover:bg-surface-hover',
      )}
    >
      <input type="checkbox" className={TICK} checked={checked} disabled={disabled || r.frozen} onChange={(e) => onChange(e.target.checked)} />
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 break-words text-base font-medium leading-snug text-fg">{r.title}</span>
        <span className="mt-0.5 block text-xs text-fg-muted">
          <bdi dir="ltr" className="tabular-nums">
            {assignDayText(r.date)}
          </bdi>
          {r.detail && ` · ${r.detail}`}
        </span>
        {showPhase && (
          <span className="mt-1 flex items-center gap-1 text-xs text-fg-subtle">
            {r.frozen && <LockOutlined aria-hidden sx={{ fontSize: 14 }} className="flex-none" />}
            {r.phase ? r.phase.name : NO_PHASE_LABEL}
            {r.frozen && ' (مغلقة، أعد فتحها لنقله)'}
          </span>
        )}
        {!showPhase && r.suggested && <span className="mt-1 block text-xs text-info-ink">تاريخه ضمن «{r.suggested.name}»</span>}
      </span>
      <Amount amount={r.amount} tone={r.kind === 'payment' ? 'success' : 'neutral'} className="flex-none text-md font-semibold" />
    </label>
  );
}
