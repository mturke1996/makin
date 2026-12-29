import type { Client, Expense, Invoice, Payment, ProjectPhase, ProjectPhaseStatus, StandaloneDebt, Worker } from '../../types';
import { computeClientAccount, resolveProfitBase, type ClientAccountSummary } from './clientProfitTotals';
import { isAwaitingApproval } from './expenseApproval';
import { isExpenseLocked } from './expenseLock';
import { fromMilli, subtractMoney, toMilli } from './money';

/**
 * مراحل المشروع: ما المفتوح وما المغلق، ومتى يلزم اختيار المرحلة، وحساب كل مرحلة وحدها.
 *
 * دوال نقية تعتمد عليها كل الشاشات والمخزن والتقارير، فلا تختلف شاشة عن أخرى في معنى «مفتوحة».
 *  - المفتوحة: `in_progress`. قد تكون أكثر من مرحلة مفتوحة في الوقت نفسه.
 *  - المغلقة: `completed`. لا يُسجَّل عليها ولا يُعدَّل ما فيها حتى تُفتح من جديد.
 *  - المخططة والمتوقفة ليستا مفتوحتين ولا مغلقتين: يمكن التسجيل عليهما بالاختيار، ولا تجعلان الاختيار إلزامياً.
 */

export const PHASE_STATUS_LABELS: Record<ProjectPhaseStatus, string> = {
  planned: 'مخططة',
  in_progress: 'مفتوحة',
  completed: 'مغلقة',
  on_hold: 'متوقفة',
};

/** اسم «بلا مرحلة» في كل قائمة وتقرير. */
export const NO_PHASE_LABEL = 'بدون مرحلة';

type StatusOnly = Pick<ProjectPhase, 'status'>;

export const isPhaseOpen = (phase: StatusOnly | null | undefined): boolean => phase?.status === 'in_progress';
export const isPhaseClosed = (phase: StatusOnly | null | undefined): boolean => phase?.status === 'completed';

/** مراحل عميل واحد بترتيبها (ثم الأقدم إنشاءً). */
export function phasesOfClient(phases: readonly ProjectPhase[], clientId: string | undefined): ProjectPhase[] {
  if (!clientId) return [];
  return phases
    .filter((p) => p.clientId === clientId)
    .sort((a, b) => (a.order || 0) - (b.order || 0) || (a.createdAt || '').localeCompare(b.createdAt || ''));
}

/**
 * مرحلة السجل كما هي موجودة فعلاً. رابط إلى مرحلة حُذفت أو تخص عميلاً آخر يُعامل كأنه بلا مرحلة،
 * فلا يضيع مبلغ من المجاميع لأن مرحلته لم تعد موجودة.
 */
export function phaseOf(
  record: { phaseId?: string | null; clientId?: string } | null | undefined,
  phases: readonly ProjectPhase[],
): ProjectPhase | null {
  if (!record?.phaseId) return null;
  const phase = phases.find((p) => p.id === record.phaseId);
  return phase && (!record.clientId || phase.clientId === record.clientId) ? phase : null;
}

/** مفتاح «بلا مرحلة» في التصفية والتجميع (المراحل مفاتيحها معرّفاتها). */
export const NO_PHASE_KEY = 'none';

export const phaseKeyOf = (record: { phaseId?: string | null; clientId?: string }, phases: readonly ProjectPhase[]): string =>
  phaseOf(record, phases)?.id ?? NO_PHASE_KEY;

export const phaseKeyLabel = (key: string, phases: readonly ProjectPhase[]): string =>
  key === NO_PHASE_KEY ? NO_PHASE_LABEL : (phases.find((p) => p.id === key)?.name ?? NO_PHASE_LABEL);

/* ── رسائل الإغلاق ─────────────────────────────────────────────────────── */

export const phaseClosedRecordMessage = (phaseName: string): string =>
  `مرحلة «${phaseName}» مغلقة، فلا تتغير سجلاتها. أعد فتح المرحلة أولاً ثم عدّل.`;

export const phaseClosedAddMessage = (phaseName: string): string =>
  `مرحلة «${phaseName}» مغلقة. اختر مرحلة أخرى، أو أعد فتحها أولاً.`;

export const PHASE_REQUIRED_MESSAGE = 'اختر المرحلة: في هذا المشروع أكثر من مرحلة مفتوحة.';

/* ── اختيار المرحلة في النماذج ─────────────────────────────────────────── */

export interface PhaseOption {
  id: string;
  name: string;
  status: ProjectPhaseStatus;
}

export interface PhaseChoice {
  /** يظهر الحقل عندما يملك العميل مرحلة يمكن التسجيل عليها، أو حين يحمل السجل مرحلة أصلاً. */
  visible: boolean;
  /** المفتوحة أولاً، ثم التي لم تبدأ والمتوقفة، ثم المغلقة: مرحلة السجل نفسه إن كانت مغلقة، أو كلها حين يُسمح بها. */
  open: PhaseOption[];
  others: PhaseOption[];
  closed: PhaseOption[];
  /** أكثر من مرحلة مفتوحة: لا يُحفظ السجل بلا مرحلة. */
  required: boolean;
  /** ما يبدأ به الحقل: مرحلة السجل، أو المرحلة المفتوحة الوحيدة، أو فراغ. */
  defaultId: string;
  /** سطر المساعدة تحت الحقل. */
  hint: string;
}

const toOption = (p: ProjectPhase): PhaseOption => ({ id: p.id, name: p.name?.trim() || 'بدون اسم', status: p.status });

/**
 * ما يعرضه حقل «المرحلة» في كل نموذج.
 *
 * @param record السجل الذي يُعدَّل. سجل قديم بلا مرحلة يُعدَّل دون إجبار (تصنيفه له شاشته: توزيع السجلات)،
 *               أما نقله إلى عميل آخر فيُعامل كسجل جديد على ذلك العميل.
 * @param options `optional`: ما قد يخص المشروع كله (اتفاق عامل، فاتورة، دفعة مجدولة، تقرير موقع)، فلا يُلزم باختيار.
 *                `closed`: ما يصدر بعد إغلاق المرحلة عادةً، كفاتورتها النهائية، فتُعرض المراحل المغلقة أيضاً.
 */
export function phaseChoice(
  phases: readonly ProjectPhase[],
  clientId: string | undefined,
  record?: { phaseId?: string | null; clientId?: string } | null,
  options: { optional?: boolean; closed?: boolean } = {},
): PhaseChoice {
  const mine = phasesOfClient(phases, clientId);
  const editingHere = !!record && record.clientId === clientId;
  const current = editingHere ? phaseOf(record, mine) : null;
  const open = mine.filter(isPhaseOpen);
  const others = mine.filter((p) => !isPhaseOpen(p) && !isPhaseClosed(p));
  const closed = mine.filter((p) => isPhaseClosed(p) && (options.closed || p.id === current?.id));
  const required = !options.optional && open.length > 1 && !(editingHere && !current);

  let defaultId = '';
  if (current) defaultId = current.id;
  else if (!editingHere && open.length === 1) defaultId = open[0].id;

  let hint = '';
  if (options.optional) hint = '';
  else if (required) hint = `${open.length === 2 ? 'مرحلتان مفتوحتان' : `${open.length} مراحل مفتوحة`}، فاختيار المرحلة إلزامي.`;
  else if (editingHere && !current && mine.length > 0) hint = 'هذا السجل بلا مرحلة. اخترها ليدخل في حسابها.';
  else if (mine.length > 0 && open.length === 0 && others.length === 0) hint = 'كل مراحل المشروع مغلقة، فيُسجَّل بدون مرحلة.';
  else if (mine.length > 0 && open.length === 0) hint = 'لا توجد مرحلة مفتوحة الآن. يمكنك اختيار مرحلة لم تبدأ أو التسجيل بدون مرحلة.';

  return { visible: mine.length > 0, open: open.map(toOption), others: others.map(toOption), closed: closed.map(toOption), required, defaultId, hint };
}

/**
 * قيمة الحقل كما ستُحفظ. `null` تعني أن أحداً لم يلمس الحقل، فتُؤخذ القيمة الافتراضية (وتتبع المراحل إن وصلت
 * بعد فتح النموذج)، أما '' فاختيار صريح «بدون مرحلة». وما لم يعد من الخيارات (مرحلة عميل سابق، أو أُغلقت
 * والنموذج مفتوح) يصير فراغاً.
 */
export function resolvePhaseId(choice: PhaseChoice, picked: string | null | undefined): string {
  const value = picked ?? choice.defaultId;
  if (!value) return '';
  const known = [...choice.open, ...choice.others, ...choice.closed];
  return known.some((p) => p.id === value) ? value : '';
}

export function phaseChoiceError(choice: PhaseChoice, value: string | null | undefined): string | undefined {
  return choice.required && !resolvePhaseId(choice, value) ? 'اختر المرحلة' : undefined;
}

/**
 * ما يكتبه تعديل السجل في `phaseId`: لا شيء إن لم تتغير المرحلة، وnull لإزالتها (Firestore يتجاهل undefined).
 * مرحلة لا يراها هذا الشخص، أو لم تصل بعد، تبقى كما هي: غيابها عن القائمة ليس قراراً بإزالتها.
 */
export function phaseIdPatch(
  existing: { phaseId?: string | null; clientId?: string },
  phases: readonly ProjectPhase[],
  phaseId: string,
  clientId: string | undefined = existing.clientId,
): { phaseId?: string } {
  const before = existing.phaseId || '';
  if (phaseId === before) return {};
  if (phaseId) return { phaseId };
  const moved = clientId !== existing.clientId;
  return moved || phaseOf(existing, phases) ? { phaseId: null as unknown as undefined } : {};
}

/**
 * الحارس الأخير قبل كتابة سجل جديد، أياً كانت الشاشة: لا تسجيل على مرحلة مغلقة أو تخص عميلاً آخر،
 * ولا سجل بلا مرحلة حين تكون أكثر من مرحلة مفتوحة. يعيد سبب الرفض أو null.
 * لمن لا يرى المراحل تكون القائمة فارغة، فلا يُرفض له شيء لا يستطيع اختياره.
 */
export function newRecordPhaseProblem(
  record: { phaseId?: string | null; clientId?: string },
  phases: readonly ProjectPhase[],
): string | null {
  if (record.phaseId) {
    const linked = phases.find((p) => p.id === record.phaseId);
    if (linked) {
      if (record.clientId && linked.clientId !== record.clientId) return 'المرحلة المختارة لا تخص هذا العميل.';
      if (isPhaseClosed(linked)) return phaseClosedAddMessage(linked.name);
      return null;
    }
  }
  const open = phasesOfClient(phases, record.clientId).filter(isPhaseOpen);
  return open.length > 1 ? PHASE_REQUIRED_MESSAGE : null;
}

/** الحارس قبل تعديل سجل قائم أو حذفه: سجلات المرحلة المغلقة ثابتة، ولا يُنقل إليها سجل من نموذج التعديل. */
export function existingRecordPhaseProblem(
  existing: { phaseId?: string | null; clientId?: string } | null | undefined,
  phases: readonly ProjectPhase[],
  patch?: { phaseId?: string | null; clientId?: string },
): string | null {
  const current = phaseOf(existing, phases);
  if (current && isPhaseClosed(current)) return phaseClosedRecordMessage(current.name);
  if (patch?.phaseId && patch.phaseId !== existing?.phaseId) {
    const target = phases.find((p) => p.id === patch.phaseId);
    const clientId = patch.clientId ?? existing?.clientId;
    if (target && clientId && target.clientId !== clientId) return 'المرحلة المختارة لا تخص هذا العميل.';
    if (target && isPhaseClosed(target)) return phaseClosedAddMessage(target.name);
  }
  return null;
}

/* ── حساب كل مرحلة ─────────────────────────────────────────────────────── */

export interface PhaseAccount {
  /** null للسجلات التي لا تتبع مرحلة. */
  phase: ProjectPhase | null;
  /** معرّف المرحلة، أو '' لغير الموزّع. */
  id: string;
  name: string;
  budget: number;
  spent: number;
  spentCount: number;
  collected: number;
  collectedCount: number;
  /** المتبقي من ديون المرحلة (ما لم يُسدد). */
  debts: number;
  /** كل ديون المرحلة، والمتبقي منها شيء. */
  debtsCount: number;
  openDebtsCount: number;
  /** المحصّل ناقص المصروف. */
  net: number;
  /** الميزانية ناقص المصروف (سالب عند التجاوز). لا معنى له بلا ميزانية. */
  budgetLeft: number;
  /** نسبة المصروف من الميزانية، بلا سقف، أو null بلا ميزانية. */
  budgetUsedPct: number | null;
  /** مصروفات تنتظر الاعتماد (محتسبة في المصروف). */
  pendingCount: number;
  /** حساب المرحلة بديونها وبالنسبة المتفق عليها مع العميل، بنفس معادلة حساب العميل كله. */
  account: ClientAccountSummary;
  /** أول وآخر يوم فيه حركة (YYYY-MM-DD)، أو فراغ. */
  firstDay: string;
  lastDay: string;
}

export interface PhaseAccounts {
  /** كل مراحل العميل بترتيبها، ومنها ما لا حركة فيه. */
  rows: PhaseAccount[];
  /** ما لا يتبع مرحلة موجودة. */
  unassigned: PhaseAccount;
  totals: { budget: number; spent: number; collected: number; debts: number; net: number };
}

interface Bucket {
  spent: number;
  spentCount: number;
  collected: number;
  collectedCount: number;
  debts: number;
  debtsCount: number;
  openDebtsCount: number;
  pending: number;
  first: string;
  last: string;
}

const emptyBucket = (): Bucket => ({ spent: 0, spentCount: 0, collected: 0, collectedCount: 0, debts: 0, debtsCount: 0, openDebtsCount: 0, pending: 0, first: '', last: '' });

const dayText = (raw: string | undefined): string => {
  const day = (raw || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : '';
};

const touchDay = (bucket: Bucket, day: string) => {
  if (!day) return;
  if (!bucket.first || day < bucket.first) bucket.first = day;
  if (!bucket.last || day > bucket.last) bucket.last = day;
};

/**
 * يوزّع كل مصروف ودفعة ودين على مرحلته مرة واحدة فقط: مجموع المراحل وغير الموزّع يساوي مجموع العميل دائماً.
 */
export function buildPhaseAccounts(input: {
  phases: readonly ProjectPhase[];
  expenses: readonly Expense[];
  payments: readonly Payment[];
  debts?: readonly StandaloneDebt[];
  client: Pick<Client, 'id' | 'profitPercentage' | 'profitBase'>;
}): PhaseAccounts {
  const { client } = input;
  const mine = phasesOfClient(input.phases, client.id);
  const buckets = new Map<string, Bucket>(mine.map((p) => [p.id, emptyBucket()]));
  const loose = emptyBucket();
  const bucketOf = (phaseId: string | null | undefined) => (phaseId && buckets.get(phaseId)) || loose;

  for (const e of input.expenses) {
    if (e.clientId !== client.id) continue;
    const bucket = bucketOf(e.phaseId);
    bucket.spent += toMilli(e.amount);
    bucket.spentCount += 1;
    if (isAwaitingApproval(e)) bucket.pending += 1;
    touchDay(bucket, dayText(e.date));
  }
  for (const p of input.payments) {
    if (p.clientId !== client.id) continue;
    const bucket = bucketOf(p.phaseId);
    bucket.collected += toMilli(p.amount);
    bucket.collectedCount += 1;
    touchDay(bucket, dayText(p.paymentDate));
  }
  for (const d of input.debts ?? []) {
    if (d.clientId !== client.id) continue;
    const bucket = bucketOf(d.phaseId);
    const left = toMilli(d.remainingAmount);
    bucket.debts += left;
    bucket.debtsCount += 1;
    if (left > 0) bucket.openDebtsCount += 1;
    touchDay(bucket, dayText(d.date));
  }

  const toAccount = (phase: ProjectPhase | null, bucket: Bucket): PhaseAccount => {
    const spent = fromMilli(bucket.spent);
    const collected = fromMilli(bucket.collected);
    const budget = phase?.budgetAmount && phase.budgetAmount > 0 ? phase.budgetAmount : 0;
    return {
      phase,
      id: phase?.id ?? '',
      name: phase ? phase.name?.trim() || 'بدون اسم' : NO_PHASE_LABEL,
      budget,
      spent,
      spentCount: bucket.spentCount,
      collected,
      collectedCount: bucket.collectedCount,
      debts: fromMilli(bucket.debts),
      debtsCount: bucket.debtsCount,
      openDebtsCount: bucket.openDebtsCount,
      net: fromMilli(bucket.collected - bucket.spent),
      budgetLeft: subtractMoney(budget, spent),
      budgetUsedPct: budget > 0 ? (spent / budget) * 100 : null,
      pendingCount: bucket.pending,
      account: computeClientAccount({
        totalExpenses: spent,
        totalDebts: fromMilli(bucket.debts),
        totalPaid: collected,
        profitPercentage: client.profitPercentage,
        profitBase: resolveProfitBase(client),
      }),
      firstDay: bucket.first,
      lastDay: bucket.last,
    };
  };

  const rows = mine.map((p) => toAccount(p, buckets.get(p.id)!));
  const unassigned = toAccount(null, loose);
  const all = [...rows, unassigned];
  const total = (pick: (a: PhaseAccount) => number) => fromMilli(all.reduce((sum, a) => sum + toMilli(pick(a)), 0));
  return {
    rows,
    unassigned,
    totals: { budget: total((a) => a.budget), spent: total((a) => a.spent), collected: total((a) => a.collected), debts: total((a) => a.debts), net: total((a) => a.net) },
  };
}

/** عدد ما في الحساب من مصروفات ودفعات وديون. */
export const accountRecordCount = (a: PhaseAccount): number => a.spentCount + a.collectedCount + a.debtsCount;

/* ── توزيع السجلات القديمة ─────────────────────────────────────────────── */

/**
 * المرحلة التي يقع يوم السجل داخل تاريخيها، إن كانت واحدة فقط. مرحلتان متداخلتان في ذلك اليوم، أو مرحلة
 * بلا تاريخ بدء، لا تعطي اقتراحاً: التخمين في المال أسوأ من سؤال صاحبه.
 */
export function suggestPhaseByDate(day: string, phases: readonly ProjectPhase[]): ProjectPhase | null {
  const on = dayText(day);
  if (!on) return null;
  const hits = phases.filter((p) => {
    const start = dayText(p.startDate);
    if (!start || on < start) return false;
    const end = dayText(p.closedAt) || dayText(p.endDate);
    return !end || on <= end;
  });
  return hits.length === 1 ? hits[0] : null;
}

/** ما يمكن توزيعه على المراحل دفعة واحدة. */
export type PhaseRecordKind = 'expense' | 'payment' | 'debt' | 'worker' | 'invoice';

/** نقل سجل واحد إلى مرحلة، أو إخراجه منها (`phaseId: null`). */
export interface PhaseAssignment {
  kind: PhaseRecordKind;
  id: string;
  phaseId: string | null;
}

export interface PhaseAssignmentBatch {
  kind: PhaseRecordKind;
  phaseId: string | null;
  ids: string[];
  /** مصروفات مغلقة ضمن فاتورة: تُكتب في دفعة مستقلة لأن قاعدتها في الخادم مستقلة. */
  locked: boolean;
}

/** ما يدخل في حساب المرحلة، فيثبت حين تُغلق. اتفاق العامل والفاتورة لا يدخلان فيه، فيبقى تصنيفهما قابلاً للتغيير. */
export const isAccountKind = (kind: PhaseRecordKind): boolean => kind === 'expense' || kind === 'payment' || kind === 'debt';

export interface PhaseRecords {
  expenses: readonly Expense[];
  payments: readonly Payment[];
  debts?: readonly StandaloneDebt[];
  workers?: readonly Worker[];
  invoices?: readonly Invoice[];
}

/**
 * يحوّل التغييرات المطلوبة إلى أقل عدد من الدفعات، بعد التحقق منها كلها: إن كان في الاختيار سجل لا يجوز نقله
 * يُرفض الطلب كاملاً بسببه، فلا يُنقل بعضه ويبقى بعضه دون أن يعرف صاحبه.
 *
 * سجل من مرحلة مغلقة لا يخرج منها حتى تُفتح. أما إدخال سجل قديم بلا مرحلة في مرحلة مغلقة فمسموح: مراحل كثيرة
 * انتهت قبل أن يُطلب توزيع سجلاتها، والشاشة تنبّه إلى أن حساب المرحلة سيتغير. `undo` يعيد ما نُقل للتو كما كان.
 */
export function planPhaseAssignment(
  changes: readonly PhaseAssignment[],
  data: PhaseRecords & { phases: readonly ProjectPhase[] },
  options: { undo?: boolean } = {},
): { batches: PhaseAssignmentBatch[]; problem: string | null; count: number } {
  const refuse = (problem: string) => ({ batches: [], problem, count: 0 });
  type Filed = { id: string; clientId?: string; phaseId?: string };
  const index = (list: readonly Filed[] = []) => new Map(list.map((r) => [r.id, r]));
  const lists: Record<PhaseRecordKind, readonly Filed[] | undefined> = {
    expense: data.expenses,
    payment: data.payments,
    debt: data.debts,
    worker: data.workers,
    invoice: data.invoices,
  };
  const indexes = new Map<PhaseRecordKind, Map<string, Filed>>();
  const recordOf = (kind: PhaseRecordKind, id: string) => {
    if (!indexes.has(kind)) indexes.set(kind, index(lists[kind]));
    return indexes.get(kind)!.get(id);
  };
  const phases = new Map(data.phases.map((p) => [p.id, p]));
  const batches = new Map<string, PhaseAssignmentBatch>();
  const seen = new Set<string>();
  let count = 0;

  for (const change of changes) {
    const key = `${change.kind}:${change.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const record = recordOf(change.kind, change.id);
    if (!record) return refuse('أحد السجلات المختارة لم يعد موجوداً. حدّث الاختيار ثم حاول مجدداً.');
    if ((record.phaseId || null) === change.phaseId) continue;
    const target = change.phaseId ? phases.get(change.phaseId) : undefined;
    if (change.phaseId && !target) return refuse('المرحلة المختارة لم تعد موجودة.');
    if (target && target.clientId !== record.clientId) return refuse('المرحلة المختارة لا تخص هذا العميل.');
    if (!options.undo && isAccountKind(change.kind)) {
      const current = phaseOf(record, data.phases);
      if (current && isPhaseClosed(current)) return refuse(phaseClosedRecordMessage(current.name));
    }
    const locked = change.kind === 'expense' && isExpenseLocked(record as Expense);
    const batchKey = `${change.kind}|${locked}|${change.phaseId ?? ''}`;
    const batch = batches.get(batchKey) ?? { kind: change.kind, phaseId: change.phaseId, ids: [], locked };
    batch.ids.push(change.id);
    batches.set(batchKey, batch);
    count += 1;
  }
  // المغلق ضمن فاتورة أخيراً: إن رفضه الخادم يكون الباقي قد حُفظ.
  return { batches: [...batches.values()].sort((a, b) => Number(a.locked) - Number(b.locked)), problem: null, count };
}

/* ── نطاق العرض: المشروع كله أو مرحلة واحدة ────────────────────────────── */

/** هل السجل ضمن المرحلة المختارة؟ مفتاح فارغ = المشروع كله، و`none` = ما لا يتبع مرحلة. */
export const inPhaseScope = (
  record: { phaseId?: string | null; clientId?: string },
  key: string,
  phases: readonly ProjectPhase[],
): boolean => !key || phaseKeyOf(record, phases) === key;

/**
 * العامل ضمن المرحلة حين يكون اتفاقه عليها. ومن لم يُربط اتفاقه بمرحلة يظهر في كل مرحلة له فيها دفعة،
 * فلا تختفي دفعة عامل من مرحلتها لأن اتفاقه أقدم من توزيع المراحل.
 */
export function workerInPhaseScope(
  worker: { phaseId?: string | null; clientId?: string },
  payments: readonly { phaseId?: string | null; clientId?: string }[],
  key: string,
  phases: readonly ProjectPhase[],
): boolean {
  if (inPhaseScope(worker, key, phases)) return true;
  return phaseKeyOf(worker, phases) === NO_PHASE_KEY && payments.some((p) => phaseKeyOf(p, phases) === key);
}

/** المرحلة المطلوبة في الرابط كما هي موجودة فعلاً: مرحلة محذوفة، أو «بدون مرحلة» ولا سجل بلا مرحلة، تعني المشروع كله. */
export function resolvePhaseScope(wanted: string | null | undefined, phases: readonly ProjectPhase[], hasUnassigned: boolean): string {
  if (!wanted) return '';
  if (wanted === NO_PHASE_KEY) return hasUnassigned && phases.length > 0 ? NO_PHASE_KEY : '';
  return phases.some((p) => p.id === wanted) ? wanted : '';
}

/** أسباب تمنع إغلاق المرحلة الآن أو تستحق النظر قبله. لا يمنع الإغلاق إلا أن تكون مغلقة أصلاً. */
export function phaseCloseWarnings(account: PhaseAccount, unassignedCount: number): string[] {
  const warnings: string[] = [];
  if (account.pendingCount > 0) {
    warnings.push(account.pendingCount === 1 ? 'مصروف واحد في المرحلة ينتظر الاعتماد.' : account.pendingCount === 2 ? 'مصروفان في المرحلة ينتظران الاعتماد.' : `في المرحلة ${account.pendingCount} مصروفات تنتظر الاعتماد.`);
  }
  if (account.openDebtsCount > 0) {
    warnings.push(`${account.openDebtsCount === 1 ? 'دين واحد في المرحلة لم يُسدد كاملاً.' : account.openDebtsCount === 2 ? 'دينان في المرحلة لم يُسددا كاملين.' : `ديون في المرحلة لم تُسدد كاملة (${account.openDebtsCount}).`} يمكن تسديدها بعد الإغلاق، ويتغير بها رصيد المرحلة.`);
  }
  if (unassignedCount > 0) {
    warnings.push(unassignedCount === 1 ? 'سجل واحد على المشروع بلا مرحلة. تأكد أنه لا يخص هذه المرحلة قبل إغلاقها.' : unassignedCount === 2 ? 'سجلان على المشروع بلا مرحلة. تأكد أنهما لا يخصان هذه المرحلة قبل إغلاقها.' : `على المشروع سجلات بلا مرحلة (${unassignedCount}). تأكد أنها لا تخص هذه المرحلة قبل إغلاقها.`);
  }
  return warnings;
}
