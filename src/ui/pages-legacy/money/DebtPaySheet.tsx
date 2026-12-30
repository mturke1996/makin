import { useEffect, useMemo, useRef, useState } from 'react';
import { Amount, Button, Input, ProgressBar, Select, Sheet } from '../../../design-system/primitives';
import { useAccess } from '../../../core/access/useAccess';
import { DEBT_EXPENSE_NOT_ALLOWED, debtExpenseClientId, debtPaymentRoute } from '../../../core/finance/debtPayment';
import { resolveProfitBase } from '../../../core/finance/clientProfitTotals';
import { isPhaseClosed, phaseChoice, phaseChoiceError, phaseOf, resolvePhaseId } from '../../../core/finance/projectPhases';
import { useMyFundStats } from '../../../core/hooks/useMyFundStats';
import { formatCurrencyDisplay, formatDecimalNumber, isPartialDecimalInput, parseDecimalInput } from '../../../core/utils-formatters';
import { useDataSlice, type DebtPayOptions } from '../../../stores/useDataStore';
import type { StandaloneDebt } from '../../../types';
import { CustodyOverdraftNotice } from '../client-profile/profileBanners';
import { PhaseField } from './PhaseField';
import { FormBody, FormFooter, FormSection } from './moneyUi';
import { fromMilli, isoDay, toMilli } from './moneyUtils';
import type { DebtState } from './debtState';

interface Props {
  open: boolean;
  debt: StandaloneDebt | null;
  state: DebtState | null;
  onClose: () => void;
  onPay: (debt: StandaloneDebt, amount: number, options: DebtPayOptions) => Promise<void>;
}

/** The answer «this debt was for no project», which is a choice and not a field left empty. */
const NO_PROJECT = 'none';

/** Record a (partial) payment against a standalone debt, with a live preview of the debt and of the expense it becomes. */
export function DebtPaySheet({ open, debt, state, onClose, onPay }: Props) {
  const access = useAccess();
  const { clients, projectPhases, expenses } = useDataSlice('clients', 'projectPhases', 'expenses');
  const custody = useMyFundStats();
  const [value, setValue] = useState('');
  const [date, setDate] = useState(isoDay());
  /** Only for an outside debt that names no project: '' until answered. */
  const [project, setProject] = useState('');
  const [phaseId, setPhaseId] = useState<string | null>(null);
  const [attempted, setAttempted] = useState(false);
  const [saving, setSaving] = useState(false);
  const projectBox = useRef<HTMLDivElement>(null);
  const [operation, setOperation] = useState({ operationId: '', createdAt: '' });

  const remainingNow = state?.remaining;
  const debtId = debt?.id;
  // A debt with no project that was partly paid before: the rest most likely goes where the first payment went.
  const lastProject = useMemo(() => (debtId && expenses.find((e) => e.debtId === debtId)?.clientId) || '', [expenses, debtId]);
  useEffect(() => {
    if (!open) return;
    setDate(isoDay());
    setPhaseId(null);
    setProject(lastProject);
    // Set once per opening: a payment that arrives meanwhile must not change what the person picked.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, debtId]);
  useEffect(() => {
    if (!open || remainingNow === undefined) return;
    setValue(String(remainingNow));
    setAttempted(false);
    setSaving(false);
    // One operation until the debt itself changes: a repeat after a lost answer is the same payment, not a second one.
    setOperation({ operationId: crypto.randomUUID(), createdAt: new Date().toISOString() });
  }, [open, debtId, remainingNow]);

  if (!debt || !state) return <Sheet open={false} onClose={onClose}>{null}</Sheet>;

  // Everything is judged in whole thousandths, the precision the app keeps: 0.0004 is not a payment.
  const payTyped = toMilli(parseDecimalInput(value) ?? 0);
  const remainingMilli = toMilli(state.remaining);
  const payM = Math.min(payTyped, remainingMilli);
  const remainingAfter = fromMilli(remainingMilli - payM);
  const paidAfterPct = debt.amount > 0 ? ((toMilli(state.paid) + payM) / toMilli(debt.amount)) * 100 : 0;
  const over = payTyped > remainingMilli;
  const error = attempted && payTyped <= 0 ? 'أدخل مبلغاً أكبر من صفر' : undefined;

  // Where the payment is recorded (see core/finance/debtPayment).
  const route = debtPaymentRoute(debt);
  const canRecord = access.can('expenses.create');
  const clientId = debtExpenseClientId(debt, project === NO_PROJECT ? '' : project);
  const blocked = route === 'project' && !canRecord;
  const becomesExpense = !!clientId && canRecord;
  const ownPhase = phaseOf(debt, projectPhases);
  const phaseClosed = !!ownPhase && isPhaseClosed(ownPhase);
  // The phase of the debt answers for its payment; a debt without one asks, exactly as any other expense does.
  const choice = phaseChoice(projectPhases, becomesExpense && !ownPhase ? clientId : undefined);
  const phaseError = attempted ? phaseChoiceError(choice, phaseId) : undefined;
  const needsProject = route === 'choose' && canRecord && !project;
  const projectClient = clients.find((c) => c.id === clientId);
  // A percentage agreed on the expenses counts this one too, now that the money is spent.
  const share = projectClient && resolveProfitBase(projectClient) === 'expenses' ? projectClient.profitPercentage || 0 : 0;

  const submit = async () => {
    setAttempted(true);
    // The sheet may be scrolled past this question on a phone: bring the reader to what stopped the payment.
    if (payTyped > 0 && needsProject) projectBox.current?.querySelector('select')?.focus();
    if (payTyped <= 0 || blocked || needsProject || phaseChoiceError(choice, phaseId)) return;
    setSaving(true);
    try {
      // Never more than what is left, so the record shows exactly what was paid.
      await onPay(debt, fromMilli(payM), {
        ...operation,
        date: date || isoDay(),
        clientId: becomesExpense ? clientId : undefined,
        phaseId: resolvePhaseId(choice, phaseId) || undefined,
      });
      onClose();
    } catch {
      /* toasted by the store */
    } finally {
      setSaving(false);
    }
  };

  const rows: [string, number, string?][] = [
    ['قيمة الدين', debt.amount],
    ['المسدد سابقاً', state.paid, 'text-success-ink'],
    ['المتبقي', state.remaining, 'text-danger-ink'],
  ];

  return (
    <Sheet
      open={open}
      onClose={onClose}
      mobile="bottom"
      maxWidth="sm"
      title="تسديد دين"
      subtitle={debt.partyName}
      footer={<FormFooter saveLabel="تأكيد التسديد" saving={saving} onSave={submit} />}
    >
      <FormBody>
        <dl className="divide-y divide-border rounded-md border border-border">
          {rows.map(([label, amount, tone]) => (
            <div key={label} className="flex min-h-12 items-center justify-between gap-3 px-3.5 py-2">
              <dt className="text-sm text-fg-subtle">{label}</dt>
              <dd className="text-md font-semibold">
                <Amount amount={amount} className={tone} />
              </dd>
            </div>
          ))}
        </dl>

        <FormSection title="مبلغ التسديد">
          <Input
            label="المبلغ"
            placeholder="0"
            value={value}
            onChange={(e) => isPartialDecimalInput(e.target.value) && setValue(e.target.value)}
            error={error}
            fieldSize="lg"
            inputMode="decimal"
            autoComplete="off"
            className="text-xl font-bold"
            rightIcon={<span className="text-sm font-semibold">د.ل</span>}
            calculator="حاسبة السداد"
            calculatorUnit="د.ل"
          />
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => setValue(String(state.remaining))}>
              المبلغ كاملاً
            </Button>
            <Button variant="outline" size="sm" onClick={() => setValue(String(fromMilli(Math.round(toMilli(state.remaining) / 2))))}>
              النصف
            </Button>
          </div>
          {over && (
            <p role="status" className="rounded-md bg-warning-soft px-3.5 py-2.5 text-sm text-warning-ink">
              المبلغ أكبر من المتبقي. سيُسجَّل التسديد حتى {formatCurrencyDisplay(state.remaining)} فقط.
            </p>
          )}
        </FormSection>

        <FormSection title="في المصروفات">
          {route === 'choose' && canRecord && (
            <div ref={projectBox}>
              <Select
                label="المشروع"
                required
                value={project}
                onChange={(e) => {
                  setProject(e.target.value);
                  setPhaseId(null);
                }}
                error={attempted && needsProject ? 'اختر المشروع الذي يخصه هذا التسديد' : undefined}
                hint="هذا الدين غير مرتبط بمشروع، فاختر أين يُسجَّل مصروفه."
              >
                <option value="" disabled={!!project}>
                  اختر المشروع
                </option>
                <option value={NO_PROJECT}>لا يخص أي مشروع</option>
                <optgroup label="المشاريع">
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </optgroup>
              </Select>
            </div>
          )}
          <PhaseField choice={choice} value={phaseId} onChange={setPhaseId} error={phaseError} />
          {(!!clientId || route === 'income' || project === NO_PROJECT || !canRecord) && (
            <p
              role="status"
              className={`rounded-md px-3.5 py-2.5 text-sm ${blocked ? 'bg-danger-soft text-danger-ink' : 'bg-surface-sunken text-fg-subtle'}`}
            >
              {blocked ? (
                DEBT_EXPENSE_NOT_ALLOWED
              ) : becomesExpense ? (
                <>
                  يُسجَّل المبلغ مصروفاً على {projectClient ? `«${projectClient.name}»` : 'المشروع'}
                  {ownPhase && (!phaseClosed || access.can('expenses.edit.all')) && `، مرحلة «${ownPhase.name}»`}.
                  {phaseClosed && !access.can('expenses.edit.all') && ` مرحلة «${ownPhase?.name}» مغلقة، فيُسجَّل بدون مرحلة.`}
                  {share > 0 && ` وتُحسب عليه النسبة المتفق عليها (${formatDecimalNumber(share)}%).`}
                  {custody && ' ويُخصم من عهدتك.'}
                  {!access.can('expenses.edit.all') && ' وينتظر الاعتماد كأي مصروف تسجّله.'}
                </>
              ) : route === 'income' ? (
                'هذا دين على العميل لصالحك، فتسديده مال يدخل إليك ولا يُسجَّل في المصروفات.'
              ) : canRecord ? (
                'لا يُسجَّل هذا التسديد في المصروفات، لأن كل مصروف يتبع مشروعاً.'
              ) : (
                'لا يُسجَّل هذا التسديد في المصروفات، لأنك لا تملك صلاحية تسجيلها.'
              )}
            </p>
          )}
          {becomesExpense && (
            <>
              <Input label="تاريخ التسديد" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              <CustodyOverdraftNotice stats={custody} amount={fromMilli(payM)} />
            </>
          )}
        </FormSection>

        <section aria-live="polite" className="space-y-2.5">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-sm font-medium text-fg-subtle">المتبقي بعد التسديد</span>
            <Amount
              amount={remainingAfter}
              tone={remainingAfter > 0 ? 'danger' : 'success'}
              className="text-xl font-bold"
            />
          </div>
          <ProgressBar value={paidAfterPct} tone={remainingAfter > 0 ? 'brand' : 'success'} size="md" label="نسبة المسدد بعد التسديد" />
          <p className="text-xs text-fg-muted">
            {remainingAfter > 0 ? 'يبقى الدين مفتوحاً حتى يُسدَّد المتبقي.' : 'سيُغلق الدين بعد هذا التسديد.'}
          </p>
        </section>
      </FormBody>
    </Sheet>
  );
}
