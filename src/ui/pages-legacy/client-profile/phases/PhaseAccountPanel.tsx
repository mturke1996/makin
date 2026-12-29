import type { ReactNode } from 'react';
import { Amount, ProgressBar } from '../../../../design-system/primitives';
import { cn } from '../../../../design-system/primitives/cn';
import { NEAR_BUDGET_RATIO } from '../../../../core/finance/budgetStatus';
import type { PhaseAccount } from '../../../../core/finance/projectPhases';
import { countPhrase } from '../moduleCopy';

function Line({ sign, label, hint, children }: { sign?: string; label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 gap-y-0.5 px-4 py-2.5">
      <dt className="flex min-w-0 items-center gap-3">
        <span aria-hidden className="w-4 flex-none text-center text-md font-semibold text-fg-muted">
          {sign}
        </span>
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-fg">{label}</span>
          {hint && <span className="block text-xs text-fg-muted">{hint}</span>}
        </span>
      </dt>
      <dd className="ms-auto flex-none text-md font-bold tabular-nums">{children}</dd>
    </div>
  );
}

/**
 * The account of one phase as arithmetic: what came in, minus what was spent, what it still owes and the agreed
 * percentage, equals its
 * balance; then the budget. Someone who does not see every record gets only the figures that are whole for them.
 */
export function PhaseAccountPanel({
  account: a,
  spentKnown,
  collectedKnown,
  full,
}: {
  account: PhaseAccount;
  spentKnown: boolean;
  collectedKnown: boolean;
  /** Everything is known, so the balance is a real figure. */
  full: boolean;
}) {
  const balance = a.account.remaining;
  const over = a.budget > 0 && a.spent > a.budget;
  const used = a.budgetUsedPct ?? 0;
  return (
    <section aria-label="حساب المرحلة" className="overflow-hidden rounded-lg border border-border bg-surface-panel">
      {(collectedKnown || spentKnown) && (
        <dl className="divide-y divide-border">
          {collectedKnown && (
            <Line sign={full ? '+' : undefined} label="المحصّل" hint={countPhrase('payments', a.collectedCount)}>
              <Amount amount={a.collected} tone="success" />
            </Line>
          )}
          {spentKnown && (
            <Line sign={full ? '−' : undefined} label="المصروف" hint={countPhrase('expenses', a.spentCount)}>
              <Amount amount={a.spent} tone="danger" />
            </Line>
          )}
          {full && a.debtsCount > 0 && (
            <Line sign="−" label="الديون المتبقية" hint={countPhrase('debts', a.debtsCount)}>
              <Amount amount={a.debts} tone="danger" />
            </Line>
          )}
          {full && a.account.profit > 0 && (
            <Line
              sign="−"
              label="النسبة المتفق عليها"
              hint={
                <>
                  <bdi dir="ltr">{a.account.profitPercentage}%</bdi> {a.account.profitBase === 'payments' ? 'من المدفوعات' : 'من المصروفات'}
                </>
              }
            >
              <Amount amount={a.account.profit} />
            </Line>
          )}
          {full && (
            <div
              className={cn(
                'flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-3.5',
                balance < 0 ? 'bg-danger-soft' : 'bg-success-soft',
              )}
            >
              <dt className="min-w-0">
                <span className={cn('block text-sm font-semibold', balance < 0 ? 'text-danger-ink' : 'text-success-ink')}>رصيد المرحلة</span>
                <span className="block text-xs text-fg-subtle">
                  {balance < 0 ? 'عجز: المحصّل لا يغطي المرحلة' : balance > 0 ? 'فائض: المحصّل أكبر من تكلفة المرحلة' : 'المحصّل يساوي تكلفة المرحلة'}
                </span>
              </dt>
              <dd className="ms-auto flex-none text-xl font-bold">
                <Amount amount={balance} tone={balance < 0 ? 'danger' : 'success'} />
              </dd>
            </div>
          )}
        </dl>
      )}
      <div className={cn('space-y-2 px-4 py-3.5', (collectedKnown || spentKnown) && 'border-t border-border')}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm">
          <span className="font-semibold text-fg">الميزانية</span>
          {a.budget > 0 ? <Amount amount={a.budget} className="font-bold" /> : <span className="text-fg-muted">لم تُحدَّد</span>}
        </div>
        {a.budget > 0 && spentKnown && (
          <>
            <ProgressBar
              value={used}
              tone={over ? 'danger' : used >= NEAR_BUDGET_RATIO * 100 ? 'warning' : 'brand'}
              label="استهلاك ميزانية المرحلة"
            />
            <p className="flex flex-wrap justify-between gap-x-3 text-xs text-fg-muted">
              <span>
                صُرف <bdi dir="ltr">{Math.round(used)}%</bdi>
              </span>
              <span className={over ? 'font-semibold text-danger-ink' : undefined}>
                {over ? 'تجاوز الميزانية ' : 'المتبقي منها '}
                <Amount amount={Math.abs(a.budgetLeft)} />
              </span>
            </p>
          </>
        )}
      </div>
    </section>
  );
}
