import { useState } from 'react';
import { Lock, WarningAmber } from '../../../../design-system/icons';
import { Button, Input, Sheet, Textarea } from '../../../../design-system/primitives';
import { todayDay } from '../../../../core/finance/clientRecords';
import { phaseCloseWarnings, type PhaseAccount } from '../../../../core/finance/projectPhases';
import { ProfileCallout } from '../profileUi';
import { PhaseAccountPanel } from './PhaseAccountPanel';

interface ClosePhaseSheetProps {
  open: boolean;
  account: PhaseAccount;
  /** Records of the project that belong to no phase, as far as this person sees. */
  unassignedCount: number;
  spentKnown: boolean;
  collectedKnown: boolean;
  full: boolean;
  onClose: () => void;
  /** Opens the distribution screen. Omitted when this person may not move records. */
  onAssign?: () => void;
  onConfirm: (closing: { closedAt: string; note?: string }) => Promise<void>;
}

/** Closes one phase: its final figures, what still needs a look, the day it ended, and what closing does. */
export function ClosePhaseSheet({
  open,
  account,
  unassignedCount,
  spentKnown,
  collectedKnown,
  full,
  onClose,
  onAssign,
  onConfirm,
}: ClosePhaseSheetProps) {
  const today = todayDay();
  const [closedAt, setClosedAt] = useState(today);
  const [note, setNote] = useState('');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);

  const start = account.phase?.startDate?.slice(0, 10) ?? '';
  const problem = !closedAt
    ? 'حدد تاريخ الإغلاق'
    : closedAt > today
      ? 'لا يمكن أن يكون تاريخ الإغلاق في المستقبل'
      : start && closedAt < start
        ? 'تاريخ الإغلاق قبل تاريخ بدء المرحلة'
        : '';
  // Records dated after the closing day are usually a wrong date, or belong to the next phase.
  const lateRecords = !problem && account.lastDay > closedAt;
  const warnings = [
    ...phaseCloseWarnings(account, unassignedCount),
    ...(lateRecords ? ['في المرحلة سجلات بتاريخ بعد يوم الإغلاق. راجع تاريخها أو تاريخ الإغلاق.'] : []),
  ];

  const submit = async () => {
    setTried(true);
    if (problem || busy) return;
    setBusy(true);
    try {
      await onConfirm({ closedAt, note: note.trim() || undefined });
      onClose();
    } catch {
      /* toasted by the store */
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={() => {
        if (!busy) onClose();
      }}
      mobile="bottom"
      maxWidth="sm"
      title={`إغلاق مرحلة «${account.name}»`}
      footer={
        <div className="grid grid-cols-2 gap-3">
          <Button variant="outline" disabled={busy} onClick={onClose}>
            إلغاء
          </Button>
          <Button loading={busy} leftIcon={<Lock sx={{ fontSize: 18 }} />} onClick={submit}>
            إغلاق المرحلة
          </Button>
        </div>
      }
    >
      <div className="space-y-4 p-4 lg:p-6">
        <PhaseAccountPanel account={account} spentKnown={spentKnown} collectedKnown={collectedKnown} full={full} />

        {warnings.length > 0 && (
          <ProfileCallout
            tone="warning"
            icon={<WarningAmber sx={{ fontSize: 22 }} />}
            title="راجع قبل الإغلاق"
            action={
              unassignedCount > 0 && onAssign ? (
                <Button size="sm" variant="outline" className="min-h-11" disabled={busy} onClick={onAssign}>
                  توزيع السجلات
                </Button>
              ) : undefined
            }
          >
            <ul className="space-y-1">
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </ProfileCallout>
        )}

        <Input
          type="date"
          label="تاريخ الإغلاق"
          value={closedAt}
          max={today}
          disabled={busy}
          onChange={(e) => setClosedAt(e.target.value)}
          error={tried || closedAt > today ? problem || undefined : undefined}
        />
        <Textarea
          label="ملاحظة (اختياري)"
          rows={2}
          value={note}
          disabled={busy}
          onChange={(e) => setNote(e.target.value)}
          placeholder="مثل: سُلّمت المرحلة للعميل ووقّع على الكشف"
        />

        <p className="text-sm leading-relaxed text-fg-subtle">
          بعد الإغلاق لا يُضاف إلى المرحلة مصروف ولا دفعة، ولا يُعدَّل ما سُجّل فيها. المراحل الأخرى لا تتأثر، ويمكنك إعادة فتحها في أي وقت.
        </p>
      </div>
    </Sheet>
  );
}
