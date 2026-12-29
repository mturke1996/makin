import { useDeferredValue, useMemo, useState } from 'react';
import { Add, RequestQuote } from '../../../design-system/icons';
import { Amount, Button, EmptyState, ProgressBar, Segmented, Sheet } from '../../../design-system/primitives';
import {
  EMPTY_DEBT_QUERY,
  debtFacets,
  filterDebts,
  limitGroups,
  splitDebts,
  summarizeDebts,
  type DebtQuery,
  type DebtStatusFilter,
  type RecordGroup,
  type RecordSort,
} from '../../../core/finance/clientRecords';
import { sumMoney } from '../../../core/finance/money';
import { existingRecordPhaseProblem, phaseKeyLabel, phaseOf } from '../../../core/finance/projectPhases';
import type { Client, ProjectPhase, StandaloneDebt } from '../../../types';
import { LedgerGroup, PdfActions } from './LedgerParts';
import { countPhrase } from './moduleCopy';
import { DebtRecordRow } from './records/DebtRecordRow';
import { FilterGroup, MultiChips, SingleChips } from './records/filterControls';
import { RecordsNoResults, ShowMore } from './records/RecordsList';
import { RecordsFilterBar, type ActiveFilter } from './records/RecordsFilterBar';
import { RecordsSummary } from './records/RecordsSummary';
import { countCaption } from './records/recordLabels';
import { RecordsSkeleton } from './records/RecordsSkeleton';
import { usePagedLimit, useResetOnClose } from './records/useRecordsView';
import { UnassignedNotice } from './phases/UnassignedNotice';
import { usePhaseScope, useScopedName } from './phases/phaseScope';

const STATUS_LABEL: Record<DebtStatusFilter, string> = { all: 'الكل', open: 'غير مسدد', overdue: 'متأخر', settled: 'مسدد' };
const SORT_LABEL: Record<RecordSort, string> = { newest: 'الأحدث', oldest: 'الأقدم', largest: 'الأكبر متبقياً' };

interface DebtsSheetProps {
  open: boolean;
  onClose: () => void;
  client: Client;
  clientDebts: StandaloneDebt[];
  /** The phases of the client, in order: they name and filter the debts. */
  phases: ProjectPhase[];
  /** Opens the distribution screen. Omitted when this person may not move debts between phases. */
  onAssignPhases?: () => void;
  totalDebts: number;
  pdfLoading: boolean;
  /** Omitted when this person may not record debts (`debts.manage`): the sheet is then read-only. */
  onAdd?: () => void;
  onEdit?: (debt: StandaloneDebt) => void;
  /**
   * Record a repayment on a debt that still has something owed. Omitted when this person may not change debts
   * (`debts.manage`), the same permission the rules ask for when the debt is updated.
   */
  onPay?: (debt: StandaloneDebt) => void;
  /** Omitted when this user may not delete (`debts.delete`). */
  onDelete?: (debt: StandaloneDebt) => void;
  /** The statement PDF needs the full picture, so these exist only where the summary is shown. */
  onDownloadPdf?: () => void;
  onSharePdf?: () => void;
  /** True while the records are still arriving: shows a skeleton instead of «no records yet». */
  loading?: boolean;
}

/** Debts on this client: what is owed first, each with how much of it is already settled. */
export function DebtsSheet({
  open,
  onClose,
  client,
  clientDebts,
  phases,
  onAssignPhases,
  totalDebts,
  pdfLoading,
  onAdd,
  onEdit,
  onPay,
  onDelete,
  onDownloadPdf,
  onSharePdf,
  loading,
}: DebtsSheetProps) {
  const scopedName = useScopedName(client.name);
  // Inside one phase its name on every row, and choosing a phase, say nothing.
  const choosePhase = !usePhaseScope().key && phases.length > 0;
  const [query, setQuery] = useState<DebtQuery>(EMPTY_DEBT_QUERY);
  useResetOnClose(open, () => setQuery(EMPTY_DEBT_QUERY));

  const deferredSearch = useDeferredValue(query.search);
  const effective = useMemo(() => ({ ...query, search: deferredSearch }), [query, deferredSearch]);
  const filtered = useMemo(() => filterDebts(clientDebts, effective, { phases }), [clientDebts, effective, phases]);
  const facets = useMemo(() => debtFacets(clientDebts, effective, { phases }), [clientDebts, effective, phases]);
  const summary = useMemo(() => summarizeDebts(filtered), [filtered]);

  const groups = useMemo<RecordGroup<StandaloneDebt>[]>(() => {
    const { open: openDebts, settled } = splitDebts(filtered);
    const make = (key: string, items: StandaloneDebt[], total: number): RecordGroup<StandaloneDebt> => ({
      key,
      kind: 'all',
      items,
      count: items.length,
      total,
    });
    return [
      ...(openDebts.length > 0 ? [make('open', openDebts, summarizeDebts(openDebts).remaining)] : []),
      ...(settled.length > 0 ? [make('settled', settled, summarizeDebts(settled).value)] : []),
    ];
  }, [filtered]);
  const { limit, more } = usePagedLimit(JSON.stringify(effective));
  const page = useMemo(() => limitGroups(groups, limit), [groups, limit]);

  const filtering = query.search.trim() !== '' || query.status !== 'all' || query.parties.length > 0 || query.phase !== '';
  const unassigned = useMemo(() => {
    const loose = phases.length > 0 ? clientDebts.filter((d) => !phaseOf(d, phases)) : [];
    return loose.length > 0 ? { count: loose.length, total: sumMoney(loose.map((d) => d.remainingAmount)) } : null;
  }, [clientDebts, phases]);
  const patch = (next: Partial<DebtQuery>) => setQuery((q) => ({ ...q, ...next }));
  const clearAll = () => setQuery(EMPTY_DEBT_QUERY);

  const active: ActiveFilter[] = [
    ...(query.phase
      ? [{ key: 'phase', label: `المرحلة: ${phaseKeyLabel(query.phase, phases)}`, onRemove: () => patch({ phase: '' }) }]
      : []),
    ...(query.status !== 'all'
      ? [{ key: 'status', label: `الحالة: ${STATUS_LABEL[query.status]}`, onRemove: () => patch({ status: 'all' }) }]
      : []),
    ...query.parties.map((key) => ({
      key: `p:${key}`,
      label: `الطرف: ${facets.parties.find((p) => p.key === key)?.label ?? 'طرف'}`,
      onRemove: () => patch({ parties: query.parties.filter((k) => k !== key) }),
    })),
    ...(query.sort !== 'newest'
      ? [{ key: 'sort', label: `الترتيب: ${SORT_LABEL[query.sort]}`, onRemove: () => patch({ sort: 'newest' }) }]
      : []),
  ];
  const statusOptions = (['open', 'overdue', 'settled'] as const).map((key) => ({
    key,
    label: STATUS_LABEL[key],
    count: facets.status[key],
    amount: 0,
  }));

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="الديون"
      subtitle={`${scopedName} · ${countPhrase('debts', clientDebts.length)}`}
      maxWidth="lg"
      footer={
        onAdd ? (
          <Button block leftIcon={<Add sx={{ fontSize: 20 }} />} onClick={onAdd}>
            إضافة دين
          </Button>
        ) : undefined
      }
    >
      <div className="min-h-[40vh]">
        {loading && clientDebts.length === 0 ? (
          <RecordsSkeleton />
        ) : clientDebts.length === 0 ? (
          <div className="px-4 py-5 lg:px-6">
            <EmptyState
              Icon={RequestQuote}
              title="لا توجد ديون بعد"
              description={
                onAdd
                  ? 'سجّل أي مبلغ مستحق على المشروع لطرف خارجي بقيمته وتاريخه، ويظهر المتبقي منه في حساب العميل. اضغط إضافة دين للبدء.'
                  : 'لم يُسجَّل أي دين على هذا المشروع بعد.'
              }
            />
          </div>
        ) : (
          <>
            <div className="space-y-3 px-4 pb-3 pt-4 lg:px-6">
              <RecordsSummary
                eyebrow={filtering ? 'المتبقي ضمن التصفية' : 'إجمالي المتبقي'}
                tone="warning"
                figure={<Amount amount={filtering ? summary.remaining : totalDebts} />}
                caption={
                  filtering
                    ? countCaption('debts', summary.count, true)
                    : `${summary.openCount} غير مسدد من ${clientDebts.length}`
                }
                context={
                  filtering ? (
                    <>
                      من إجمالي <Amount amount={totalDebts} />
                    </>
                  ) : summary.overdueCount > 0 ? (
                    `${summary.overdueCount} منها متأخر`
                  ) : undefined
                }
                stats={[
                  { label: 'قيمة الديون', value: <Amount amount={summary.value} /> },
                  { label: 'تم سداده', value: <Amount amount={summary.paid} /> },
                ]}
              >
                <div className="flex items-center gap-3">
                  <ProgressBar value={summary.paidPercent} tone="success" label="نسبة ما سُدد من قيمة الديون" />
                  <span className="flex-none text-xs font-semibold tabular-nums text-fg-subtle">
                    سُدد <bdi dir="ltr">{summary.paidPercent}%</bdi>
                  </span>
                </div>
              </RecordsSummary>
              {unassigned && onAssignPhases && (
                <UnassignedNotice label={countPhrase('debts', unassigned.count)} amount={unassigned.total} onAssign={onAssignPhases} />
              )}
            </div>

            <RecordsFilterBar
              searchLabel="بحث في الديون"
              placeholder="ابحث في الديون"
              search={query.search}
              onSearchChange={(search) => patch({ search })}
              active={active}
              onClearAll={clearAll}
              shown={filtered.length}
              total={clientDebts.length}
            >
              {choosePhase && (
                <FilterGroup title="المرحلة">
                  <SingleChips scroll options={facets.phases} value={query.phase} onChange={(phase) => patch({ phase })} allLabel="كل المراحل" />
                </FilterGroup>
              )}
              <FilterGroup title="الحالة">
                <SingleChips
                  options={statusOptions}
                  value={query.status === 'all' ? '' : query.status}
                  onChange={(key) => patch({ status: (key || 'all') as DebtStatusFilter })}
                  allCount={facets.status.all}
                />
              </FilterGroup>
              {(facets.parties.length > 1 || query.parties.length > 0) && (
                <FilterGroup title="الطرف">
                  <MultiChips
                    options={facets.parties}
                    selected={query.parties}
                    onToggle={(key) =>
                      patch({
                        parties: query.parties.includes(key) ? query.parties.filter((k) => k !== key) : [...query.parties, key],
                      })
                    }
                    moreLabel="عرض كل الأطراف"
                  />
                </FilterGroup>
              )}
              <FilterGroup title="الترتيب">
                <Segmented<RecordSort>
                  aria-label="ترتيب الديون"
                  value={query.sort}
                  onChange={(sort) => patch({ sort })}
                  options={(Object.keys(SORT_LABEL) as RecordSort[]).map((value) => ({ value, label: SORT_LABEL[value] }))}
                />
              </FilterGroup>
            </RecordsFilterBar>

            <div className="space-y-5 px-4 pb-8 pt-1 lg:px-6">
              {filtered.length === 0 ? (
                <RecordsNoResults
                  description="لا يوجد دين بهذه الشروط. جرّب اسماً آخر، أو أزل بعض عناصر التصفية."
                  onReset={clearAll}
                />
              ) : (
                page.groups.map((group) => (
                  <LedgerGroup
                    key={group.key}
                    sticky
                    title={group.key === 'open' ? 'غير مسدد' : 'مسدد'}
                    count={countPhrase('debts', group.count)}
                    trailing={<Amount amount={group.total} tone={group.key === 'open' ? 'danger' : 'success'} />}
                  >
                    {group.items.map((d) => (
                      <DebtRecordRow
                        key={d.id}
                        debt={d}
                        phaseName={choosePhase ? phaseOf(d, phases)?.name : undefined}
                        // The figures of a closed phase are final: the debt opens to be read, and can still be paid off.
                        locked={!!existingRecordPhaseProblem(d, phases)}
                        onEdit={onEdit}
                        onPay={onPay}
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
