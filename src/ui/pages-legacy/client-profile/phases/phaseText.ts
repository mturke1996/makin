import type { ProjectPhase, ProjectPhaseStatus } from '../../../../types';
import { formatDayText } from '../../../../core/finance/clientRecords';
import { isPhaseClosed } from '../../../../core/finance/projectPhases';

export const PHASE_STATUS_TONE: Record<ProjectPhaseStatus, 'info' | 'warning' | 'success' | 'neutral' | 'brand'> = {
  planned: 'info',
  in_progress: 'success',
  completed: 'neutral',
  on_hold: 'warning',
};

/** «من 01/10/2026 إلى 20/12/2026»، والمغلقة يوم إغلاقها الفعلي. */
export function phaseDates(p: ProjectPhase): string {
  const start = formatDayText(p.startDate);
  const closed = isPhaseClosed(p) ? formatDayText(p.closedAt) : '';
  if (closed) return start ? `من ${start} وأُغلقت ${closed}` : `أُغلقت ${closed}`;
  const end = formatDayText(p.endDate);
  if (start && end) return `من ${start} إلى ${end}`;
  if (start) return `تبدأ ${start}`;
  if (end) return `تنتهي ${end}`;
  return '';
}

/** «سجل واحد»، «سجلان»، «5 سجلات»، «18 سجلاً». */
export function recordsPhrase(n: number): string {
  if (n === 1) return 'سجل واحد';
  if (n === 2) return 'سجلان';
  return n >= 3 && n <= 10 ? `${n} سجلات` : `${n} سجلاً`;
}
