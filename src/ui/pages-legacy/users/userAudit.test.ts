import { describe, expect, it } from 'vitest';
import { passwordNote, userCreatedNote, userDeletedNote, userEditedNote } from './userAudit';

const salem = { id: 'u2', displayName: 'سالم', email: 's@x.y', role: 'employee', permissions: ['clients.view', 'expenses.create'] };

describe('accounts in the audit trail', () => {
  it('names the permissions that were given and taken away', () => {
    const note = userEditedNote(salem, { displayName: 'سالم', role: 'employee', permissions: ['clients.view', 'payments.view'] });
    expect(note.summary).toBe('تعديل مستخدم «سالم»');
    expect(note.changes).toEqual([
      { field: 'permissionsAdded', to: 'عرض المدفوعات' },
      { field: 'permissionsRemoved', to: 'تسجيل مصروفاته' },
    ]);
  });

  it('reports a promotion to admin as a change of role', () => {
    const note = userEditedNote(salem, { displayName: 'سالم', role: 'admin', permissions: [] });
    expect(note.changes).toContainEqual({ field: 'role', from: 'employee', to: 'admin' });
    // An admin may do everything: the old list is not «taken away».
    expect(note.changes?.some((c) => c.field === 'permissionsRemoved')).toBe(false);
  });

  it('gives the whole list of someone who stops being an admin', () => {
    const note = userEditedNote({ ...salem, role: 'admin' }, { displayName: 'سالم', role: 'employee', permissions: ['clients.view'] });
    expect(note.changes).toEqual([{ field: 'role', from: 'admin', to: 'employee' }, { field: 'permissions', to: 'عرض العملاء' }]);
  });

  it('keeps who was added and what went with a removed account', () => {
    expect(userCreatedNote(salem)).toMatchObject({ action: 'create', entity: 'user', entityId: 'u2', entityName: 'سالم' });
    expect(userDeletedNote(salem, { balances: 2, expenses: 0 }).details).toBe('حُذف معه: العهد 2');
  });

  it('never holds a password', () => {
    expect(passwordNote({ id: 'u2', displayName: 'سالم' }, 'تغيير كلمة مرور')).toEqual({
      action: 'update', entity: 'user', entityId: 'u2', entityName: 'سالم', summary: 'تغيير كلمة مرور «سالم»',
    });
  });
});
