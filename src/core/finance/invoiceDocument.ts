import type { Client, Invoice, Payment } from '../../types';
import { amountInWords } from './amountInWords';
import { verifyQr } from './docVerify';
import { getInvoicePaymentSummary, invoiceDisplayStatus } from './invoicePayments';
import { PAYMENT_METHOD_TEXT } from './receipt';

export interface InvoiceDocument {
  number: string;
  /** As the calendar and the payments say it is on the day it is printed. */
  status: Invoice['status'];
  issueDate: string;
  dueDate: string;
  clientName: string;
  clientPhone?: string;
  clientAddress?: string;
  phaseName?: string;
  items: Invoice['items'];
  subtotal: number;
  taxRate: number;
  taxAmount: number;
  total: number;
  totalWords: string;
  notes?: string;
  /** What was paid on it, oldest first; absent when the person printing may not read the payments. */
  settlement?: {
    payments: { date: string; receiptNumber?: string; method: string; amount: number }[];
    paid: number;
    remaining: number;
  };
  /** Only an invoice that stands is sealed and carries a code to check; a draft or a cancelled one says what it is. */
  qr?: string;
}

const day = (value?: string) => (value ?? '').slice(0, 10);

/** Everything the printed invoice says, worked out once from the records. */
export function buildInvoiceDocument(args: {
  invoice: Invoice;
  client?: Pick<Client, 'name' | 'phone' | 'address'>;
  /** Pass null when the person printing may not read payments, so the invoice stays silent about them. */
  payments: readonly Payment[] | null;
  phaseName?: string;
  origin?: string;
  today?: Date | string;
}): InvoiceDocument {
  const { invoice, client, payments, phaseName, origin, today } = args;
  // An invoice for someone who is not a registered client carries their particulars itself.
  const guest = !invoice.clientId;
  const pick = (own: string | undefined, registered: string | undefined) => ((guest ? own || registered : registered) ?? '').trim() || undefined;
  const summary = payments ? getInvoicePaymentSummary(invoice, [...payments]) : null;
  const ofInvoice = (payments ?? [])
    .filter((p) => p.invoiceId === invoice.id)
    .sort((a, b) => day(a.paymentDate).localeCompare(day(b.paymentDate)) || (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
  const stands = invoice.status !== 'draft' && invoice.status !== 'cancelled';
  return {
    number: invoice.invoiceNumber,
    status: invoiceDisplayStatus(invoice, summary ? summary.paid : null, today),
    issueDate: day(invoice.issueDate),
    dueDate: day(invoice.dueDate),
    clientName: pick(invoice.tempClientName, client?.name) ?? 'عميل',
    clientPhone: pick(invoice.tempClientPhone, client?.phone),
    clientAddress: pick(invoice.tempClientAddress, client?.address),
    phaseName: phaseName?.trim() || undefined,
    items: invoice.items,
    subtotal: invoice.subtotal,
    taxRate: invoice.taxRate,
    taxAmount: invoice.taxAmount,
    total: invoice.total,
    totalWords: amountInWords(invoice.total),
    notes: invoice.notes?.trim() || undefined,
    ...(summary && ofInvoice.length > 0
      ? {
          settlement: {
            payments: ofInvoice.map((p) => ({ date: day(p.paymentDate), receiptNumber: p.receiptNumber, method: PAYMENT_METHOD_TEXT[p.paymentMethod] ?? p.paymentMethod, amount: p.amount })),
            paid: summary.paid,
            remaining: summary.remaining,
          },
        }
      : {}),
    ...(stands ? { qr: verifyQr('invoice', invoice.invoiceNumber, invoice.total, invoice.issueDate, origin) } : {}),
  };
}
