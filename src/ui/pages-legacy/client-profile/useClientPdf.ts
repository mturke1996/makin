import { withDocumentLanguage } from '../../../features/pdf/pdfI18n';
import { createElement, useCallback, useRef, useState, type ReactElement } from 'react';
import toast from 'react-hot-toast';
import { downloadPdf, sharePdf } from '../../../features/pdf/pdfService';
import { DebtsPDF, ExpensesPDF, FullReportPDF, PaymentsPDF, PhaseStatementPDF, WorkersPDF } from '../../../features/pdf/ClientReportsPDF';
import { WorkerStatementPDF } from '../../../features/pdf/WorkerStatementPDF';
import type { Client, Expense, Payment, StandaloneDebt, Worker } from '../../../types';
import type { PhaseScope } from './phases/phaseScope';
import type { ClientSummary } from './types';
import type { CategoryBudgetRow } from '../../../core/finance/budgetStatus';
import type { PhaseBudgetRow } from '../../../core/finance/projectBudget';
import { phaseOf, type PhaseAccount, type PhaseAccounts } from '../../../core/finance/projectPhases';
import type { PaymentSchedule } from '../../../core/finance/paymentSchedule';
import type { WorkerReportEntry, WorkerReportPeriod } from '../../../features/pdf/workerReportModel';

export type ClientReportKind = 'full' | 'expenses' | 'payments' | 'debts' | 'workers';

interface ReportInput {
  client: Client | undefined;
  expenses: Expense[];
  payments: Payment[];
  debts: StandaloneDebt[];
  workers: Worker[];
  /** Only for someone who sees every expense: a budget compared with a partial total would mislead. */
  budget?: { phases: PhaseBudgetRow[]; categories: CategoryBudgetRow[] };
  /** The agreed payment schedule, for the full report. */
  schedule?: PaymentSchedule;
  /** The account of each phase: with it the records are printed phase by phase. */
  phases?: PhaseAccounts;
  summary: ClientSummary;
  /** The phase the records above belong to. Every report then names it, and the phase split is left out. */
  scope: PhaseScope;
  /** The whole client: the ledger of a worker needs every payment, and a phase statement may be of any phase. */
  project: { expenses: Expense[]; payments: Payment[]; debts: StandaloneDebt[] };
}

/** A phase may be called «الدور 1/2», which is not a file name. */
const fileName = (...parts: (string | undefined)[]) => parts.filter(Boolean).join('-').replace(/[\\/:*?"<>|]+/g, '-');

/** Download / share of every client report, with one shared busy flag. */
export function useClientPdf({ client, expenses, payments, debts, workers, budget, schedule, phases, summary, scope, project }: ReportInput) {
  const [pdfLoading, setPdfLoading] = useState(false);
  const busy = useRef(false);

  const build = useCallback(
    (kind: ClientReportKind): { element: ReactElement; file: string; title: string; text: string } | null => {
      if (!client) return null;
      const name = client.name;
      const scopeName = scope.label || undefined;
      const split = scope.key ? undefined : phases;
      const of = scopeName ? `مرحلة ${scopeName} من مشروع ${name}` : `مشروع ${name}`;
      const named = scopeName ? `${name}، ${scopeName}` : name;
      switch (kind) {
        case 'full':
          return {
            element: createElement(FullReportPDF, { client, expenses, payments, debts, workers, budget, schedule, phases: split, summary }),
            file: fileName('تقرير', name),
            title: `التقرير الشامل - ${name}`,
            text: `مرفق: التقرير الشامل ل${of}`,
          };
        case 'expenses':
          return {
            element: createElement(ExpensesPDF, { client, expenses, phases: split, scopeName, total: summary.totalExpenses }),
            file: fileName('مصروفات', scopeName, name),
            title: `كشف المصروفات - ${named}`,
            text: `مرفق: كشف مصروفات ${of}`,
          };
        case 'payments':
          return {
            element: createElement(PaymentsPDF, { client, payments, phases: split, scopeName, total: summary.totalPaid }),
            file: fileName('مدفوعات', scopeName, name),
            title: `كشف المدفوعات - ${named}`,
            text: `مرفق: كشف مدفوعات وتحصيلات ${of}`,
          };
        case 'debts':
          return {
            element: createElement(DebtsPDF, { client, debts, phases: split, scopeName, total: summary.totalDebts }),
            file: fileName('ديون', scopeName, name),
            title: `كشف الديون - ${named}`,
            text: `مرفق: كشف الديون والمستحقات ل${of}`,
          };
        case 'workers':
          return {
            element: createElement(WorkersPDF, {
              client,
              workers,
              // What a worker is owed counts every payment they were given, whichever phase it was filed under.
              expenses: project.expenses,
              scopeName,
            }),
            file: fileName('عمال', scopeName, name),
            title: `كشف العمال - ${named}`,
            text: `مرفق: كشف العمال والمستحقات ل${of}`,
          };
      }
    },
    [client, expenses, payments, debts, workers, budget, schedule, phases, summary, scope, project.expenses]
  );

  const run = useCallback(
    async (kind: ClientReportKind, mode: 'download' | 'share') => {
      const built = build(kind);
      if (!built || busy.current) return;
      const report = { ...built, element: withDocumentLanguage(built.element, client) };
      busy.current = true;
      setPdfLoading(true);
      try {
        if (mode === 'download') await downloadPdf(report.element, report.file);
        else await sharePdf(report.element, report.file, { title: report.title, text: report.text });
      } catch (e) {
        console.error('PDF error:', e);
        toast.error('فشل في إنشاء PDF');
      } finally {
        setPdfLoading(false);
        busy.current = false;
      }
    },
    [build, client]
  );

  const download = useCallback((kind: ClientReportKind) => run(kind, 'download'), [run]);
  const share = useCallback((kind: ClientReportKind) => run(kind, 'share'), [run]);

  const workerStatement = useCallback(async (entry: WorkerReportEntry, mode: 'download' | 'share', period?: WorkerReportPeriod) => {
    if (!client || busy.current) return;
    busy.current = true;
    setPdfLoading(true);
    try {
      const element = createElement(WorkerStatementPDF, { client, entry, period });
      const file = `كشف-${entry.worker.name}-${client.name}`;
      if (mode === 'download') await downloadPdf(element, file);
      else await sharePdf(element, file, { title: `كشف حساب ${entry.worker.name}`, text: `كشف حساب العامل في مشروع ${client.name}` });
    } catch (error) {
      console.error('Worker PDF error:', error);
      toast.error('تعذر إنشاء كشف العامل');
    } finally {
      busy.current = false;
      setPdfLoading(false);
    }
  }, [client]);

  /** The statement of one phase alone. */
  const phaseStatement = useCallback(async (account: PhaseAccount, mode: 'download' | 'share') => {
    if (!client || !account.phase || busy.current) return;
    busy.current = true;
    setPdfLoading(true);
    try {
      const only = [account.phase];
      const element = withDocumentLanguage(
        createElement(PhaseStatementPDF, {
          client,
          account,
          expenses: project.expenses.filter((e) => phaseOf(e, only)),
          payments: project.payments.filter((p) => phaseOf(p, only)),
          debts: project.debts.filter((d) => phaseOf(d, only)),
        }),
        client
      );
      const file = fileName('كشف', account.name, client.name);
      if (mode === 'download') await downloadPdf(element, file);
      else await sharePdf(element, file, { title: `كشف مرحلة ${account.name} - ${client.name}`, text: `مرفق: كشف مرحلة ${account.name} لمشروع ${client.name}` });
    } catch (error) {
      console.error('Phase PDF error:', error);
      toast.error('تعذّر إنشاء كشف المرحلة');
    } finally {
      busy.current = false;
      setPdfLoading(false);
    }
  }, [client, project.expenses, project.payments, project.debts]);

  return { pdfLoading, download, share, workerStatement, phaseStatement };
}
