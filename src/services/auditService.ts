import { auditLogsService } from './firebaseService';
import { useAuthStore } from '../stores/useAuthStore';
import { normalizeRole } from '../core/access/principal';
import { inferAuditAction, inferAuditEntity } from '../core/audit/inferAuditAction';
import { describeDevice } from '../core/audit/auditDevice';
import type { AuditNote } from '../core/audit/describeAudit';

export interface WriteAuditParams extends AuditNote {
  summary: string;
}

/** كتابة سجل تدقيق — لا ترمي خطأ (لا تعطل العملية الأساسية) */
export async function writeAuditLog(params: WriteAuditParams): Promise<void> {
  try {
    const user = useAuthStore.getState().user;
    const summary = params.summary.trim();
    if (!summary) return;

    await auditLogsService.add({
      ...params,
      id: crypto.randomUUID(),
      action: params.action ?? inferAuditAction(summary),
      entity: params.entity ?? inferAuditEntity(summary),
      summary,
      userId: user?.id ?? '',
      userName: user?.displayName || user?.email || 'مستخدم',
      userRole: user ? normalizeRole(user.role) : undefined,
      device: typeof navigator === 'undefined' ? undefined : describeDevice(navigator.userAgent ?? '', navigator.maxTouchPoints),
      createdAt: new Date().toISOString(),
    });
  } catch (err) {
    console.warn('[audit]', err);
  }
}
