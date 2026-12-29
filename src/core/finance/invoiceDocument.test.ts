import { describe, expect, it } from 'vitest';
import type { Invoice, Payment } from '../../types';
import { claimIntact, parseClaim } from './docVerify';
import { buildInvoiceDocument } from './invoiceDocument';

const invoice = {
  id: 'i1', invoiceNumber: 'MK-2026-001', clientId: 'c1', items: [], subtotal: 100.1, taxRate: 0, taxAmount: 0, total: 100.1,
  status: 'sent', issueDate: '2026-09-15T00:00:00.000Z', dueDate: '2026-10-15', createdAt: '', updatedAt: '',
} as Invoice;
const pay = (id: string, amount: number, paymentDate: string, extra: Partial<Payment> = {}) =>
  ({ id, invoiceId: 'i1', clientId: 'c1', amount, paymentDate, paymentMethod: 'cash', createdAt: paymentDate, updatedAt: '', ...extra }) as Payment;
const client = { name: 'فيلا خالد', phone: '0912345678', address: 'حي الأندلس' };
const today = '2026-10-01';

describe('buildInvoiceDocument', () => {
  it('states what was paid and what is left, oldest payment first and only for this invoice', () => {
    const doc = buildInvoiceDocument({
      invoice, client, today, phaseName: ' الأساسات ',
      payments: [pay('b', 0.2, '2026-09-20', { receiptNumber: 'RC-2026-0002', paymentMethod: 'check' }), pay('a', 60, '2026-09-16'), pay('x', 5, '2026-09-01', { invoiceId: 'other' })],
    });
    expect(doc.settlement).toEqual({
      paid: 60.2,
      remaining: 39.9,
      payments: [
        { date: '2026-09-16', receiptNumber: undefined, method: 'نقداً', amount: 60 },
        { date: '2026-09-20', receiptNumber: 'RC-2026-0002', method: 'شيك', amount: 0.2 },
      ],
    });
    expect(doc).toMatchObject({ status: 'partially_paid', phaseName: 'الأساسات', clientName: 'فيلا خالد', issueDate: '2026-09-15' });
    expect(doc.totalWords).toContain('مائة دينار');
  });

  it('says nothing about payments to someone who may not read them', () => {
    const doc = buildInvoiceDocument({ invoice, client, payments: null, today });
    expect(doc.settlement).toBeUndefined();
    expect(doc.status).toBe('sent');
  });

  it('a late invoice prints as late even when the stored status still says sent', () => {
    expect(buildInvoiceDocument({ invoice, client, payments: [], today: '2026-11-01' }).status).toBe('overdue');
  });

  it('carries a code that checks its number, total and issue day; a draft or a cancelled one carries none', () => {
    const doc = buildInvoiceDocument({ invoice, client, payments: [], today, origin: 'https://makin.example' });
    const claim = parseClaim(new URL(doc.qr!).searchParams)!;
    expect(claim).toMatchObject({ kind: 'invoice', ref: 'MK-2026-001', amount: '100.100', date: '2026-09-15' });
    expect(claimIntact(claim)).toBe(true);
    expect(buildInvoiceDocument({ invoice: { ...invoice, status: 'draft' }, client, payments: [], today }).qr).toBeUndefined();
    expect(buildInvoiceDocument({ invoice: { ...invoice, status: 'cancelled' }, client, payments: [], today }).qr).toBeUndefined();
  });

  it('uses the particulars written on an invoice for someone who is not a registered client', () => {
    const guest = { ...invoice, clientId: '', tempClientName: 'زائر', tempClientPhone: '', tempClientAddress: 'طرابلس' } as Invoice;
    expect(buildInvoiceDocument({ invoice: guest, payments: null, today })).toMatchObject({ clientName: 'زائر', clientPhone: undefined, clientAddress: 'طرابلس' });
  });
});
