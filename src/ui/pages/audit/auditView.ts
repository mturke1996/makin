import dayjs from 'dayjs';
import type { AuditAction, AuditChange, AuditLogEntry } from '../../../types';
import { auditFieldOf, auditOptionText } from '../../../core/audit/auditFields';
import { inferAuditAction, inferAuditEntity } from '../../../core/audit/inferAuditAction';
import { normalizeSearch } from '../../../core/finance/clientActivity';

/** The parts of the company an operation can belong to, in the order of the navigation. */
export const SECTIONS = [
  { id: 'clients', label: 'العملاء', entities: ['client'] },
  { id: 'phases', label: 'المراحل والكميات', entities: ['phase', 'boq', 'site_report'] },
  { id: 'workers', label: 'العمال', entities: ['worker'] },
  { id: 'invoices', label: 'الفواتير', entities: ['invoice'] },
  { id: 'payments', label: 'المدفوعات', entities: ['payment', 'milestone'] },
  { id: 'expenses', label: 'المصروفات', entities: ['expense', 'expense_invoice', 'supplier', 'category'] },
  { id: 'custody', label: 'العهد', entities: ['balance', 'fund'] },
  { id: 'debts', label: 'الديون', entities: ['debt', 'debt_party'] },
  { id: 'letters', label: 'الرسائل', entities: ['letter'] },
  { id: 'users', label: 'المستخدمون', entities: ['user'] },
  { id: 'backup', label: 'النسخ الاحتياطي', entities: ['backup'] },
  { id: 'other', label: 'أخرى', entities: [] },
] as const;
export type SectionId = (typeof SECTIONS)[number]['id'];

export const ACTION_LABELS: Record<AuditAction, string> = {
  create: 'إضافة', update: 'تعديل', delete: 'حذف', pay: 'سداد', approve: 'اعتماد', reject: 'رفض', move: 'نقل', close: 'إغلاق',
  reopen: 'إعادة فتح', export: 'تنزيل', other: 'أخرى',
};
export const ACTIONS = Object.keys(ACTION_LABELS) as AuditAction[];

/** One entry with everything the list needs worked out once: old entries said less, so what can be known is filled in. */
export interface AuditItem {
  id: string;
  log: AuditLogEntry;
  action: AuditAction;
  entity: string;
  section: SectionId;
  /** The person, by id where there is one: two people may share a name, and a name may change. */
  personKey: string;
  day: string;
  clientName?: string;
  /** Written before the details were kept: nothing but a sentence, a name and a time. */
  bare: boolean;
  /** A deletion, or an edit that moved an amount or a permission: what a manager looks for first. */
  sensitive: boolean;
  search: string;
}

const sectionOf = (entity: string): SectionId => SECTIONS.find((s) => (s.entities as readonly string[]).includes(entity))?.id ?? 'other';

const PERMISSION_FIELDS = new Set(['role', 'permissions', 'permissionsAdded', 'permissionsRemoved']);

export const isMoneyChange = (entity: string, change: AuditChange): boolean => auditFieldOf(entity, change.field)?.kind === 'money';

export function auditItem(log: AuditLogEntry, clientNames: ReadonlyMap<string, string>): AuditItem {
  const action = log.action in ACTION_LABELS && log.action !== 'other' ? log.action : inferAuditAction(log.summary);
  const entity = log.entity && log.entity !== 'record' ? log.entity : inferAuditEntity(log.summary);
  const at = dayjs(log.createdAt);
  const clientName = log.clientName ?? (log.clientId ? clientNames.get(log.clientId) : undefined);
  const changes = log.changes ?? [];
  const words = changes.flatMap((c) => [c.from, c.to].filter((v) => v !== undefined).map((v) => auditOptionText(auditFieldOf(entity, c.field), v!)));
  return {
    id: log.id,
    log,
    action,
    entity,
    section: sectionOf(entity),
    personKey: log.userId || log.userName,
    day: at.isValid() ? at.format('YYYY-MM-DD') : 'unknown',
    clientName,
    bare: !log.changes && !log.records && !log.entityName && !log.details,
    sensitive:
      action === 'delete' ||
      (action === 'update' && changes.some((c) => isMoneyChange(entity, c) || (entity === 'user' && PERMISSION_FIELDS.has(c.field)))),
    search: normalizeSearch(
      [
        log.summary, log.userName, clientName, log.phaseName, log.entityName, log.details, log.device, log.amount, ACTION_LABELS[action],
        ...words, ...(log.records ?? []).map((r) => r.label),
      ].filter((v) => v !== undefined && v !== '').join(' '),
    ),
  };
}

export type PeriodId = 'all' | 'today' | 'week' | 'month';
export const PERIODS: readonly { value: PeriodId; label: string }[] = [
  { value: 'all', label: 'الكل' },
  { value: 'today', label: 'اليوم' },
  { value: 'week', label: '7 أيام' },
  { value: 'month', label: '30 يوماً' },
];

export type ActionFilter = 'all' | 'sensitive' | AuditAction;

export interface AuditFilter {
  query: string;
  action: ActionFilter;
  period: PeriodId;
  person: string | null;
  section: SectionId | null;
  /** The history of one record. */
  record: { id: string; label: string } | null;
}

export const NO_FILTER: AuditFilter = { query: '', action: 'all', period: 'all', person: null, section: null, record: null };

/** First day (YYYY-MM-DD) of a period that ends today. */
export function periodStart(period: PeriodId, now: Date = new Date()): string | null {
  if (period === 'all') return null;
  const back = { today: 0, week: 6, month: 29 }[period];
  return dayjs(now).subtract(back, 'day').format('YYYY-MM-DD');
}

type Skip = keyof AuditFilter;

/** «17,250.500», as the screen writes it, becomes the 17250.5 an entry holds; half-typed amounts work too. */
const plainNumber = (word: string): string =>
  /^\d[\d,٬]*(\.\d*)?$/.test(word) ? word.replace(/[,٬]/g, '').replace(/\.0*$|(\.\d*?)0+$/, '$1') : word;

/** Items that pass the filter. `skip` leaves one part out, for the counts beside its own choices. */
export function filterAudit(items: readonly AuditItem[], filter: AuditFilter, skip?: Skip, now?: Date): AuditItem[] {
  const from = skip === 'period' ? null : periodStart(filter.period, now);
  const words = skip === 'query' ? [] : normalizeSearch(filter.query).split(' ').map(plainNumber).filter(Boolean);
  return items.filter(
    (item) =>
      (!from || (item.day !== 'unknown' && item.day >= from)) &&
      (skip === 'action' || filter.action === 'all' || (filter.action === 'sensitive' ? item.sensitive : item.action === filter.action)) &&
      (skip === 'person' || !filter.person || item.personKey === filter.person) &&
      (skip === 'section' || !filter.section || item.section === filter.section) &&
      (skip === 'record' || !filter.record || item.log.entityId === filter.record.id) &&
      words.every((word) => item.search.includes(word)),
  );
}

export interface PersonCount {
  key: string;
  name: string;
  role?: string;
  count: number;
}

/** Who did what is listed, the busiest first. The newest entry gives the name the person goes by now. */
export function countPeople(items: readonly AuditItem[], selected: string | null, all: readonly AuditItem[] = items): PersonCount[] {
  const people = new Map<string, PersonCount>();
  for (const { personKey: key, log } of items) {
    const known = people.get(key);
    if (known) known.count += 1;
    else people.set(key, { key, name: log.userName || 'غير معروف', role: log.userRole, count: 1 });
    const person = people.get(key)!;
    person.role ??= log.userRole;
  }
  // The chosen person stays in the list with a zero, so the choice can be undone where it was made.
  if (selected && !people.has(selected)) {
    const log = all.find((i) => i.personKey === selected)?.log;
    people.set(selected, { key: selected, name: log?.userName || 'غير معروف', role: log?.userRole, count: 0 });
  }
  return [...people.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ar'));
}

export function countSections(items: readonly AuditItem[], selected: SectionId | null): { id: SectionId; label: string; count: number }[] {
  const counts = new Map<SectionId, number>();
  for (const item of items) counts.set(item.section, (counts.get(item.section) ?? 0) + 1);
  return SECTIONS.filter((s) => counts.has(s.id) || s.id === selected).map((s) => ({ id: s.id, label: s.label, count: counts.get(s.id) ?? 0 }));
}

/** Entries come newest first; that order is kept inside each day. */
export function groupByDay(items: readonly AuditItem[]): { day: string; items: AuditItem[] }[] {
  const groups: { day: string; items: AuditItem[] }[] = [];
  for (const item of items) {
    const last = groups[groups.length - 1];
    if (last && last.day === item.day) last.items.push(item);
    else groups.push({ day: item.day, items: [item] });
  }
  return groups;
}

const weekday = new Intl.DateTimeFormat('ar-u-nu-latn', { weekday: 'long' });
const clock = new Intl.DateTimeFormat('ar-u-nu-latn', { hour: 'numeric', minute: '2-digit' });
const clockExact = new Intl.DateTimeFormat('ar-u-nu-latn', { hour: 'numeric', minute: '2-digit', second: '2-digit' });

export function dayLabel(day: string, now: Date = new Date()): { name: string; date?: string } {
  if (day === 'unknown') return { name: 'تاريخ غير معروف' };
  const d = dayjs(day);
  const date = d.format('DD/MM/YYYY');
  const today = dayjs(now).startOf('day');
  if (d.isSame(today, 'day')) return { name: 'اليوم', date };
  if (d.isSame(today.subtract(1, 'day'), 'day')) return { name: 'أمس', date };
  return { name: weekday.format(d.toDate()), date };
}

export function timeText(iso: string): string {
  const d = dayjs(iso);
  return d.isValid() ? clock.format(d.toDate()) : '';
}

export function momentText(iso: string): string {
  const d = dayjs(iso);
  return d.isValid() ? `${weekday.format(d.toDate())} ${d.format('DD/MM/YYYY')}، ${clockExact.format(d.toDate())}` : 'غير معروف';
}
