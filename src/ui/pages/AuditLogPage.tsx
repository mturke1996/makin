import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Close, CloudOff, History, Lock, Search, Tune } from '../../design-system/icons';
import { useAuditStore } from '../../stores/useAuditStore';
import { useDataSlice } from '../../stores/useDataStore';
import { useAccess } from '../../core/access/useAccess';
import { formatDate } from '../../core/utils-formatters';
import {
  Button, EmptyState, IconButton, Input, ListGroup, PageHeader, PageShell, Segmented, Sheet, Skeleton,
} from '../../design-system/primitives';
import { AuditFilters } from './audit/AuditFilters';
import { AuditRow } from './audit/AuditRow';
import {
  ACTIONS, ACTION_LABELS, NO_FILTER, PERIODS, SECTIONS, auditItem, countPeople, countSections, dayLabel, filterAudit, groupByDay,
  type ActionFilter, type AuditFilter, type AuditItem,
} from './audit/auditView';

/**
 * Who did what, when, to which record, and what it was before. Admins only. Each line can be opened for everything that
 * was kept about it; the list narrows by kind, person, part of the company, period, words, or down to one record.
 */
export function AuditLogPage() {
  const navigate = useNavigate();
  const { isAdmin } = useAccess();
  const { logs, isLoading, isLoadingOlder, hasOlder, failed, subscribe, loadOlder } = useAuditStore();
  const { clients } = useDataSlice('clients');
  const [filter, setFilter] = useState<AuditFilter>(NO_FILTER);
  const [openId, setOpenId] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);

  useEffect(() => {
    if (!isAdmin) return;
    return subscribe();
  }, [isAdmin, subscribe]);

  const patch = useCallback((next: Partial<AuditFilter>) => setFilter((f) => ({ ...f, ...next })), []);
  const toggle = useCallback((id: string) => setOpenId((open) => (open === id ? null : id)), []);
  const showRecord = useCallback((item: AuditItem) => {
    const id = item.log.entityId;
    // The history of a record is all of it: whatever narrowed the list before would hide part of the answer.
    if (id) setFilter({ ...NO_FILTER, record: { id, label: item.log.entityName || item.clientName || item.log.summary } });
  }, []);
  const showPerson = useCallback((item: AuditItem) => setFilter({ ...NO_FILTER, person: item.personKey }), []);

  const clientNames = useMemo(() => new Map(clients.map((c) => [c.id, c.name])), [clients]);
  const items = useMemo(() => logs.map((log) => auditItem(log, clientNames)), [logs, clientNames]);
  const filtered = useMemo(() => filterAudit(items, filter), [items, filter]);
  const groups = useMemo(() => groupByDay(filtered), [filtered]);

  /** Every count is what a tap on it would show, given the other choices. */
  const people = useMemo(() => countPeople(filterAudit(items, filter, 'person'), filter.person, items), [items, filter]);
  const sections = useMemo(() => countSections(filterAudit(items, filter, 'section'), filter.section), [items, filter]);
  const actionOptions = useMemo(() => {
    const pool = filterAudit(items, filter, 'action');
    const count = (a: ActionFilter) => pool.filter((i) => (a === 'sensitive' ? i.sensitive : i.action === a)).length;
    const option = (value: ActionFilter, label: string) => ({ value, label, count: count(value) });
    return [
      { value: 'all' as ActionFilter, label: 'الكل', count: pool.length },
      ...[option('sensitive', 'حذف وتعديل مبالغ'), ...ACTIONS.map((a) => option(a, ACTION_LABELS[a]))].filter((o) => o.count > 0 || o.value === filter.action),
    ];
  }, [items, filter]);
  const recordCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const { log } of items) if (log.entityId) counts.set(log.entityId, (counts.get(log.entityId) ?? 0) + 1);
    return counts;
  }, [items]);

  if (!isAdmin) {
    return (
      <PageShell width="4xl">
        <EmptyState
          Icon={Lock}
          title="هذه الصفحة للمدير فقط"
          description="سجل التدقيق يعرض عمليات كل المستخدمين، لذلك لا يظهر إلا لمدير النظام."
          action={<Button onClick={() => navigate('/')}>العودة للرئيسية</Button>}
        />
      </PageShell>
    );
  }

  const chosen = [
    filter.record && { key: 'record', label: `سجل: ${filter.record.label}`, clear: () => patch({ record: null }) },
    filter.person && { key: 'person', label: people.find((p) => p.key === filter.person)?.name ?? '', clear: () => patch({ person: null }) },
    filter.section && { key: 'section', label: SECTIONS.find((s) => s.id === filter.section)!.label, clear: () => patch({ section: null }) },
    filter.period !== 'all' && { key: 'period', label: PERIODS.find((p) => p.value === filter.period)!.label, clear: () => patch({ period: 'all' }) },
  ].filter((c): c is { key: string; label: string; clear: () => void } => !!c);
  const narrowed = chosen.length > 0 || filter.action !== 'all' || filter.query.trim() !== '';
  const sideFilters = [filter.person, filter.section, filter.period !== 'all'].filter(Boolean).length;
  const oldest = items[items.length - 1]?.log.createdAt;
  const ready = !isLoading && logs.length > 0;
  const filters = <AuditFilters filter={filter} onChange={patch} people={people} sections={sections} />;

  return (
    <PageShell>
      <PageHeader
        title="سجل التدقيق"
        subtitle={ready && narrowed ? `${filtered.length} من ${logs.length} عملية` : 'من فعل ماذا ومتى، وكيف كانت البيانات قبلها'}
      />

      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_17rem] lg:items-start lg:gap-8">
        <div className="min-w-0 space-y-4">
          <div className="flex gap-2">
            <div className="min-w-0 flex-1">
              <Input
                type="search"
                inputMode="search"
                enterKeyHint="search"
                autoComplete="off"
                aria-label="بحث في السجل"
                placeholder="ابحث باسم أو عميل أو مبلغ أو قيمة قديمة"
                leftIcon={<Search sx={{ fontSize: 20 }} />}
                rightIcon={
                  filter.query ? (
                    <IconButton size="md" label="مسح البحث" onClick={() => patch({ query: '' })} className="-me-2">
                      <Close sx={{ fontSize: 20 }} />
                    </IconButton>
                  ) : undefined
                }
                value={filter.query}
                onChange={(e) => patch({ query: e.target.value })}
              />
            </div>
            {ready && (
              <Button variant="outline" className="!h-12 lg:hidden" leftIcon={<Tune />} onClick={() => setFiltersOpen(true)}>
                تصفية{sideFilters > 0 && ` (${sideFilters})`}
              </Button>
            )}
          </div>

          {ready && <Segmented<ActionFilter> layout="scroll" className="md:mx-0 md:flex-wrap md:px-0" aria-label="نوع العملية" options={actionOptions} value={filter.action} onChange={(action) => patch({ action })} />}

          {chosen.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {chosen.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  onClick={c.clear}
                  aria-label={`إزالة التصفية: ${c.label}`}
                  className="inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-full bg-accent-soft pe-2.5 ps-3.5 text-sm font-medium text-accent-ink transition-opacity duration-fast ease-out hover:opacity-80 focus:outline-none focus-visible:shadow-focus"
                >
                  <span className="min-w-0 truncate">{c.label}</span>
                  <Close sx={{ fontSize: 16 }} className="flex-none" />
                </button>
              ))}
            </div>
          )}

          <p className="sr-only" role="status" aria-live="polite">
            {isLoading ? 'جارٍ تحميل السجل' : `${filtered.length} عملية معروضة`}
          </p>

          {isLoading ? (
            <AuditSkeleton />
          ) : failed ? (
            <EmptyState
              Icon={CloudOff}
              title="تعذر تحميل السجل"
              description="تحقق من اتصال الإنترنت ثم أعد المحاولة. العمليات محفوظة ولم يُفقد منها شيء."
              action={<Button variant="outline" onClick={() => subscribe()}>إعادة المحاولة</Button>}
            />
          ) : logs.length === 0 ? (
            <EmptyState
              Icon={History}
              title="لا توجد عمليات مسجلة بعد"
              description="ستظهر هنا كل إضافة وتعديل وحذف وسداد ينفذها فريقك، مع اسم المنفّذ والوقت والقيم قبل التعديل وبعده."
            />
          ) : filtered.length === 0 ? (
            <EmptyState
              Icon={Search}
              title="لا نتائج مطابقة"
              description={hasOlder ? 'لا يوجد ما يطابق ضمن العمليات المعروضة. غيّر التصفية أو اعرض عمليات أقدم.' : 'جرّب كلمة أخرى أو اعرض كل العمليات.'}
              action={<Button variant="outline" onClick={() => setFilter(NO_FILTER)}>عرض كل العمليات</Button>}
            />
          ) : (
            <div className="space-y-5">
              {groups.map((g) => {
                const label = dayLabel(g.day);
                return (
                  <section key={g.day} aria-label={label.name}>
                    {/* top-14 clears the phone top bar (h-14 + notch); the desktop page scrolls under nothing */}
                    <h2 className="sticky top-[calc(3.5rem+var(--sa-top,0px))] z-10 flex items-baseline gap-2 bg-surface-canvas px-1 py-2 text-sm md:top-0">
                      <span className="font-semibold text-fg">{label.name}</span>
                      {label.date && <bdi dir="ltr" className="text-fg-muted">{label.date}</bdi>}
                      <span className="ms-auto text-xs text-fg-muted">{operations(g.items.length)}</span>
                    </h2>
                    <ListGroup>
                      {g.items.map((item) => (
                        <AuditRow
                          key={item.id}
                          item={item}
                          open={openId === item.id}
                          onToggle={toggle}
                          sameRecord={filter.record ? 1 : recordCounts.get(item.log.entityId ?? '') ?? 1}
                          onRecord={showRecord}
                          onPerson={showPerson}
                          clientExists={!!item.log.clientId && clientNames.has(item.log.clientId)}
                        />
                      ))}
                    </ListGroup>
                  </section>
                );
              })}
            </div>
          )}

          {ready && (
            <div className="flex flex-col items-center gap-3 pt-2 text-center text-sm text-fg-muted">
              <p>{hasOlder ? `هذه آخر ${logs.length} عملية، أقدمها ${formatDate(oldest!)}.` : `هذا كل السجل، من ${formatDate(oldest!)}.`}</p>
              {hasOlder && <Button variant="outline" loading={isLoadingOlder} onClick={loadOlder}>عرض عمليات أقدم</Button>}
            </div>
          )}
        </div>

        {ready && (
          <aside aria-label="تصفية السجل" className="sticky top-6 hidden max-h-[calc(100dvh-3rem)] overflow-y-auto overscroll-contain rounded-lg border border-border bg-surface-panel p-4 lg:block">
            {filters}
          </aside>
        )}
      </div>

      <Sheet
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title="تصفية السجل"
        mobile="bottom"
        maxWidth="sm"
        footer={
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => patch({ person: null, section: null, period: 'all' })} disabled={sideFilters === 0}>مسح</Button>
            <Button block onClick={() => setFiltersOpen(false)}>عرض {operations(filtered.length)}</Button>
          </div>
        }
      >
        <div className="px-3 py-4">{filters}</div>
      </Sheet>
    </PageShell>
  );
}

/** «عملية واحدة»، «عمليتان»، «5 عمليات»، «14 عملية». */
function operations(n: number): string {
  if (n === 1) return 'عملية واحدة';
  if (n === 2) return 'عمليتان';
  const tail = n % 100;
  return tail >= 3 && tail <= 10 ? `${n} عمليات` : `${n} عملية`;
}

/** Two day groups with three rows each, same silhouette as the loaded timeline. */
function AuditSkeleton() {
  return (
    <div aria-hidden className="space-y-5">
      {[0, 1].map((g) => (
        <div key={g}>
          <div className="px-1 py-2">
            <Skeleton height={12} width={96} />
          </div>
          <ListGroup>
            {[0, 1, 2].map((r) => (
              <div key={r} className="flex items-start gap-3 px-4 py-3.5">
                <Skeleton height={40} width={40} />
                <div className="flex-1 space-y-2 pt-0.5">
                  <Skeleton height={14} width="60%" />
                  <Skeleton height={11} width="40%" />
                  <Skeleton height={11} width="30%" />
                </div>
              </div>
            ))}
          </ListGroup>
        </div>
      ))}
    </div>
  );
}
