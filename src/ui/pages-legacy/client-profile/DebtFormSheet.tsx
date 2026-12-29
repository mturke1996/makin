import { useMemo } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { LockOutlined, Person } from '../../../design-system/icons';
import { Input } from '../../../design-system/primitives';
import { formatCurrencyDisplay, parseDecimalInput } from '../../../core/utils-formatters';
import { toMilli } from '../../../core/finance/money';
import { phaseChoice, phaseChoiceError, resolvePhaseId } from '../../../core/finance/projectPhases';
import type { ProjectPhase, StandaloneDebt } from '../../../types';
import { PhaseField } from '../money/PhaseField';
import { FormDateInput, FormField, FormSection, FormSheetShell, FormTextArea, MoneyField } from './FormSheetKit';
import { isoDay } from './ledgerUtils';
import { ProfileCallout } from './profileUi';
import { debtSchema, type DebtFormValues } from './schemas';

interface DebtFormSheetProps {
  edit?: StandaloneDebt | null;
  clientId: string;
  /** Every phase of the client this person may read. */
  phases: ProjectPhase[];
  /** The phase a new debt starts in, when it is added from that phase. */
  defaultPhaseId?: string;
  /** Set when the debt may be read but not changed (its phase is closed). It can still be paid off. */
  readOnlyNotice?: string | null;
  onClose: () => void;
  onSubmit: (data: DebtFormValues) => Promise<unknown>;
  onDelete?: () => void;
}

export function DebtFormSheet({ edit, clientId, phases, defaultPhaseId, readOnlyNotice, onClose, onSubmit, onDelete }: DebtFormSheetProps) {
  const choice = useMemo(() => phaseChoice(phases, clientId, edit), [phases, clientId, edit]);
  const { control, handleSubmit, setError } = useForm<DebtFormValues>({
    resolver: zodResolver(debtSchema),
    defaultValues: {
      partyName: edit?.partyName ?? '',
      description: edit?.description ?? '',
      amount: edit ? String(edit.amount) : '',
      date: edit?.date ? isoDay(edit.date) : isoDay(),
      dueDate: edit?.dueDate ? isoDay(edit.dueDate) : '',
      notes: edit?.notes ?? '',
      phaseId: (!edit && defaultPhaseId) || null,
    },
  });
  const amount = useWatch({ control, name: 'amount' });
  const paid = edit?.paidAmount || 0;
  const typed = parseDecimalInput(amount) ?? 0;
  // Lowering the debt under what is already paid cannot leave more paid than owed: the paid part follows it down.
  const amountHint =
    edit && paid > 0
      ? toMilli(typed) < toMilli(paid)
        ? `المسدد حتى الآن ${formatCurrencyDisplay(paid)}. سيُخفَّض المسدد إلى قيمة الدين الجديدة.`
        : `المسدد حتى الآن ${formatCurrencyDisplay(paid)}`
      : undefined;

  // The phase rule needs the project's open phases, which the schema does not know.
  const submit = (values: DebtFormValues) => {
    const problem = phaseChoiceError(choice, values.phaseId);
    if (problem) {
      setError('phaseId', { message: problem }, { shouldFocus: true });
      return undefined;
    }
    return onSubmit({ ...values, phaseId: resolvePhaseId(choice, values.phaseId) });
  };

  return (
    <FormSheetShell
      tone="warning"
      title={readOnlyNotice ? 'تفاصيل الدين' : edit ? 'تعديل دين' : 'إضافة دين'}
      subtitle="دين أو التزام مالي على المشروع"
      amount={amount}
      amountLabel="قيمة الدين"
      onClose={onClose}
      onSubmit={handleSubmit(submit)}
      submitLabel={edit ? 'حفظ التعديلات' : 'تسجيل الدين'}
      onDelete={edit && !readOnlyNotice ? onDelete : undefined}
      deleteLabel="حذف الدين"
      readOnly={!!readOnlyNotice}
      notice={
        readOnlyNotice && (
          <ProfileCallout tone="info" icon={<LockOutlined sx={{ fontSize: 22 }} />} title="للاطلاع فقط">
            {readOnlyNotice} تسديد الدين متاح من قائمة الديون.
          </ProfileCallout>
        )
      }
    >
      <FormSection title="الطرف والوصف">
        <Controller
          name="partyName"
          control={control}
          render={({ field, fieldState }) => (
            <Input
              {...field}
              label="اسم الطرف"
              placeholder="الشخص أو الجهة"
              autoComplete="off"
              leftIcon={<Person sx={{ fontSize: 20 }} aria-hidden />}
              error={fieldState.error?.message}
            />
          )}
        />
        <Controller
          name="description"
          control={control}
          render={({ field }) => (
            <Input {...field} label="وصف الدين (اختياري)" placeholder="سبب الدين أو تفاصيله" autoComplete="off" />
          )}
        />
        <Controller
          name="phaseId"
          control={control}
          render={({ field, fieldState }) => (
            <PhaseField choice={choice} value={field.value} onChange={field.onChange} error={fieldState.error?.message} disabled={!!readOnlyNotice} />
          )}
        />
      </FormSection>
      <FormSection title="المبلغ والتاريخ">
        <Controller
          name="amount"
          control={control}
          render={({ field, fieldState }) => (
            <MoneyField
              label="المبلغ"
              value={field.value}
              onChange={field.onChange}
              onBlur={field.onBlur}
              name={field.name}
              hint={amountHint}
              readOnly={!!readOnlyNotice}
              error={fieldState.error?.message}
            />
          )}
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Controller
            name="date"
            control={control}
            render={({ field, fieldState }) => (
              <FormField label="تاريخ الدين" error={fieldState.error?.message}>
                <FormDateInput {...field} />
              </FormField>
            )}
          />
          <Controller
            name="dueDate"
            control={control}
            render={({ field, fieldState }) => (
              <FormField label="تاريخ الاستحقاق (اختياري)" error={fieldState.error?.message}>
                <FormDateInput {...field} />
              </FormField>
            )}
          />
        </div>
        <Controller
          name="notes"
          control={control}
          render={({ field }) => (
            <FormField label="ملاحظات (اختياري)">
              <FormTextArea {...field} rows={2} />
            </FormField>
          )}
        />
      </FormSection>
    </FormSheetShell>
  );
}
