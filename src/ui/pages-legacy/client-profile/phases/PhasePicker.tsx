import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, LockOutlined, Timeline, WarningAmber } from '../../../../design-system/icons';
import { Amount, Badge, Button, ListGroup, Select } from '../../../../design-system/primitives';
import { cn } from '../../../../design-system/primitives/cn';
import {
  NO_PHASE_KEY,
  NO_PHASE_LABEL,
  PHASE_STATUS_LABELS,
  accountRecordCount,
  isPhaseClosed,
  isPhaseOpen,
  type PhaseAccount,
  type PhaseAccounts,
} from '../../../../core/finance/projectPhases';
import { PHASE_STATUS_TONE, phaseDates, recordsPhrase } from './phaseText';

/** More phases than this start folded, the open ones first, so the page under them is never far down. */
const FOLDED = 5;

interface PhasePickerProps {
  accounts: PhaseAccounts;
  /** '' shows the whole project, a phase id narrows the page to it, `none` to what has no phase. */
  value: string;
  onChange: (key: string) => void;
  /** Which figures are whole for this person. */
  spentKnown: boolean;
  collectedKnown: boolean;
  full: boolean;
  /** Opens the phase's own screen: its budget, editing, closing. Omitted for whoever has no project section. */
  onManage?: () => void;
  /** Files the records without a phase. Omitted for whoever may not move them. */
  onAssign?: () => void;
}

const rank = (a: PhaseAccount) => (isPhaseOpen(a.phase) ? 0 : isPhaseClosed(a.phase) ? 2 : 1);

/**
 * What the client page shows: the whole project, or one phase alone. On entering a client the phases stand as a list
 * with what each collected and spent; choosing one narrows every section of the page to it, and the list folds into a
 * bar that says which phase this is and switches to another.
 */
export function PhasePicker(props: PhasePickerProps) {
  const box = useRef<HTMLDivElement>(null);
  const before = useRef(props.value);
  // The list and the bar replace each other, which would drop the focus and leave the page scrolled past the new one.
  useLayoutEffect(() => {
    if (before.current === props.value) return;
    before.current = props.value;
    if (document.activeElement && document.activeElement !== document.body) return;
    box.current?.focus({ preventScroll: true });
    box.current?.scrollIntoView?.({ block: 'nearest' });
  }, [props.value]);
  if (props.accounts.rows.length === 0) return null;
  return (
    <div ref={box} tabIndex={-1} className="scroll-mt-20 focus:outline-none">
      {props.value ? <ScopeBar {...props} /> : <PhaseList {...props} />}
    </div>
  );
}

function PhaseList({ accounts, onChange, spentKnown, collectedKnown, full }: PhasePickerProps) {
  const [unfolded, setUnfolded] = useState(false);
  const ordered = useMemo(() => accounts.rows.map((a, i) => ({ a, i })).sort((x, y) => rank(x.a) - rank(y.a) || x.i - y.i).map(({ a }) => a), [accounts.rows]);
  const loose = accountRecordCount(accounts.unassigned);
  const shown = unfolded || ordered.length <= FOLDED + 1 ? ordered : ordered.slice(0, FOLDED);
  const figures = { spentKnown, collectedKnown, full };
  return (
    <section aria-labelledby="phase-picker-title" className="mb-4">
      <h2 id="phase-picker-title" className="text-base font-semibold text-fg">
        اختر المرحلة
      </h2>
      <p className="mb-3 mt-0.5 text-xs leading-relaxed text-fg-muted">
        لكل مرحلة مصروفاتها ومدفوعاتها وديونها وكشوفاتها وحدها. ما تحت القائمة الآن للمشروع كله.
      </p>
      <ListGroup>
        {shown.map((a) => (
          <PhaseRow key={a.id} account={a} {...figures} onClick={() => onChange(a.id)} />
        ))}
        {ordered.length > shown.length && (
          <button
            type="button"
            className="flex min-h-12 w-full items-center justify-center px-4 text-sm font-semibold text-accent-ink transition-colors hover:bg-surface-hover focus:outline-none focus-visible:shadow-[inset_var(--brand-focus-ring)]"
            onClick={() => setUnfolded(true)}
          >
            عرض كل المراحل ({ordered.length})
          </button>
        )}
        {loose > 0 && <PhaseRow account={accounts.unassigned} {...figures} onClick={() => onChange(NO_PHASE_KEY)} />}
      </ListGroup>
    </section>
  );
}

function PhaseRow({
  account: a,
  spentKnown,
  collectedKnown,
  full,
  onClick,
}: {
  account: PhaseAccount;
  spentKnown: boolean;
  collectedKnown: boolean;
  full: boolean;
  onClick: () => void;
}) {
  const closed = isPhaseClosed(a.phase);
  const balance = a.account.remaining;
  const Icon = !a.phase ? WarningAmber : closed ? LockOutlined : Timeline;
  const parts = [
    // A phase always says what it collected and spent; the leftovers only what they hold.
    collectedKnown && (a.phase || a.collected > 0) && { label: 'محصّل', amount: a.collected },
    spentKnown && (a.phase || a.spent > 0) && { label: 'مصروف', amount: a.spent },
    full && a.debts > 0 && { label: 'ديون', amount: a.debts },
  ].filter((p): p is { label: string; amount: number } => !!p);
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`عرض ${a.phase ? `«${a.name}»` : 'السجلات بدون مرحلة'} وحدها`}
      className="flex min-h-[4.5rem] w-full min-w-0 items-center gap-3 px-4 py-3 text-start transition-colors duration-fast ease-out hover:bg-surface-hover focus:outline-none focus-visible:shadow-[inset_var(--brand-focus-ring)]"
    >
      <span
        className={cn(
          'grid size-10 flex-none place-items-center rounded-lg',
          !a.phase ? 'bg-warning-soft text-warning-ink' : closed ? 'bg-surface-sunken text-fg-muted' : 'bg-accent-soft text-accent-ink',
        )}
      >
        <Icon aria-hidden sx={{ fontSize: 22 }} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="break-words text-base font-semibold leading-snug text-fg">{a.name}</span>
          {a.phase && (
            <Badge tone={PHASE_STATUS_TONE[a.phase.status]} dot>
              {PHASE_STATUS_LABELS[a.phase.status]}
            </Badge>
          )}
        </span>
        <span className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-fg-muted">
          {parts.length > 0
            ? parts.map((p) => (
                <span key={p.label} className="whitespace-nowrap">
                  {p.label} <Amount amount={p.amount} className="font-semibold text-fg-subtle" />
                </span>
              ))
            : recordsPhrase(accountRecordCount(a))}
        </span>
      </span>
      {full && a.phase && (
        <span className="flex-none text-end">
          <span className="block text-2xs text-fg-muted">الرصيد</span>
          <Amount amount={balance} tone={balance < 0 ? 'danger' : 'success'} className="text-sm font-bold" />
        </span>
      )}
      <ChevronLeft aria-hidden sx={{ fontSize: 18 }} className="flex-none text-fg-muted ltr:rotate-180" />
    </button>
  );
}

function ScopeBar({ accounts, value, onChange, onManage, onAssign }: PhasePickerProps) {
  const loose = accountRecordCount(accounts.unassigned);
  const phase = accounts.rows.find((a) => a.id === value)?.phase ?? null;
  const groups = [
    { label: 'المفتوحة', rows: accounts.rows.filter((a) => rank(a) === 0) },
    { label: 'لم تبدأ أو متوقفة', rows: accounts.rows.filter((a) => rank(a) === 1) },
    { label: 'المغلقة', rows: accounts.rows.filter((a) => rank(a) === 2) },
  ].filter((g) => g.rows.length > 0);
  return (
    <section aria-label="المرحلة المعروضة" className="mb-4 rounded-lg border border-border bg-surface-panel p-4">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <Select label="المرحلة المعروضة" value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">المشروع كله</option>
          {groups.map((g) => (
            <optgroup key={g.label} label={g.label}>
              {g.rows.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </optgroup>
          ))}
          {loose > 0 && <option value={NO_PHASE_KEY}>{NO_PHASE_LABEL}</option>}
        </Select>
        <div className={cn('grid gap-2 sm:flex', (phase ? onManage : onAssign) ? 'grid-cols-2' : 'grid-cols-1')}>
          {phase
            ? onManage && (
                <Button variant="outline" onClick={onManage}>
                  {isPhaseClosed(phase) ? 'تفاصيل المرحلة' : 'إدارة المرحلة'}
                </Button>
              )
            : onAssign && <Button onClick={onAssign}>توزيع على المراحل</Button>}
          <Button variant="outline" onClick={() => onChange('')}>
            المشروع كله
          </Button>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs leading-relaxed text-fg-muted">
        {phase && (
          <Badge tone={PHASE_STATUS_TONE[phase.status]} dot>
            {PHASE_STATUS_LABELS[phase.status]}
          </Badge>
        )}
        {phase && phaseDates(phase) && <span>{phaseDates(phase)}</span>}
        <span className="basis-full">
          {!phase
            ? 'هذه السجلات لا تدخل في حساب أي مرحلة حتى تختار مرحلتها.'
            : isPhaseClosed(phase)
              ? 'المرحلة مغلقة: سجلاتها ثابتة ولا يُضاف إليها. أعد فتحها من «تفاصيل المرحلة» إن لزم.'
              : 'كل ما في الصفحة يخص هذه المرحلة وحدها، وما تضيفه من هنا يُسجَّل عليها.'}
        </span>
      </div>
    </section>
  );
}
