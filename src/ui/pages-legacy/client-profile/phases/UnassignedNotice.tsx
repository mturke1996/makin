import { Timeline } from '../../../../design-system/icons';
import { Amount, Button } from '../../../../design-system/primitives';
import { ProfileCallout } from '../profileUi';

/** Records that belong to no phase, with the way to file them. Shown only to someone who may move them. */
export function UnassignedNotice({ label, amount, onAssign }: { label: string; amount?: number; onAssign: () => void }) {
  return (
    <ProfileCallout
      tone="info"
      icon={<Timeline sx={{ fontSize: 22 }} />}
      title={`${label} بدون مرحلة`}
      figure={amount === undefined ? undefined : <Amount amount={amount} />}
      action={
        <Button size="sm" variant="outline" className="min-h-11" onClick={onAssign}>
          توزيع على المراحل
        </Button>
      }
    >
      لا تدخل في حساب أي مرحلة حتى تختار مرحلتها.
    </ProfileCallout>
  );
}
