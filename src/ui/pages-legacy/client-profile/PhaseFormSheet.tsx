import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Input } from '../../../design-system/primitives';
import { LockOutlined } from '../../../design-system/icons';
import { PHASE_STATUS_LABELS, isPhaseClosed } from '../../../core/finance/projectPhases';
import type { ProjectPhase } from '../../../types';
import {
  FormSheetShell,
  FormSection,
  FormField,
  FormSelect,
  FormTextArea,
  FormDateInput,
  MoneyField,
} from './FormSheetKit';
import { isoDay } from './ledgerUtils';
import { ProfileCallout } from './profileUi';
import { phaseSchema, type PhaseFormValues } from './schemas';

/** Closing is not here: it has its own step, with the phase account, a date and a note. */
const FORM_STATUSES = ['in_progress', 'planned', 'on_hold'] as const;

const STATUS_HINT: Record<(typeof FORM_STATUSES)[number], string> = {
  in_progress: 'تظهر في نماذج المصروفات والدفعات. يمكن فتح أكثر من مرحلة معاً.',
  planned: 'لم تبدأ بعد. لا يُطلب اختيارها عند التسجيل.',
  on_hold: 'توقف العمل فيها مؤقتاً، وتبقى سجلاتها كما هي.',
};

interface PhaseFormSheetProps {
  edit?: ProjectPhase | null;
  nextOrder: number;
  onClose: () => void;
  onSubmit: (data: PhaseFormValues) => Promise<unknown>;
}

export function PhaseFormSheet({ edit, nextOrder, onClose, onSubmit }: PhaseFormSheetProps) {
  const closed = isPhaseClosed(edit);
  const { control, handleSubmit } = useForm<PhaseFormValues>({
    resolver: zodResolver(phaseSchema),
    defaultValues: {
      name: edit?.name ?? '',
      order: edit?.order ?? nextOrder,
      // A phase added by hand is one the work has reached; the ready-made templates add theirs as planned.
      status: edit?.status ?? 'in_progress',
      budgetAmount: edit?.budgetAmount ? String(edit.budgetAmount) : '',
      startDate: edit?.startDate ? isoDay(edit.startDate) : '',
      endDate: edit?.endDate ? isoDay(edit.endDate) : '',
      notes: edit?.notes ?? '',
    },
  });
  const budgetAmount = useWatch({ control, name: 'budgetAmount' });
  const status = useWatch({ control, name: 'status' });

  return (
    <FormSheetShell
      tone="brand"
      title={edit ? 'تعديل المرحلة' : 'إضافة مرحلة'}
      subtitle="مرحلة من مراحل المشروع والميزانية المخصصة"
      amount={budgetAmount}
      amountLabel="الميزانية"
      onClose={onClose}
      onSubmit={handleSubmit(onSubmit)}
      submitLabel={edit ? 'حفظ التعديلات' : 'إضافة المرحلة'}
    >
      {closed && (
        <ProfileCallout tone="info" icon={<LockOutlined sx={{ fontSize: 22 }} />} title="المرحلة مغلقة">
          يمكنك تصحيح اسمها وميزانيتها وتواريخها. لتغيير سجلاتها أعد فتحها من شاشة المرحلة.
        </ProfileCallout>
      )}
      <FormSection title="تعريف المرحلة">
        <Controller
          name="name"
          control={control}
          render={({ field, fieldState }) => (
            <Input {...field} label="اسم المرحلة" placeholder="مثال: الأساسات، التشطيب" autoComplete="off" error={fieldState.error?.message} />
          )}
        />
        <div className={closed ? undefined : 'grid grid-cols-2 gap-3'}>
          <Controller
            name="order"
            control={control}
            render={({ field, fieldState }) => (
              <Input {...field} label="الترتيب" type="number" inputMode="numeric" min={1} error={fieldState.error?.message} />
            )}
          />
          {!closed && (
            <Controller
              name="status"
              control={control}
              render={({ field }) => (
                <FormField label="الحالة">
                  <FormSelect {...field}>
                    {FORM_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {PHASE_STATUS_LABELS[s]}
                      </option>
                    ))}
                  </FormSelect>
                </FormField>
              )}
            />
          )}
        </div>
        {!closed && status !== 'completed' && <p className="text-xs leading-relaxed text-fg-muted">{STATUS_HINT[status]}</p>}
      </FormSection>

      <FormSection title="الميزانية والجدول">
        <Controller
          name="budgetAmount"
          control={control}
          render={({ field, fieldState }) => (
            <MoneyField
              label="الميزانية (اختياري)"
              value={field.value}
              onChange={field.onChange}
              onBlur={field.onBlur}
              name={field.name}
              error={fieldState.error?.message}
            />
          )}
        />
        <div className="grid grid-cols-2 gap-3">
          <Controller
            name="startDate"
            control={control}
            render={({ field, fieldState }) => (
              <FormField label="تاريخ البداية" error={fieldState.error?.message}>
                <FormDateInput {...field} />
              </FormField>
            )}
          />
          <Controller
            name="endDate"
            control={control}
            render={({ field, fieldState }) => (
              <FormField label="النهاية المتوقعة" error={fieldState.error?.message}>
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
