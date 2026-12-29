import { useDeferredValue, useMemo, useState } from 'react';
import { Add, Payments } from '../../../design-system/icons';
import { Amount, Button, EmptyState, Segmented, Sheet } from '../../../design-system/primitives';
import {
  EMPTY_PAYMENT_QUERY,
  filterPayments,
  groupByPhase,
  groupRecords,
  limitGroups,
  paymentFacets,
  summarizePayments,
  type PaymentContext,
  type PaymentQuery,
  type RecordSort,
} from '../../../core/finance/clientRecords';
import { existingRecordPhaseProblem, phaseKeyLabel, phaseOf } from '../../../core/finance/projectPhases';
import { sumMoney } from '../../../core/finance/money';
import type { Client, Payment, ProjectPhase } from '../../../types';
import { monthKeyLabel } from './ledgerUtils';
import { LedgerGroup, PdfActions } from './LedgerParts';
import { countPhrase } from './moduleCopy';
import { FilterGroup, MultiChips, SingleChips } from './records/filterControls';
import { PaymentRow, paymentMethodLabel } from './records/PaymentRow';
import { groupTitle, RecordsNoResults, ShowMore } from './records/RecordsList';
import { RecordsFilterBar, type ActiveFilter } from './records/RecordsFilterBar';
import { RecordsSummary, ShareList } from './records/RecordsSummary';
import { countCaption } from './records/recordLabels';
import { UnassignedNotice } from './phases/UnassignedNotice';
import { RecordsSkeleton } from './records/RecordsSkeleton';
import { usePagedLimit, useResetOnClose } from './records/useRecordsView';
import { usePhaseScope, useScopedName } from './phases/phaseScope';

const SORT_LABEL: Record<RecordSort, string> = { newest: 'الأحدث', oldest: 'الأقدم', largest: 'الأكبر مبلغاً' };

interface PaymentsSheetProps {
  open: boolean;
  onClose: () => void;
  client: Client;
  clientPayments: Payment[];
  /** The phases of the client, in order: they name, filter and group the rows. */
  phases: ProjectPhase[];
  /** Opens the distribution screen. Omitted when this person may not move payments between phases. */
  onAssignPhases?: () => void;
  totalPaid: number;
  pdfLoading: boolean;
  /** Omitted when this person may not record payments (`payments.manage`): the sheet is then read-only. */
  onAdd?: () => void;
  onEdit?: (payment: Payment) => void;
  /** Omitted when this user may not delete (`payments.delete`). */
  onDelete?: (payment: Payment) => void;
  /** The statement PDF needs the full picture, so these exist only where the summary is shown. */
  onDownloadPdf?: () => void;
  onSharePdf?: () => void;
  /** True while the records are still arriving: shows a skeleton instead of «no records yet». */
  loading?: boolean;
}

/** Payments received from the client: filterable, newest month first, with where the money came in by. */
export function PaymentsSheet({
  open,
  onClose,
  client,
  clientPayments,
  phases,
  onAssignPhases,
  totalPaid,
  pdfLoading,
  onAdd,
  onEdit,
  onDelete,
  onDownloadPdf,
  onSharePdf,
  loading,
}: PaymentsSheetProps) {
  const scopedName = useScopedName(client.name);
  // Inside one phase its name on every row, and choosing a phase, say nothing.
  const wholeProject = !usePhaseScope().key;
  const [query, setQuery] = useState<PaymentQuery>(EMPTY_PAYMENT_QUERY);
  const [grouping, setGrouping] = useState<'month' | 'phase'>('month');
  const [breakdown, setBreakdown] = useState<'method' | 'phase'>('method');
  useResetOnClose(open, () => {
    setQuery(EMPTY_PAYMENT_QUERY);
    setGrouping('month');
    setBreakdown('method');
  });
  const ctx = useMemo<PaymentContext>(() => ({ methodLabel: paymentMethodLabel, phases }), [phases]);

  const deferredSearch = useDeferredValue(query.search);
  const effective = useMemo(() => ({ ...query, search: deferredSearch }), [query, deferredSearch]);
  const filtered = useMemo(() => filterPayments(clientPayments, effective, ctx), [clientPayments, effective, ctx]);
  const facets = useMemo(() => paymentFacets(clientPayments, effective, ctx), [clientPayments, effective, ctx]);
  const summary = useMemo(() => summarizePayments(filtered, ctx), [filtered, ctx]);

  const groupBy = query.sort === 'largest' ? 'none' : grouping;
  const groups = useMemo(
    () =>
      groupBy === 'phase'
        ? groupByPhase(filtered, phases, (p) => p.amount)
        : groupRecords(
            filtered,
            (p) => p.paymentDate,
            (p) => p.amount,
            groupBy
          ),
    [filtered, groupBy, phases]
  );
  const { limit, more } = usePagedLimit(JSON.stringify([effective, groupBy]));
  const page = useMemo(() => limitGroups(groups, limit), [groups, limit]);

  const filtering = query.search.trim() !== '' || query.methods.length > 0 || query.month !== '' || query.phase !== '';
  const patch = (next: Partial<PaymentQuery>) => setQuery((q) => ({ ...q, ...next }));
  const clearAll = () => setQuery(EMPTY_PAYMENT_QUERY);

  const hasPhases = phases.length > 0;
  const choosePhase = hasPhases && wholeProject;
  const unassigned = useMemo(() => {
    if (!hasPhases) return null;
    const loose = clientPayments.filter((p) => !phaseOf(p, phases));
    return loose.length > 0 ? { count: loose.length, total: sumMoney(loose.map((p) => p.amount)) } : null;
  }, [hasPhases, clientPayments, phases]);
  // A breakdown with one row says nothing: fall back to the other one.
  const canSplitByPhase = summary.byPhase.length > 1;
  const canSplitByMethod = summary.byMethod.length > 1;
  const byPhase = canSplitByPhase && (breakdown === 'phase' || !canSplitByMethod);

  const active: ActiveFilter[] = [
    ...(query.phase
      ? [{ key: 'phase', label: `المرحلة: ${phaseKeyLabel(query.phase, phases)}`, onRemove: () => patch({ phase: '' }) }]
      : []),
    ...(query.month
      ? [{ key: 'month', label: `الشهر: ${monthKeyLabel(query.month)}`, onRemove: () => patch({ month: '' }) }]
      : []),
    ...query.methods.map((key) => ({
      key: `m:${key}`,
      label: `الطريقة: ${paymentMethodLabel(key)}`,
      onRemove: () => patch({ methods: query.methods.filter((k) => k !== key) }),
    })),
    ...(query.sort !== 'newest'
      ? [{ key: 'sort', label: `الترتيب: ${SORT_LABEL[query.sort]}`, onRemove: () => patch({ sort: 'newest' }) }]
      : []),
  ];
  const monthOptions = facets.months.map((m) => ({ ...m, label: monthKeyLabel(m.key) }));

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="المدفوعات"
      subtitle={scopedName}
      maxWidth="lg"
      footer={
        onAdd ? (
          <Button block leftIcon={<Add sx={{ fontSize: 20 }} />} onClick={onAdd}>
            إضافة دفعة
          </Button>
        ) : undefined
      }
    >
      <div className="min-h-[40vh]">
        {loading && clientPayments.length === 0 ? (
          <RecordsSkeleton />
        ) : clientPayments.length === 0 ? (
          <div className="px-4 py-5 lg:px-6">
            <EmptyState
              Icon={Payments}
              title="لا توجد مدفوعات بعد"
              description={
                onAdd
                  ? 'سجّل كل دفعة يستلمها المشروع من العميل بمبلغها وطريقتها وتاريخها، فيُحسب رصيد حسابه تلقائياً وتظهر هنا مرتبة بالأشهر. اضغط إضافة دفعة للبدء.'
                  : 'لم تُسجَّل أي دفعة من هذا العميل بعد.'
              }
            />
          </div>
        ) : (
          <>
            <div className="space-y-3 px-4 pb-3 pt-4 lg:px-6">
              <RecordsSummary
                eyebrow={filtering ? 'المحصّل المطابق' : 'إجمالي المحصّل'}
                tone="success"
                figure={<Amount amount={filtering ? summary.total : totalPaid} />}
                caption={countCaption('payments', filtering ? summary.count : clientPayments.length, filtering)}
                context={
                  filtering ? (
                    <>
                      من إجمالي <Amount amount={totalPaid} />
                    </>
                  ) : undefined
                }
              >
                {(canSplitByMethod || canSplitByPhase) && (
                  <ShareList
                    title={byPhase ? 'المحصّل حسب المرحلة' : 'حسب طريقة الدفع'}
                    rows={byPhase ? summary.byPhase : summary.byMethod}
                    top={4}
                    expandLabel="عرض التفاصيل"
                    switcher={
                      canSplitByMethod && canSplitByPhase ? (
                        <Segmented<'method' | 'phase'>
                          aria-label="توزيع المدفوعات"
                          value={byPhase ? 'phase' : 'method'}
                          onChange={setBreakdown}
                          options={[
                            { value: 'method', label: 'حسب الطريقة' },
                            { value: 'phase', label: 'حسب المرحلة' },
                          ]}
                        />
                      ) : undefined
                    }
                  />
                )}
              </RecordsSummary>
              {unassigned && onAssignPhases && (
                <UnassignedNotice label={countPhrase('payments', unassigned.count)} amount={unassigned.total} onAssign={onAssignPhases} />
              )}
            </div>

            <RecordsFilterBar
              searchLabel="بحث في المدفوعات"
              placeholder="ابحث في المدفوعات"
              search={query.search}
              onSearchChange={(search) => patch({ search })}
              active={active}
              onClearAll={clearAll}
              shown={filtered.length}
              total={clientPayments.length}
            >
              {choosePhase && (
                <FilterGroup title="المرحلة">
                  <SingleChips
                    scroll
                    options={facets.phases}
                    value={query.phase}
                    onChange={(phase) => patch({ phase })}
                    allLabel="كل المراحل"
                  />
                </FilterGroup>
              )}
              {(monthOptions.length > 1 || query.month !== '') && (
                <FilterGroup title="الشهر">
                  <SingleChips
                    scroll
                    options={monthOptions}
                    value={query.month}
                    onChange={(month) => patch({ month })}
                    allLabel="كل الأشهر"
                  />
                </FilterGroup>
              )}
              {(facets.methods.length > 1 || query.methods.length > 0) && (
                <FilterGroup title="طريقة الدفع">
                  <MultiChips
                    options={facets.methods}
                    selected={query.methods}
                    onToggle={(key) =>
                      patch({
                        methods: query.methods.includes(key) ? query.methods.filter((k) => k !== key) : [...query.methods, key],
                      })
                    }
                    moreLabel="عرض كل الطرق"
                  />
                </FilterGroup>
              )}
              <FilterGroup title="الترتيب">
                <Segmented<RecordSort>
                  aria-label="ترتيب المدفوعات"
                  value={query.sort}
                  onChange={(sort) => patch({ sort })}
                  options={(Object.keys(SORT_LABEL) as RecordSort[]).map((value) => ({ value, label: SORT_LABEL[value] }))}
                />
              </FilterGroup>
              {choosePhase && query.sort !== 'largest' && (
                <FilterGroup title="التجميع">
                  <Segmented<'month' | 'phase'>
                    aria-label="تجميع المدفوعات"
                    value={grouping}
                    onChange={setGrouping}
                    options={[
                      { value: 'month', label: 'حسب الشهر' },
                      { value: 'phase', label: 'حسب المرحلة' },
                    ]}
                  />
                </FilterGroup>
              )}
            </RecordsFilterBar>

            <div className="space-y-5 px-4 pb-8 pt-1 lg:px-6">
              {filtered.length === 0 ? (
                <RecordsNoResults
                  description="لا توجد دفعة بهذه الشروط. جرّب مبلغاً أو كلمة أخرى، أو أزل بعض عناصر التصفية."
                  onReset={clearAll}
                />
              ) : (
                page.groups.map((group) => (
                  <LedgerGroup
                    key={group.key}
                    sticky={groupBy !== 'none'}
                    title={groupBy === 'none' ? `مرتبة حسب ${SORT_LABEL.largest}` : groupTitle(group)}
                    count={countPhrase('payments', group.count)}
                    trailing={<Amount amount={group.total} tone="success" />}
                  >
                    {group.items.map((p) => (
                      <PaymentRow
                        key={p.id}
                        payment={p}
                        phaseName={groupBy === 'phase' || !wholeProject ? undefined : phaseOf(p, phases)?.name}
                        locked={!!existingRecordPhaseProblem(p, phases)}
                        onEdit={onEdit}
                        onDelete={onDelete}
                      />
                    ))}
                  </LedgerGroup>
                ))
              )}
              <ShowMore hidden={page.hidden} onMore={more} />

              {onDownloadPdf && onSharePdf && <PdfActions loading={pdfLoading} onDownload={onDownloadPdf} onShare={onSharePdf} />}
            </div>
          </>
        )}
      </div>
    </Sheet>
  );
}
