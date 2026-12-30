import { normalizeRole, permissionDef } from '../../../core/access';
import { countsText, describeAudit, namesFrom } from '../../../core/audit/describeAudit';
import type { WriteAuditParams } from '../../../services/auditService';
import type { Permission } from '../../../core/access';
import { describeAccess } from './accessSummaryModel';

/** What the audit trail says about accounts: who may enter the system, and what each person may do in it. */
export interface AuditedUser {
  id: string;
  displayName?: string;
  email?: string;
  role?: string;
  permissions?: unknown;
}

const NO_LOOKUP = namesFrom(() => ({ clients: [], projectPhases: [], invoices: [] }));
const labels = (ids: readonly Permission[]) => ids.map((id) => permissionDef(id).label).join('، ');

/** An admin holds every permission by definition, so a list is only worth reading for an employee. */
const held = (user: AuditedUser): readonly Permission[] =>
  normalizeRole(user.role) === 'employee' ? describeAccess('employee', user.permissions).permissions : [];

const row = (user: AuditedUser) => ({
  id: user.id, displayName: user.displayName, email: user.email, role: normalizeRole(user.role), permissions: labels(held(user)),
});

const written = (input: Parameters<typeof describeAudit>[0]): WriteAuditParams => {
  const note = describeAudit(input);
  return { ...note, summary: note.summary ?? 'عملية على مستخدم' };
};

export const userCreatedNote = (user: AuditedUser): WriteAuditParams =>
  written({ kind: 'user', action: 'create', after: row(user), names: NO_LOOKUP });

export function userEditedNote(before: AuditedUser, after: Omit<AuditedUser, 'id' | 'email'>): WriteAuditParams {
  const had = held(before);
  const has = held({ ...before, ...after });
  const was = normalizeRole(before.role);
  const now = normalizeRole(after.role);
  // Permissions are compared between two employee lists. Someone who stops being an admin gets a list for the first
  // time, so it is given whole; someone who becomes one may do everything, and nothing was «taken away».
  const permissions =
    now === 'admin' ? {}
      : was === 'admin' ? { permissions: labels(has) }
        : { permissionsAdded: labels(has.filter((p) => !had.includes(p))), permissionsRemoved: labels(had.filter((p) => !has.includes(p))) };
  return written({
    kind: 'user',
    action: 'update',
    before: { id: before.id, displayName: before.displayName, role: was },
    after: { displayName: after.displayName, role: now, ...permissions },
    names: NO_LOOKUP,
  });
}

export const userDeletedNote = (user: AuditedUser, removed: { balances: number; expenses: number }): WriteAuditParams => {
  const went = countsText([['العهد', removed.balances], ['المصروفات المفتوحة', removed.expenses]]);
  return written({ kind: 'user', action: 'delete', before: row(user), names: NO_LOOKUP, details: went ? `حُذف معه: ${went}` : undefined });
};

/** The password itself is never known here, only that it was changed or that a link was sent. */
export const passwordNote = (user: Pick<AuditedUser, 'id' | 'displayName'>, what: string): WriteAuditParams => ({
  action: 'update', entity: 'user', entityId: user.id || undefined, entityName: user.displayName, summary: `${what} «${user.displayName ?? ''}»`,
});
