import { describe, expect, it } from 'vitest';
import type { AuditLogEntry } from '../../../types';
import {
  NO_FILTER, auditItem, countPeople, countSections, dayLabel, filterAudit, groupByDay, periodStart, type AuditFilter,
} from './auditView';

const NOW = new Date(2026, 11, 30, 15, 0);
const at = (daysAgo: number, hour = 10) => new Date(2026, 11, 30 - daysAgo, hour).toISOString();
const entry = (id: string, over: Partial<AuditLogEntry>): AuditLogEntry =>
  ({ id, summary: '', action: 'other', userId: 'u1', userName: 'أحمد', createdAt: at(0), ...over }) as AuditLogEntry;

const clients = new Map([['c1', 'شركة الواحة']]);
const items = [
  entry('edit', { summary: 'تعديل مصروف «حديد»', action: 'update', entity: 'expense', entityId: 'e1', entityName: 'حديد', clientId: 'c1', amount: 17250.5, changes: [{ field: 'amount', from: 18500, to: 17250.5 }], userRole: 'admin' }),
  entry('note', { summary: 'تعديل مصروف «رمل»', action: 'update', entity: 'expense', entityId: 'e2', changes: [{ field: 'notes', to: 'وصل الموقع' }], userId: 'u2', userName: 'سالم', userRole: 'employee' }),
  entry('new', { summary: 'إضافة مصروف «حديد»', action: 'create', entity: 'expense', entityId: 'e1', entityName: 'حديد', changes: [{ field: 'amount', to: 18500 }], createdAt: at(1), userId: 'u2', userName: 'سالم' }),
  entry('role', { summary: 'تعديل مستخدم «سالم»', action: 'update', entity: 'user', entityId: 'u2', changes: [{ field: 'role', from: 'employee', to: 'admin' }], createdAt: at(6) }),
  // Entries from before the details were kept.
  entry('old', { summary: 'تم حذف الدفعة', action: 'other', createdAt: at(12) }),
  entry('older', { summary: 'تم إضافة العميل بنجاح', createdAt: at(45), userId: '', userName: 'م. خالد' }),
].map((log) => auditItem(log, clients));
const ids = (patch: Partial<AuditFilter>, skip?: keyof AuditFilter) => filterAudit(items, { ...NO_FILTER, ...patch }, skip, NOW).map((i) => i.id);

describe('audit log view', () => {
  it('works out what an old entry was about from its sentence', () => {
    expect(items.find((i) => i.id === 'old')).toMatchObject({ action: 'delete', section: 'payments', bare: true, sensitive: true });
    expect(items.find((i) => i.id === 'older')).toMatchObject({ action: 'create', section: 'clients', bare: true, personKey: 'م. خالد' });
    expect(items.find((i) => i.id === 'edit')).toMatchObject({ bare: false, clientName: 'شركة الواحة' });
  });

  it('counts deletions, moved amounts and changed permissions as sensitive, and nothing else', () => {
    expect(ids({ action: 'sensitive' })).toEqual(['edit', 'role', 'old']);
  });

  it('narrows by kind, person, section, period and record together', () => {
    expect(ids({ action: 'update' })).toEqual(['edit', 'note', 'role']);
    expect(ids({ person: 'u2' })).toEqual(['note', 'new']);
    expect(ids({ section: 'expenses', person: 'u1' })).toEqual(['edit']);
    expect(ids({ period: 'today' })).toEqual(['edit', 'note']);
    expect(ids({ period: 'week' })).toEqual(['edit', 'note', 'new', 'role']);
    expect(ids({ period: 'month' })).toEqual(['edit', 'note', 'new', 'role', 'old']);
    expect(ids({ record: { id: 'e1', label: 'حديد' } })).toEqual(['edit', 'new']);
  });

  it('finds an entry by a value it had before, a client, an amount, or several words in any order', () => {
    expect(ids({ query: '18500' })).toEqual(['edit', 'new']);
    expect(ids({ query: 'الواحه' })).toEqual(['edit']);
    expect(ids({ query: 'سالم رمل' })).toEqual(['note']);
    expect(ids({ query: 'لا وجود له' })).toEqual([]);
  });

  it('finds an amount written the way the screen shows it', () => {
    expect(ids({ query: '18,500' })).toEqual(['edit', 'new']);
    expect(ids({ query: '17,250.500' })).toEqual(['edit']);
    expect(ids({ query: '18,50' })).toEqual(['edit', 'new']);
    expect(ids({ query: '١٨٬٥٠٠٫٠٠٠' })).toEqual(['edit', 'new']);
  });

  it('counts what a tap would show and keeps the chosen one at zero', () => {
    const chosen: AuditFilter = { ...NO_FILTER, section: 'users', person: 'u2' };
    expect(countPeople(filterAudit(items, chosen, 'person', NOW), 'u2', items)).toEqual([
      { key: 'u1', name: 'أحمد', role: undefined, count: 1 },
      { key: 'u2', name: 'سالم', role: 'employee', count: 0 },
    ]);
    expect(countSections(filterAudit(items, chosen, 'section', NOW), 'users').map((s) => [s.id, s.count])).toEqual([['expenses', 2], ['users', 0]]);
  });

  it('groups by day and names the near days', () => {
    expect(groupByDay(items).map((g) => [g.day, g.items.length])).toEqual([['2026-12-30', 2], ['2026-12-29', 1], ['2026-12-24', 1], ['2026-12-18', 1], ['2026-11-15', 1]]);
    expect(dayLabel('2026-12-30', NOW)).toEqual({ name: 'اليوم', date: '30/12/2026' });
    expect(dayLabel('2026-12-29', NOW).name).toBe('أمس');
    expect(dayLabel('2026-12-24', NOW).name).toBe('الخميس');
    expect(dayLabel(auditItem(entry('x', { createdAt: 'broken' }), clients).day, NOW)).toEqual({ name: 'تاريخ غير معروف' });
    expect(periodStart('week', NOW)).toBe('2026-12-24');
  });
});
