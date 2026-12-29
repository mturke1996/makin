import { LockOutlined, Timeline } from '../../../design-system/icons';
import { Badge } from '../../../design-system/primitives';

/** The project phase of a record, on its row. A long name is cut with an ellipsis instead of pushing the row wide. */
export function PhaseBadge({ name, locked = false }: { name: string | undefined; locked?: boolean }) {
  if (!name) return null;
  const Icon = locked ? LockOutlined : Timeline;
  return (
    <Badge className="max-w-full" title={`المرحلة: ${name}${locked ? ' (مغلقة)' : ''}`}>
      <Icon aria-hidden sx={{ fontSize: 14 }} className="flex-none" />
      <span className="truncate">{name}</span>
      {locked && <span className="flex-none">(مغلقة)</span>}
    </Badge>
  );
}
