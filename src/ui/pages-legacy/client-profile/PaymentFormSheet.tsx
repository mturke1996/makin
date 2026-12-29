import { useMemo, useState, type ReactNode } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { LockOutlined } from '../../../design-system/icons';
import { phaseChoice, phaseChoiceError, resolvePhaseId } from '../../../core/finance/projectPhases';
import type { Payment, ProjectPhase } from '../../../types';
import { PhaseField } from '../money/PhaseField';
import { newOperation, type RecordOperation } from '../money/recordOperation';
import {
  FormDateInput,
  FormField,
  FormSection,
  FormSheetShell,
  FormTextArea,
  MoneyField,
  PaymentMethodPicker,
} from './FormSheetKit';
import { isoDay } from './ledgerUtils';
import { ProfileCallout } from './profileUi';
import { paymentSchema, type PaymentFormValues } from './schemas';

interface PaymentFormSheetProps {
  edit?: Payment | null;
  clientId: string;
  /** Every phase of the client this person may read. */
  phases: ProjectPhase[];
  /** The phase a new payment starts in, when it is added from that phase. */
  defaultPhaseId?: string;
  /** Set when the payment may be read but not changed (its phase is closed). */
  readOnlyNotice?: string | null;
  onClose: () => void;
  /** The operation keeps one id for as long as the form is open: saving again after a slow answer never records twice. */
  onSubmit: (data: PaymentFormValues, operation: RecordOperation) => Promise<unknown>;
  onDelete?: () => void;
  /** The receipt of the payment being edited (a saved payment only). */
  receiptPanel?: ReactNode;
}

export function PaymentFormSheet({ edit, clientId, phases, defaultPhaseId, readOnlyNotice, onClose, onSubmit, onDelete, receiptPanel }: PaymentFormSheetProps) {
  const [operation] = useState(newOperation);
  const choice = useMemo(() => phaseChoice(phases, clientId, edit), [phases, clientId, edit]);
  const { control, handleSubmit, setError } = useForm<PaymentFormValues>({
    resolver: zodResolver(paymentSchema),
    defaultValues: {
      amount: edit ? String(edit.amount) : '',
      paymentMethod: edit?.paymentMethod ?? 'cash',
      paymentDate: edit?.paymentDate ? isoDay(edit.paymentDate) : isoDay(),
      notes: edit?.notes ?? '',
      phaseId: (!edit && defaultPhaseId) || null,
    },
  });
  const amount = useWatch({ control, name: 'amount' });

  // The phase rule needs the project's open phases, which the schema does not know.
  const submit = (values: PaymentFormValues) => {
    const problem = phaseChoiceError(choice, values.phaseId);
    if (problem) {
      setError('phaseId', { message: problem }, { shouldFocus: true });
      return undefined;
    }
    return onSubmit({ ...values, phaseId: resolvePhaseId(choice, values.phaseId) }, operation);
  };

  return (
    <FormSheetShell
      tone="success"
      title={readOnlyNotice ? 'تفاصيل الدفعة' : edit ? 'تعديل دفعة' : 'إضافة دفعة'}
      subtitle="تسجيل دفعة مالية من العميل"
      amount={amount}
      amountLabel="مبلغ الدفعة"
      onClose={onClose}
      onSubmit={handleSubmit(submit)}
      submitLabel={edit ? 'حفظ التعديلات' : 'تسجيل الدفعة'}
      onDelete={edit && !readOnlyNotice ? onDelete : undefined}
      deleteLabel="حذف الدفعة"
      readOnly={!!readOnlyNotice}
      notice={
        <>
          {edit && receiptPanel}
          {readOnlyNotice && (
            <ProfileCallout tone="info" icon={<LockOutlined sx={{ fontSize: 22 }} />} title="للاطلاع فقط">
              {readOnlyNotice}
            </ProfileCallout>
          )}
        </>
      }
    >
      <FormSection title="المبلغ" description="قيمة الدفعة بالدينار">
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
              readOnly={!!readOnlyNotice}
              error={fieldState.error?.message}
            />
          )}
        />
      </FormSection>
      <FormSection title="تفاصيل الدفعة">
        <Controller
          name="paymentMethod"
          control={control}
          render={({ field }) => (
            <FormField label="طريقة الدفع">
              <PaymentMethodPicker value={field.value} onChange={field.onChange} />
            </FormField>
          )}
        />
        <Controller
          name="phaseId"
          control={control}
          render={({ field, fieldState }) => (
            <PhaseField choice={choice} value={field.value} onChange={field.onChange} error={fieldState.error?.message} disabled={!!readOnlyNotice} />
          )}
        />
        <Controller
          name="paymentDate"
          control={control}
          render={({ field, fieldState }) => (
            <FormField label="تاريخ الدفعة" error={fieldState.error?.message}>
              <FormDateInput {...field} />
            </FormField>
          )}
        />
        <Controller
          name="notes"
          control={control}
          render={({ field }) => (
            <FormField label="ملاحظات (اختياري)">
              <FormTextArea {...field} rows={2} placeholder="رقم الشيك أو أي تفاصيل أخرى" />
            </FormField>
          )}
        />
      </FormSection>
    </FormSheetShell>
  );
}
