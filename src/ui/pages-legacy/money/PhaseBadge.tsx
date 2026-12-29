import { Timeline } from '../../../design-system/icons';
import { Badge } from '../../../design-system/primitives';

/** The project phase of a record, on its row. A long name is cut with an ellipsis instead of pushing the row wide. */
export function PhaseBadge({ name }: { name: string | undefined }) {
  if (!name) return null;
  return (
    <Badge className="max-w-full" title={`المرحلة: ${name}`}>
      <Timeline aria-hidden sx={{ fontSize: 14 }} className="flex-none" />
      <span className="truncate">{name}</span>
    </Badge>
  );
}
