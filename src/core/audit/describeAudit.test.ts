import { describe, expect, it, vi } from 'vitest';
import { AUDIT_FIELDS, auditFieldLabel, auditOptionText, auditFieldOf } from './auditFields';
import { countsText, describeAudit, diffChanges, namesFrom, recordLines, snapshotChanges } from './describeAudit';
import { describeDevice } from './auditDevice';
import { inferAuditAction } from './inferAuditAction';

const names = namesFrom(() => ({
  clients: [{ id: 'c1', name: 'شركة النور' }, { id: 'c2', name: 'أحمد سالم' }],
  projectPhases: [{ id: 'p1', name: 'الأساسات' }, { id: 'p2', name: 'التشطيب' }],
  invoices: [{ id: 'i1', invoiceNumber: 'INV-7' }],
}));
const cleared = { _methodName: 'deleteField' };
const expense = {
  id: 'e1', clientId: 'c1', phaseId: 'p1', description: 'حديد تسليح', amount: 500, category: 'cement', date: '2026-10-20',
  isClosed: false, userId: 'u1', createdBy: 'علي', createdAt: '2026-10-20T08:00:00.000Z', updatedAt: '2026-10-20T08:00:00.000Z',
};

describe('an edit', () => {
  it('keeps each changed field before and after, in words where the value points at another record', () => {
    const note = describeAudit({
      kind: 'expense', action: 'update', before: expense, names,
      after: { amount: 700, phaseId: 'p2', description: 'حديد تسليح', updatedAt: 'later', userId: 'u1' },
    });
    expect(note.changes).toEqual([
      { field: 'amount', from: 500, to: 700 },
      { field: 'phaseId', from: 'الأساسات', to: 'التشطيب' },
    ]);
    expect(note).toMatchObject({
      action: 'update', entity: 'expense', entityId: 'e1', entityName: 'حديد تسليح', clientId: 'c1', clientName: 'شركة النور',
      phaseName: 'التشطيب', amount: 700, summary: 'تعديل مصروف «حديد تسليح»',
    });
  });

  it('says a field was emptied, whether by null, an empty text or the delete marker', () => {
    for (const gone of [null, '', cleared]) {
      expect(diffChanges('expense', { ...expense, notes: 'قديم' }, { notes: gone }, names)).toEqual([{ field: 'notes', from: 'قديم' }]);
    }
  });

  it('does not call a missing figure becoming zero a change', () => {
    expect(diffChanges('client', { id: 'c1' }, { contractValue: 0, profitPercentage: 0, notes: '' }, names)).toEqual([]);
  });

  it('never drops a change it has no name for', () => {
    const changes = diffChanges('expense', expense, { somethingNew: 3 }, names);
    expect(changes).toEqual([{ field: 'somethingNew' }]);
    expect(auditFieldLabel('expense', 'somethingNew')).toBe('بيانات أخرى');
  });

  it('cuts a long text around what changed, so both sides still differ', () => {
    const base = 'أ'.repeat(900);
    const [change] = diffChanges('site_report', { workCompleted: `${base} قديم` }, { workCompleted: `${base} جديد` }, names);
    expect(change.from).not.toBe(change.to);
    expect(String(change.to)).toContain('جديد');
    expect(String(change.to).length).toBeLessThan(310);
  });

  it('works for a record this device does not hold', () => {
    const note = describeAudit({ kind: 'invoice', action: 'update', id: 'gone', after: { status: 'paid' }, names });
    // «Unknown before» is said as such: an absent `from` alone would read as «the field was empty».
    expect(note).toMatchObject({ entityId: 'gone', beforeUnknown: true, changes: [{ field: 'status', to: 'paid' }], summary: 'تعديل فاتورة' });
    expect(describeAudit({ kind: 'expense', action: 'update', id: 'e1', before: expense, after: { amount: 1 }, names }).beforeUnknown).toBeUndefined();
    expect(note.clientName).toBeUndefined();
  });
});

describe('an addition and a removal', () => {
  it('keeps the whole record on the side it belongs to', () => {
    const added = describeAudit({ kind: 'payment', action: 'create', after: { id: 'x', clientId: 'c2', invoiceId: 'i1', amount: 1200.5, paymentMethod: 'cash', paymentDate: '2026-11-01' }, names });
    expect(added.summary).toBe('إضافة دفعة من «أحمد سالم»');
    expect(added.changes).toEqual([
      { field: 'amount', to: 1200.5 }, { field: 'clientId', to: 'أحمد سالم' }, { field: 'invoiceId', to: 'INV-7' },
      { field: 'paymentMethod', to: 'cash' }, { field: 'paymentDate', to: '2026-11-01' },
    ]);
    const removed = describeAudit({ kind: 'expense', action: 'delete', before: expense, names });
    expect(removed.changes?.every((c) => c.to === undefined && c.from !== undefined)).toBe(true);
    expect(removed.changes?.find((c) => c.field === 'amount')).toEqual({ field: 'amount', from: 500 });
    expect(removed.amount).toBe(500);
  });

  it('does not repeat who recorded it, but reports it when it changes hands', () => {
    expect(snapshotChanges('expense', expense, 'to', names).some((c) => c.field === 'createdBy')).toBe(false);
    expect(diffChanges('expense', expense, { createdBy: 'سالم' }, names)).toEqual([{ field: 'createdBy', from: 'علي', to: 'سالم' }]);
  });

  it('reads an invoice by its lines', () => {
    const [line] = snapshotChanges('invoice', { items: [{ description: 'دهان', quantity: 2, unitPrice: 50 }, { description: 'نقل' }] }, 'to', names);
    expect(line).toEqual({ field: 'items', to: 'دهان (2 × 50)، نقل' });
  });
});

describe('what reaches the database', () => {
  it('holds no undefined inside a list (Firestore refuses the whole entry)', () => {
    const note = describeAudit({ kind: 'expense', action: 'update', before: { ...expense, notes: 'x' }, after: { notes: cleared, amount: 3, unknown: 1 }, names });
    for (const change of note.changes ?? []) expect(Object.values(change)).not.toContain(undefined);
    for (const line of recordLines([{ label: 'أ' }, { label: 'ب', amount: 2 }]).records ?? []) expect(Object.values(line)).not.toContain(undefined);
  });

  it('never stands in the way of the operation', () => {
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const broken = { get id(): string { throw new Error('boom'); } };
    expect(describeAudit({ kind: 'expense', action: 'delete', before: broken, names })).toMatchObject({ action: 'delete', entity: 'expense', summary: 'حذف مصروف' });
    quiet.mockRestore();
  });

  it('keeps fifty names of a large operation and its real count', () => {
    const many = recordLines(Array.from({ length: 120 }, (_, i) => ({ label: `م ${i}` })));
    expect(many.records).toHaveLength(50);
    expect(many.recordCount).toBe(120);
  });
});

describe('words on screen', () => {
  it('has a name for every field and an answer for every option', () => {
    for (const [kind, fields] of Object.entries(AUDIT_FIELDS)) {
      for (const [key, field] of Object.entries(fields)) {
        expect(auditFieldLabel(kind, key), `${kind}.${key}`).toMatch(/[؀-ۿ]/);
        if (field.kind === 'option') expect(Object.keys(field.options ?? {}).length).toBeGreaterThan(1);
      }
    }
    expect(auditOptionText(auditFieldOf('expense', 'approvalStatus'), 'rejected')).toBe('مرفوض');
    expect(auditOptionText(auditFieldOf('letter', 'showStamp'), true)).toBe('نعم');
    expect(auditOptionText(auditFieldOf('invoice', 'status'), 'not-a-status')).toBe('not-a-status');
  });

  it('counts only what there was', () => {
    expect(countsText([['المصروفات', 3], ['الديون', 0], ['العمال', 1]])).toBe('المصروفات 3، العمال 1');
  });

  it('places the device without identifying it', () => {
    expect(describeDevice('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Mobile Safari/537.36')).toBe('Chrome على هاتف Android');
    expect(describeDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.4 Safari/605.1.15', 5)).toBe('Safari على جهاز iPad');
    expect(describeDevice('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/129.0 Safari/537.36 Edg/129.0')).toBe('Edge على كمبيوتر Windows');
    expect(describeDevice('')).toBeUndefined();
  });

  it('reads the kind of an old entry from its sentence', () => {
    expect(inferAuditAction('تم اعتماد 3 مصروفاً')).toBe('approve');
    expect(inferAuditAction('تم رفض المصروف «س»')).toBe('reject');
    expect(inferAuditAction('تم حذف المصروف نهائياً')).toBe('delete');
  });
});
