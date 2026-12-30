import { memo, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Add, ArrowForward, CancelOutlined, CheckCircleOutline, DeleteOutline, Download, EditOutlined, ExpandMore, History, Lock,
  LockOpen, OpenInNew, Payments, SwapHoriz,
} from '../../../design-system/icons';
import { Amount, Avatar, Button } from '../../../design-system/primitives';
import { cn } from '../../../design-system/primitives/cn';
import { auditFieldLabel } from '../../../core/audit/auditFields';
import type { AuditAction, AuditChange } from '../../../types';
import { AuditValue } from './AuditValue';
import { ACTION_LABELS, SECTIONS, isMoneyChange, momentText, timeText, type AuditItem } from './auditView';

/** The mark says what kind of change it was; a deletion is the only red. */
const MARK: Record<AuditAction, { Icon: typeof Add; tone: string }> = {
  create: { Icon: Add, tone: 'bg-success-soft text-success-ink' },
  update: { Icon: EditOutlined, tone: 'bg-info-soft text-info-ink' },
  delete: { Icon: DeleteOutline, tone: 'bg-danger-soft text-danger-ink' },
  pay: { Icon: Payments, tone: 'bg-success-soft text-success-ink' },
  approve: { Icon: CheckCircleOutline, tone: 'bg-success-soft text-success-ink' },
  reject: { Icon: CancelOutlined, tone: 'bg-warning-soft text-warning-ink' },
  move: { Icon: SwapHoriz, tone: 'bg-info-soft text-info-ink' },
  close: { Icon: Lock, tone: 'bg-surface-sunken text-fg-subtle' },
  reopen: { Icon: LockOpen, tone: 'bg-surface-sunken text-fg-subtle' },
  export: { Icon: Download, tone: 'bg-surface-sunken text-fg-subtle' },
  other: { Icon: History, tone: 'bg-surface-sunken text-fg-subtle' },
};

const ROLE: Record<string, string> = { admin: 'مدير النظام', employee: 'موظف' };

/** The two changes worth seeing without opening the entry: amounts first, then the order of the record. */
function headlineChanges(item: AuditItem): AuditChange[] {
  if (item.action === 'create' || item.action === 'delete') return [];
  const known = (item.log.changes ?? []).filter((c) => c.from !== undefined || c.to !== undefined);
  return [...known.filter((c) => isMoneyChange(item.entity, c)), ...known.filter((c) => !isMoneyChange(item.entity, c))].slice(0, 2);
}

interface AuditRowProps {
  item: AuditItem;
  open: boolean;
  onToggle: (id: string) => void;
  /** How many listed operations concern the same record (1 = only this one). */
  sameRecord: number;
  onRecord: (item: AuditItem) => void;
  onPerson: (item: AuditItem) => void;
  /** The client still exists, so there is a page to open. */
  clientExists: boolean;
}

export const AuditRow = memo(function AuditRow({ item, open, onToggle, sameRecord, onRecord, onPerson, clientExists }: AuditRowProps) {
  const { log, action } = item;
  const { Icon, tone } = MARK[action];
  const panelId = `audit-${log.id}`;
  const headline = headlineChanges(item);
  const hidden = action === 'update' ? (log.changes?.length ?? 0) - headline.length : 0;
  // A client's own entry is already named by its sentence.
  const place = [item.entity !== 'client' && item.entity !== 'payment' ? item.clientName : undefined, log.phaseName && item.entity !== 'phase' ? `مرحلة ${log.phaseName}` : undefined].filter(Boolean);

  return (
    <div className={cn('transition-colors duration-fast ease-out', open && 'bg-surface-tint')}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => onToggle(log.id)}
        className="flex w-full items-start gap-3 px-4 py-3.5 text-start transition-colors duration-fast ease-out hover:bg-surface-hover focus:outline-none focus-visible:shadow-[inset_var(--brand-focus-ring)]"
      >
        <span aria-hidden className={cn('grid size-10 flex-none place-items-center rounded-md', tone)}>
          <Icon sx={{ fontSize: 20 }} />
        </span>

        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
            <span className="min-w-0 flex-1 basis-48 break-words text-base font-semibold leading-snug text-fg">{log.summary}</span>
            {log.amount !== undefined && (
              <Amount amount={log.amount} className={cn('text-md font-semibold', action === 'delete' ? 'text-fg-muted line-through decoration-1' : 'text-fg')} />
            )}
          </span>

          {place.length > 0 && <span className="mt-0.5 block break-words text-sm text-fg-subtle">{place.join('، ')}</span>}

          {!open && headline.length > 0 && (
            <span className="mt-1.5 flex flex-col gap-1">
              {headline.map((c) => (
                <span key={c.field} className="flex flex-wrap items-center gap-x-1.5 text-sm text-fg">
                  <span className="text-fg-muted">{auditFieldLabel(item.entity, c.field)}</span>
                  <BeforeAfter entity={item.entity} change={c} afterOnly={log.beforeUnknown} />
                </span>
              ))}
              {hidden > 0 && <span className="text-xs text-fg-muted">{hidden === 1 ? 'وتعديل آخر' : `و${hidden} تعديلات أخرى`}</span>}
            </span>
          )}
          {/* An approval or a move already counts them in its sentence. */}
          {!open && action === 'delete' && !!log.recordCount && (
            <span className="mt-1 block text-sm text-fg-subtle">حُذف معه {log.recordCount} من السجلات</span>
          )}

          <span className="mt-2 flex items-center gap-2 text-xs text-fg-muted">
            <Avatar name={log.userName || '?'} size="sm" className="!h-6 !w-6 !text-2xs" />
            <span className="min-w-0 truncate font-medium text-fg-subtle">{log.userName}</span>
            <span className="flex-none">{timeText(log.createdAt)}</span>
          </span>
        </span>

        <ExpandMore sx={{ fontSize: 20 }} aria-hidden className={cn('mt-2.5 flex-none text-fg-muted transition-transform duration-base ease-out', open && 'rotate-180')} />
      </button>

      {open && (
        <div id={panelId} className="animate-fade-in space-y-4 px-4 pb-4 sm:ps-[4.25rem]">
          <Changes item={item} />
          <Records item={item} />
          {/* A debt payment says the same figures in its table; older entries have only the sentence. */}
          {log.details && !(action === 'pay' && log.changes) && <p className="break-words text-sm text-fg">{log.details}</p>}
          {item.bare && (
            <p className="text-sm text-fg-subtle">سُجّلت هذه العملية قبل حفظ التفاصيل، فلا يُعرف منها إلا ما كُتب أعلاه.</p>
          )}

          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 border-t border-border pt-4 text-sm">
            <Fact label="نفّذها">{log.userName}{log.userRole && <span className="text-fg-muted">، {ROLE[log.userRole] ?? log.userRole}</span>}</Fact>
            <Fact label="الوقت">{momentText(log.createdAt)}</Fact>
            <Fact label="النوع">{ACTION_LABELS[action]} في {SECTIONS.find((s) => s.id === item.section)?.label}</Fact>
            {log.device && <Fact label="الجهاز">{log.device}</Fact>}
          </dl>

          <Actions item={item} sameRecord={sameRecord} onRecord={onRecord} onPerson={onPerson} clientExists={clientExists} />
        </div>
      )}
    </div>
  );
});

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-fg-muted">{label}</dt>
      <dd className="mt-0.5 break-words font-medium text-fg">{children}</dd>
    </div>
  );
}

function BeforeAfter({ entity, change, afterOnly }: { entity: string; change: AuditChange; afterOnly?: boolean }) {
  const limit = 'max-w-[16rem] truncate';
  return (
    <>
      {!afterOnly && (change.from === undefined
        ? <span className="text-fg-muted">فارغ</span>
        : <span className={cn('text-fg-muted', limit)}><AuditValue entity={entity} field={change.field} value={change.from} /></span>)}
      {/* The arrow stays with the value it leads to when a narrow row wraps. */}
      <span className="inline-flex min-w-0 items-center gap-1.5">
        {!afterOnly && <ArrowForward sx={{ fontSize: 14 }} className="rtl-flip flex-none text-fg-muted" aria-label="أصبح" />}
        {change.to === undefined
          ? <span className="font-medium text-fg-subtle">فارغ</span>
          : <span className={cn('font-semibold', limit)}><AuditValue entity={entity} field={change.field} value={change.to} /></span>}
      </span>
    </>
  );
}

/** Edits as before and after; additions and deletions as the record itself. */
function Changes({ item }: { item: AuditItem }) {
  const { log, entity, action } = item;
  if (!log.changes) return null;
  const known = log.changes.filter((c) => c.from !== undefined || c.to !== undefined);
  const unnamed = known.length < log.changes.length;

  if (known.length === 0) {
    if (action === 'delete' && log.beforeUnknown) return <p className="text-sm text-fg-subtle">لم يكن السجل محمّلاً على جهاز المنفّذ وقت الحذف، فلم تُحفظ بياناته.</p>;
    if (action === 'create' || action === 'delete') return null;
    return <p className="text-sm text-fg-subtle">{unnamed ? 'تغيّرت بيانات داخلية لا تظهر في السجل.' : 'حُفظ السجل دون تغيير في بياناته.'}</p>;
  }

  if (action === 'create' || action === 'delete') {
    return (
      <section aria-label={action === 'create' ? 'البيانات المسجلة' : 'البيانات قبل الحذف'}>
        <h3 className="text-sm font-semibold text-fg">{action === 'create' ? 'البيانات المسجلة' : 'البيانات قبل الحذف'}</h3>
        <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
          {known.map((c) => {
            const value = c.to ?? c.from!;
            const wide = typeof value === 'string' && value.length > 40;
            return (
              <div key={c.field} className={cn('min-w-0', wide && 'col-span-2')}>
                <dt className="text-xs text-fg-muted">{auditFieldLabel(entity, c.field)}</dt>
                <dd className="mt-0.5 whitespace-pre-line break-words font-medium text-fg"><AuditValue entity={entity} field={c.field} value={value} /></dd>
              </div>
            );
          })}
        </dl>
      </section>
    );
  }

  return (
    <section aria-label="ما الذي تغيّر">
      <h3 className="text-sm font-semibold text-fg">ما الذي تغيّر</h3>
      <table className="mt-2 w-full table-fixed border-separate border-spacing-0 text-sm">
        <thead>
          <tr className="text-xs text-fg-muted">
            <th scope="col" className="w-[30%] border-b border-border pb-2 pe-3 text-start font-medium">البيان</th>
            <th scope="col" className="border-b border-border pb-2 pe-3 text-start font-medium">قبل</th>
            <th scope="col" className="border-b border-border pb-2 text-start font-medium">بعد</th>
          </tr>
        </thead>
        <tbody>
          {known.map((c) => (
            <tr key={c.field} className="align-top [&:last-child>*]:border-b-0">
              <th scope="row" className="break-words border-b border-border py-2.5 pe-3 text-start font-normal text-fg-subtle">{auditFieldLabel(entity, c.field)}</th>
              <td className="whitespace-pre-line break-words border-b border-border py-2.5 pe-3 text-fg-muted">
                {c.from === undefined ? (log.beforeUnknown ? 'غير معروف' : 'فارغ') : <AuditValue entity={entity} field={c.field} value={c.from} />}
              </td>
              <td className="whitespace-pre-line break-words border-b border-border py-2.5 font-semibold text-fg">
                {c.to === undefined ? <span className="font-normal text-fg-muted">فارغ</span> : <AuditValue entity={entity} field={c.field} value={c.to} />}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {unnamed && <p className="mt-2 text-xs text-fg-muted">وتغيّرت معها بيانات داخلية أخرى.</p>}
    </section>
  );
}

/** The records of an operation that took several at once. */
function Records({ item }: { item: AuditItem }) {
  const { records, recordCount } = item.log;
  if (!records?.length) return null;
  const more = (recordCount ?? records.length) - records.length;
  return (
    <section aria-label="السجلات المشمولة">
      <h3 className="text-sm font-semibold text-fg">السجلات المشمولة ({recordCount ?? records.length})</h3>
      <ul className="mt-2 max-h-72 divide-y divide-border overflow-y-auto rounded-md border border-border bg-surface-panel text-sm">
        {records.map((r, i) => (
          <li key={i} className="flex items-baseline justify-between gap-4 px-3 py-2.5">
            <span className="min-w-0 break-words text-fg">{r.label}</span>
            {r.amount !== undefined && <Amount amount={r.amount} className="flex-none font-semibold text-fg" />}
          </li>
        ))}
        {more > 0 && <li className="px-3 py-2.5 text-fg-muted">و{more} غيرها</li>}
      </ul>
    </section>
  );
}

function Actions({ item, sameRecord, onRecord, onPerson, clientExists }: Pick<AuditRowProps, 'item' | 'sameRecord' | 'onRecord' | 'onPerson' | 'clientExists'>) {
  const navigate = useNavigate();
  const { log } = item;
  return (
    <div className="flex flex-wrap gap-2">
      {sameRecord > 1 && (
        <Button size="sm" variant="outline" leftIcon={<History />} onClick={() => onRecord(item)}>
          تاريخ هذا السجل ({sameRecord})
        </Button>
      )}
      {clientExists && log.clientId && (
        <Button size="sm" variant="outline" leftIcon={<OpenInNew />} onClick={() => navigate(`/clients/${log.clientId}`)}>
          ملف العميل
        </Button>
      )}
      <Button size="sm" variant="ghost" onClick={() => onPerson(item)}>كل عمليات {log.userName}</Button>
    </div>
  );
}
