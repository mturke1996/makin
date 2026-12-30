import type { AuditAction, AuditChange, AuditLogEntry, AuditRecordLine, AuditValue } from '../../types';
import { getExpenseCategoryLabel } from '../expenseCategories';
import { formatDecimalNumber, formatMeasureUnit } from '../utils-formatters';
import { AUDIT_FIELDS, isSilentField, type AuditField, type AuditRecordKind } from './auditFields';

/** Names of the records a record points at, as they read at the moment of the operation. */
export interface AuditNames {
  client: (id: string) => string | undefined;
  phase: (id: string) => string | undefined;
  invoice: (id: string) => string | undefined;
}

interface NameSources {
  clients: readonly { id: string; name: string }[];
  projectPhases: readonly { id: string; name: string }[];
  invoices: readonly { id: string; invoiceNumber: string }[];
}

/** Looks names up in whatever `read` holds at that moment. */
export const namesFrom = (read: () => NameSources): AuditNames => ({
  client: (id) => read().clients.find((c) => c.id === id)?.name,
  phase: (id) => read().projectPhases.find((p) => p.id === id)?.name,
  invoice: (id) => read().invoices.find((i) => i.id === id)?.invoiceNumber,
});

export type AuditNote = Partial<
  Pick<
    AuditLogEntry,
    'action' | 'entity' | 'entityId' | 'clientId' | 'summary' | 'details' | 'entityName' | 'clientName' | 'phaseName' | 'amount' | 'changes' | 'beforeUnknown' | 'records' | 'recordCount'
  >
>;

type Row = Record<string, unknown>;

const MAX_TEXT = 300;
export const MAX_RECORD_LINES = 50;
const UNKNOWN = 'غير معروف';

/** Records are typed interfaces; here they are read field by field. */
const rowOf = (record: object | null | undefined): Row => (record ?? {}) as Row;

/** «Empty this field» on its way to the database (Firestore's delete marker). */
const isCleared = (value: unknown): boolean => typeof value === 'object' && value !== null && '_methodName' in value;

const isEmpty = (value: unknown): boolean => value === undefined || value === null || value === '' || isCleared(value);

function toDay(value: unknown): string | undefined {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const stamp = value as { toDate?: () => Date };
  const date = typeof stamp?.toDate === 'function' ? stamp.toDate() : new Date(value as string);
  if (Number.isNaN(date.getTime())) return undefined;
  const two = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** Lines of an invoice or a worker's agreement in one readable sentence. */
function linesText(value: unknown): string {
  if (!Array.isArray(value)) return '';
  return value
    .map((item) => {
      const line = rowOf(item);
      const title = String(line.description ?? line.title ?? '').trim() || 'بند';
      const quantity = Number(line.quantity) || 0;
      const price = Number(line.unitPrice) || 0;
      return quantity && price ? `${title} (${formatDecimalNumber(quantity)} × ${formatDecimalNumber(price)})` : title;
    })
    .join('، ');
}

/** One field of a record in the form the trail keeps. `undefined` = nothing there. */
function readField(field: AuditField, value: unknown, names: AuditNames): AuditValue | undefined {
  if (isEmpty(value)) return undefined;
  switch (field.source) {
    case 'client':
      return names.client(String(value)) ?? UNKNOWN;
    case 'phase':
      return names.phase(String(value)) ?? UNKNOWN;
    case 'invoice':
      return names.invoice(String(value)) ?? UNKNOWN;
    case 'category':
      return getExpenseCategoryLabel(String(value));
    case 'unit':
      return formatMeasureUnit(String(value)) || undefined;
    case 'lines':
      return linesText(value) || undefined;
    case 'count':
      return Array.isArray(value) ? value.length || undefined : undefined;
  }
  switch (field.kind) {
    case 'money':
    case 'number':
    case 'percent': {
      const n = Number(value);
      // A missing figure and a zero say the same thing here, and a zero tells the reader nothing.
      return Number.isFinite(n) && n !== 0 ? n : undefined;
    }
    case 'yesno':
      return value === true ? true : undefined;
    case 'date':
      return toDay(value);
    default: {
      const text = Array.isArray(value) ? value.filter((v) => typeof v === 'string').join('\n') : typeof value === 'object' ? '' : String(value);
      return text.trim() || undefined;
    }
  }
}

/** Long texts are cut around the first difference, so the part that changed is the part that is kept. */
function cutPair(from: AuditValue | undefined, to: AuditValue | undefined): [AuditValue | undefined, AuditValue | undefined] {
  const texts = [from, to].map((v) => (typeof v === 'string' ? v : ''));
  if (texts.every((t) => t.length <= MAX_TEXT)) return [from, to];
  let start = 0;
  if (from !== undefined && to !== undefined) {
    let at = 0;
    while (at < texts[0].length && at < texts[1].length && texts[0][at] === texts[1][at]) at++;
    start = at > MAX_TEXT / 2 ? at - 40 : 0;
  }
  const cut = (value: AuditValue | undefined) => {
    if (typeof value !== 'string') return value;
    const end = start + MAX_TEXT;
    return `${start > 0 ? '…' : ''}${value.slice(start, end)}${value.length > end ? '…' : ''}`;
  };
  return [cut(from), cut(to)];
}

const change = (field: string, from: AuditValue | undefined, to: AuditValue | undefined): AuditChange => {
  const [a, b] = cutPair(from, to);
  // Firestore refuses `undefined` anywhere inside a list, so an absent side is left out.
  return { field, ...(a !== undefined ? { from: a } : {}), ...(b !== undefined ? { to: b } : {}) };
};

/** Every field of the record worth reading, on one side only: what was added, or what was lost. */
export function snapshotChanges(kind: AuditRecordKind, record: object | undefined, side: 'from' | 'to', names: AuditNames): AuditChange[] {
  const row = rowOf(record);
  return Object.entries(AUDIT_FIELDS[kind]).flatMap(([key, field]) => {
    if (field.onlyWhenChanged) return [];
    const value = readField(field, row[key], names);
    if (value === undefined) return [];
    return [side === 'to' ? change(key, undefined, value) : change(key, value, undefined)];
  });
}

/** What an edit really changed. A field that was sent again with the same value is not a change. */
export function diffChanges(kind: AuditRecordKind, before: object | undefined, patch: object, names: AuditNames): AuditChange[] {
  const old = rowOf(before);
  const next = rowOf(patch);
  const fields = AUDIT_FIELDS[kind];
  const out: AuditChange[] = [];
  for (const [key, field] of Object.entries(fields)) {
    if (!(key in next) || next[key] === undefined) continue;
    const from = readField(field, old[key], names);
    const to = readField(field, next[key], names);
    if (from !== to) out.push(change(key, from, to));
  }
  const other = Object.keys(next).find(
    (key) =>
      !(key in fields) && !isSilentField(kind, key) && next[key] !== undefined &&
      !(isEmpty(old[key]) && isEmpty(next[key])) && JSON.stringify(old[key]) !== JSON.stringify(next[key]),
  );
  // Something this list has no name for: the reader is told that more changed, not left to think it did not.
  if (other) out.push({ field: other });
  return out;
}

/* ── How a record is called ───────────────────────────────────────────────────────────────────────────────── */

const NOUN: Record<AuditRecordKind, string> = {
  client: 'عميل', invoice: 'فاتورة', payment: 'دفعة', expense: 'مصروف', expense_invoice: 'فاتورة مصروفات', debt: 'دين',
  debt_party: 'طرف', worker: 'عامل', balance: 'عهدة', fund: 'حركة صندوق', phase: 'مرحلة', boq: 'بند كميات',
  milestone: 'دفعة مجدولة', site_report: 'تقرير موقع', letter: 'رسالة', supplier: 'مورّد', category: 'فئة مصروفات',
  user: 'مستخدم', backup: 'نسخة احتياطية',
};

const VERB: Record<AuditAction, string> = {
  create: 'إضافة', update: 'تعديل', delete: 'حذف', pay: 'تسديد', approve: 'اعتماد', reject: 'رفض', close: 'إغلاق',
  reopen: 'إعادة فتح', move: 'نقل', export: 'تنزيل', other: 'عملية على',
};

const NAME_FIELD: Partial<Record<AuditRecordKind, string>> = {
  client: 'name', invoice: 'invoiceNumber', expense: 'description', expense_invoice: 'invoiceNumber', debt: 'partyName',
  debt_party: 'name', worker: 'name', balance: 'userName', fund: 'userName', phase: 'name', boq: 'description',
  milestone: 'title', site_report: 'title', letter: 'subject', supplier: 'name', category: 'label', user: 'displayName',
};

/** The money an operation is about. A contract or a phase budget is a property of the record, not an amount that moved. */
const AMOUNT_FIELD: Partial<Record<AuditRecordKind, string>> = {
  invoice: 'total', payment: 'amount', expense: 'amount', expense_invoice: 'totalAmount', debt: 'amount',
  worker: 'totalAmount', balance: 'amount', fund: 'amount', boq: 'total', milestone: 'amount',
};

const shorten = (text: string, max = 90) => (text.length > max ? `${text.slice(0, max).trimEnd()}…` : text);

/** «تعديل مصروف «حديد تسليح»». A payment has no name of its own, so it is known by who paid it. */
export function auditSummary(action: AuditAction, kind: AuditRecordKind, name?: string): string {
  const head = `${VERB[action]} ${NOUN[kind]}`;
  if (!name) return head;
  return kind === 'payment' ? `${head} من «${name}»` : `${head} «${name}»`;
}

export interface DescribeInput {
  kind: AuditRecordKind;
  action: AuditAction;
  /** The id of an edited or deleted record, in case the record itself is not at hand. */
  id?: string;
  /** The record as it was (edits and deletes). Left out when this device does not hold it: the entry then says so. */
  before?: object;
  /** The new record (additions) or the fields that were sent (edits). */
  after?: object;
  names: AuditNames;
  /** Said instead of the usual sentence. */
  summary?: string;
  details?: string;
}

/**
 * Everything the trail keeps about one operation on one record. Called BEFORE the write, while the record is still in
 * memory as it was. It must never stand in the way of the operation, so a record in an unexpected shape gives a
 * shorter note instead of an error.
 */
export function describeAudit({ kind, action, id, before, after, names, summary, details }: DescribeInput): AuditNote {
  try {
    const patch = Object.fromEntries(Object.entries(rowOf(after)).filter(([, v]) => v !== undefined));
    const row: Row = { ...(id ? { id } : {}), ...rowOf(before), ...patch };
    const str = (key: string | undefined) => (key && !isEmpty(row[key]) && typeof row[key] === 'string' ? (row[key] as string).trim() : undefined);

    const clientId = kind === 'client' ? str('id') : str('clientId');
    const clientName =
      kind === 'client' ? str('name') : (clientId && names.client(clientId)) || str('clientName') || str('tempClientName');
    const phaseId = kind === 'phase' ? undefined : str('phaseId');
    const phaseName = kind === 'phase' ? str('name') : phaseId && names.phase(phaseId);
    const name = kind === 'payment' ? clientName : str(NAME_FIELD[kind]);
    const amount = Number(row[AMOUNT_FIELD[kind] ?? '']);
    const changes =
      action === 'create' ? snapshotChanges(kind, row, 'to', names)
        : action === 'delete' ? snapshotChanges(kind, before, 'from', names)
          : diffChanges(kind, before, patch, names);

    return {
      action,
      entity: kind,
      entityId: str('id'),
      clientId,
      clientName: clientName || undefined,
      phaseName: phaseName || undefined,
      entityName: name ? shorten(name, 160) : undefined,
      amount: Number.isFinite(amount) && amount !== 0 ? amount : undefined,
      changes,
      beforeUnknown: action !== 'create' && !before ? true : undefined,
      summary: summary ?? auditSummary(action, kind, name && shorten(name)),
      details,
    };
  } catch (error) {
    console.warn('[audit] describe', error);
    return { action, entity: kind, entityId: id, summary: summary ?? auditSummary(action, kind), details };
  }
}

/** The records of an operation that took several at once: the first fifty by name, and how many there were in all. */
export function recordLines(lines: AuditRecordLine[]): Pick<AuditNote, 'records' | 'recordCount'> {
  return {
    records: lines.slice(0, MAX_RECORD_LINES).map(({ label, amount }) => ({
      label: shorten(label.trim() || UNKNOWN, 120),
      ...(typeof amount === 'number' && Number.isFinite(amount) ? { amount } : {}),
    })),
    recordCount: lines.length,
  };
}

/** «المصروفات 12، المدفوعات 4»: what went with a record, without the empty kinds. */
export const countsText = (counts: readonly (readonly [label: string, count: number])[]): string =>
  counts.filter(([, n]) => n > 0).map(([label, n]) => `${label} ${n}`).join('، ');
