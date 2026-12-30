import type { AuditValue, Payment } from '../../types';
import { getStatusLabel } from '../utils-formatters';
import { APPROVAL_LABEL } from '../finance/expenseApproval';
import { PHASE_STATUS_LABELS } from '../finance/projectPhases';

/**
 * What the audit trail knows about each kind of record: which of its fields are worth showing, what they are called,
 * and how a value reads. Writing (describeAudit) and reading (the page) share this one list, so a field that is
 * recorded always has a name on screen.
 *
 * Values are stored as they are (an amount stays a number, a status stays its key) and worded when shown. References
 * to other records and categories are stored by name, because the other record may be gone when the entry is read.
 */
export type AuditFieldKind = 'money' | 'number' | 'percent' | 'date' | 'text' | 'phone' | 'option' | 'yesno';

/** How a reference or a list is turned into words when the entry is written. */
export type AuditFieldSource = 'client' | 'phase' | 'worker' | 'invoice' | 'category' | 'unit' | 'lines' | 'long' | 'count';

export interface AuditField {
  label: string;
  kind: AuditFieldKind;
  source?: AuditFieldSource;
  options?: Record<string, string>;
  /** Worth a line when it changes, not when the record is first made (it repeats who did it). */
  onlyWhenChanged?: boolean;
}

const text = (label: string): AuditField => ({ label, kind: 'text' });
const long = (label: string): AuditField => ({ label, kind: 'text', source: 'long' });
const money = (label: string): AuditField => ({ label, kind: 'money' });
const number = (label: string): AuditField => ({ label, kind: 'number' });
const percent = (label: string): AuditField => ({ label, kind: 'percent' });
const date = (label: string): AuditField => ({ label, kind: 'date' });
const phone = (label: string): AuditField => ({ label, kind: 'phone' });
const yesno = (label: string): AuditField => ({ label, kind: 'yesno' });
const option = (label: string, options: Record<string, string>): AuditField => ({ label, kind: 'option', options });
const ref = (label: string, source: AuditFieldSource): AuditField => ({ label, kind: 'text', source });

const CLIENT = ref('العميل', 'client');
const PHASE = ref('المرحلة', 'phase');
const NOTES = long('الملاحظات');

const PAYMENT_METHOD: Record<Payment['paymentMethod'], string> = {
  cash: 'نقدي', bank_transfer: 'تحويل بنكي', check: 'شيك', credit_card: 'بطاقة', mobile_payment: 'دفع إلكتروني',
};

const INVOICE_STATUS: Record<string, string> = Object.fromEntries(
  ['draft', 'sent', 'paid', 'partially_paid', 'overdue', 'cancelled'].map((s) => [s, getStatusLabel(s)]),
);

export type AuditRecordKind =
  | 'client' | 'invoice' | 'payment' | 'expense' | 'expense_invoice' | 'debt' | 'debt_party' | 'worker' | 'balance'
  | 'fund' | 'phase' | 'boq' | 'milestone' | 'site_report' | 'letter' | 'supplier' | 'category' | 'user' | 'backup';

export const AUDIT_FIELDS: Record<AuditRecordKind, Record<string, AuditField>> = {
  client: {
    name: text('اسم العميل'),
    phone: phone('الهاتف'),
    address: text('العنوان'),
    type: option('النوع', { company: 'شركة', individual: 'فرد' }),
    status: option('حالة المشروع', { active: 'نشط', paused: 'متوقف', completed: 'منتهٍ' }),
    contractValue: money('قيمة العقد'),
    profitPercentage: percent('النسبة المتفق عليها'),
    profitBase: option('أساس النسبة', { expenses: 'من المصروفات', payments: 'من المدفوعات' }),
    startDate: date('بداية المشروع'),
    expectedEndDate: date('التسليم المتوقع'),
    documentLanguage: option('لغة الوثائق', { ar: 'العربية', both: 'العربية والإنجليزية' }),
    email: text('البريد الإلكتروني'),
    notes: NOTES,
  },
  invoice: {
    invoiceNumber: text('رقم الفاتورة'),
    clientId: CLIENT,
    tempClientName: text('اسم العميل'),
    tempClientPhone: phone('هاتف العميل'),
    tempClientAddress: text('عنوان العميل'),
    total: money('الإجمالي'),
    subtotal: money('قبل الضريبة'),
    taxRate: percent('الضريبة'),
    status: option('الحالة', INVOICE_STATUS),
    issueDate: date('تاريخ الإصدار'),
    dueDate: date('تاريخ الاستحقاق'),
    phaseId: PHASE,
    items: ref('البنود', 'lines'),
    notes: NOTES,
  },
  payment: {
    amount: money('المبلغ'),
    clientId: CLIENT,
    phaseId: PHASE,
    invoiceId: ref('الفاتورة', 'invoice'),
    paymentMethod: option('طريقة الدفع', PAYMENT_METHOD),
    paymentDate: date('تاريخ الدفعة'),
    receiptNumber: text('رقم الإيصال'),
    notes: NOTES,
  },
  expense: {
    description: text('الوصف'),
    amount: money('المبلغ'),
    category: ref('الفئة', 'category'),
    clientId: CLIENT,
    phaseId: PHASE,
    date: date('تاريخ المصروف'),
    quantity: number('الكمية'),
    unit: ref('الوحدة', 'unit'),
    unitPrice: money('سعر الوحدة'),
    supplierName: text('المورّد'),
    workerName: text('العامل'),
    isWorkerAdvance: yesno('سلفة عامل'),
    invoiceNumber: text('رقم الفاتورة'),
    approvalStatus: option('الاعتماد', APPROVAL_LABEL),
    rejectionReason: long('سبب الرفض'),
    createdBy: { ...text('سُجّل باسم'), onlyWhenChanged: true },
    isHiddenFromEmployees: yesno('مخفي عن الموظفين'),
    attachmentName: text('المرفق'),
    notes: NOTES,
  },
  expense_invoice: {
    invoiceNumber: text('رقم الفاتورة'),
    clientId: CLIENT,
    totalAmount: money('الإجمالي'),
    expenseIds: { label: 'عدد المصروفات', kind: 'number', source: 'count' },
    status: option('الحالة', { draft: 'مسودة', saved: 'محفوظة', sent: 'مرسلة' }),
    issueDate: date('تاريخ الإصدار'),
    startDate: date('من تاريخ'),
    endDate: date('إلى تاريخ'),
    notes: NOTES,
  },
  debt: {
    partyName: text('الطرف'),
    description: text('الوصف'),
    amount: money('قيمة الدين'),
    paidAmount: money('المسدد'),
    remainingAmount: money('المتبقي'),
    status: option('الحالة', { unpaid: 'غير مسدد', partially_paid: 'مسدد جزئياً', paid: 'مسدد', overdue: 'متأخر' }),
    clientId: CLIENT,
    phaseId: PHASE,
    date: date('تاريخ الدين'),
    dueDate: date('تاريخ الاستحقاق'),
    notes: NOTES,
  },
  debt_party: {
    name: text('الاسم'),
    phone: phone('الهاتف'),
    address: text('العنوان'),
    type: option('النوع', { company: 'شركة', individual: 'فرد' }),
    clientId: CLIENT,
  },
  worker: {
    name: text('اسم العامل'),
    jobType: text('نوع العمل'),
    totalAmount: money('قيمة الاتفاق'),
    clientId: CLIENT,
    phaseId: PHASE,
    status: option('الحالة', { active: 'يعمل', completed: 'انتهى عمله' }),
    workProgressPercent: percent('نسبة الإنجاز'),
    dailyRate: money('الأجر اليومي'),
    phone: phone('الهاتف'),
    nationalId: text('رقم الهوية'),
    startDate: date('تاريخ البدء'),
    archivedAt: date('الأرشفة'),
    agreementItems: ref('بنود الاتفاق', 'lines'),
    notes: NOTES,
  },
  balance: {
    userName: text('صاحب العهدة'),
    amount: money('المبلغ'),
    clientId: CLIENT,
    date: date('التاريخ'),
    notes: NOTES,
  },
  fund: {
    type: option('نوع الحركة', { deposit: 'إيداع', withdrawal: 'سحب' }),
    amount: money('المبلغ'),
    userName: text('المستخدم'),
    description: text('الوصف'),
    clientName: text('العميل'),
    date: date('التاريخ'),
    notes: NOTES,
  },
  phase: {
    name: text('اسم المرحلة'),
    clientId: CLIENT,
    status: option('الحالة', PHASE_STATUS_LABELS),
    budgetAmount: money('الميزانية'),
    startDate: date('تاريخ البدء'),
    endDate: date('الانتهاء المخطط'),
    closedAt: date('تاريخ الإغلاق'),
    closeNote: long('ملاحظة الإغلاق'),
    order: number('الترتيب'),
    notes: NOTES,
  },
  boq: {
    description: text('البند'),
    itemCode: text('رمز البند'),
    quantity: number('الكمية'),
    unit: ref('الوحدة', 'unit'),
    unitPrice: money('سعر الوحدة'),
    total: money('الإجمالي'),
    clientId: CLIENT,
    phaseId: PHASE,
    notes: NOTES,
  },
  milestone: {
    title: text('الدفعة'),
    amount: money('المبلغ'),
    dueDate: date('تاريخ الاستحقاق'),
    clientId: CLIENT,
    phaseId: PHASE,
    order: number('الترتيب'),
    notes: NOTES,
  },
  site_report: {
    title: text('العنوان'),
    reportDate: date('تاريخ التقرير'),
    clientId: CLIENT,
    phaseId: PHASE,
    progressPercent: percent('نسبة الإنجاز'),
    workersOnSite: number('العمال في الموقع'),
    weather: text('الطقس'),
    workCompleted: long('الأعمال المنفذة'),
    issues: long('المشاكل'),
    nextSteps: long('الخطوات القادمة'),
    attachmentName: text('المرفق'),
    notes: NOTES,
  },
  letter: {
    refNumber: text('الرقم الإشاري'),
    type: option('النوع', { official: 'خطاب رسمي', offer: 'عرض', entitlement: 'مستخلص' }),
    subject: text('الموضوع'),
    recipientName: text('المرسل إليه'),
    recipientTitle: text('صفة المرسل إليه'),
    recipientPhone: phone('هاتف المرسل إليه'),
    clientId: CLIENT,
    date: date('التاريخ'),
    bodyParagraphs: long('نص الرسالة'),
    signerName: text('الموقّع'),
    signerTitle: text('صفة الموقّع'),
    showStamp: yesno('الختم'),
    notes: NOTES,
  },
  supplier: {
    name: text('اسم المورّد'),
    phone: phone('الهاتف'),
    supplies: text('ما يورّده'),
    archivedAt: date('الأرشفة'),
    notes: NOTES,
  },
  category: { label: text('اسم الفئة') },
  user: {
    displayName: text('الاسم'),
    email: text('البريد الإلكتروني'),
    role: option('الدور', { admin: 'مدير النظام', employee: 'موظف' }),
    permissionsAdded: long('صلاحيات أُضيفت'),
    permissionsRemoved: long('صلاحيات سُحبت'),
    permissions: long('الصلاحيات'),
    password: text('كلمة المرور'),
  },
  backup: { format: text('نوع الملف'), records: number('عدد السجلات') },
};

/** Fields that change on their own with every save, or repeat another field that is shown: never listed as a change. */
const SILENT = new Set([
  'id', '_docId', 'createdAt', 'updatedAt', 'createdBy', 'userId', 'supplierId', 'workerId', 'debtId', 'partyId', 'partyType', 'categoryId',
  'archivedBy', 'closedBy', 'reviewedBy', 'reviewedByName', 'reviewedAt', 'receiptIssuedAt', 'receiptIssuedBy', 'agreementHistory',
  'taxAmount', 'attachmentUrl', 'createdByRole', 'isVerifiedByAdmin', 'workProgressAt', 'workProgressBy', 'remainingAmount',
  'isClosed', 'closedAt', 'expenseInvoiceId', 'expenses', 'greeting', 'closing', 'recipientAddress', 'dayRate',
]);

/** True for a field nobody needs to read about. A field that is in the list above is always shown. */
export const isSilentField = (kind: string, field: string): boolean =>
  SILENT.has(field) && !(AUDIT_FIELDS[kind as AuditRecordKind] && field in AUDIT_FIELDS[kind as AuditRecordKind]);

export const auditFieldOf = (kind: string, field: string): AuditField | undefined =>
  AUDIT_FIELDS[kind as AuditRecordKind]?.[field];

export const auditFieldLabel = (kind: string, field: string): string => auditFieldOf(kind, field)?.label ?? 'بيانات أخرى';

/** A stored value as words, for the kinds that are plain text. Amounts, dates and phones are drawn by the page. */
export function auditOptionText(field: AuditField | undefined, value: AuditValue): string {
  if (field?.kind === 'yesno') return value ? 'نعم' : 'لا';
  if (field?.kind === 'option') return field.options?.[String(value)] ?? String(value);
  return String(value);
}
