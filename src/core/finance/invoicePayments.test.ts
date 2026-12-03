import { describe, expect, it } from 'vitest';
import type { Invoice, Payment } from '../../types';
import { deriveDebtStatus, deriveInvoiceStatus, getInvoicePaymentSummary, invoiceDisplayStatus, sumInvoicePayments } from './invoicePayments';

const invoice = (total: number, status: Invoice['status'] = 'sent') =>
  ({ id: 'i1', total, status, dueDate: '2999-01-01' }) as Invoice;
const pay = (amount: number) => ({ invoiceId: 'i1', amount }) as Payment;

describe('invoice payments', () => {
  it('sums partial payments exactly', () => {
    expect(sumInvoicePayments([pay(100.1), pay(12.3)], 'i1')).toBe(112.4);
  });

  it('marks an invoice paid when float sums would fall a hair short', () => {
    const paid = sumInvoicePayments([pay(100.1), pay(12.3)], 'i1');
    expect(deriveInvoiceStatus(invoice(112.4), paid)).toBe('paid');
    expect(getInvoicePaymentSummary(invoice(112.4), [pay(100.1), pay(12.3)]).remaining).toBe(0);
  });

  it('keeps partial status when money is still owed', () => {
    expect(deriveInvoiceStatus(invoice(200), 50)).toBe('partially_paid');
  });

  it('settles a debt paid in float-unfriendly steps', () => {
    expect(deriveDebtStatus(0.8, 0.1 + 0.7)).toBe('paid');
  });
});

describe('invoiceDisplayStatus (what a list shows and totals)', () => {
  const TODAY = '2026-10-24';
  const inv = (status: Invoice['status'], dueDate: string, total = 1000) => ({ status, dueDate, total });

  it('an unpaid invoice past its due date is overdue although it was stored as sent', () => {
    expect(invoiceDisplayStatus(inv('sent', '2026-10-23'), 0, TODAY)).toBe('overdue');
    expect(invoiceDisplayStatus(inv('sent', '2026-10-24'), 0, TODAY)).toBe('sent');
    expect(invoiceDisplayStatus(inv('sent', '2026-10-25'), 0, TODAY)).toBe('sent');
  });

  it('a part-paid invoice past its due date is overdue too (money is still owed late)', () => {
    expect(invoiceDisplayStatus(inv('partially_paid', '2026-10-01'), 400, TODAY)).toBe('overdue');
    expect(invoiceDisplayStatus(inv('partially_paid', '2026-11-01'), 400, TODAY)).toBe('partially_paid');
  });

  it('fully paid is paid whatever its date, even when the stored status is behind the payments', () => {
    expect(invoiceDisplayStatus(inv('overdue', '2026-01-01'), 1000, TODAY)).toBe('paid');
    expect(invoiceDisplayStatus(inv('sent', '2026-01-01', 112.4), 100.1 + 12.3, TODAY)).toBe('paid');
  });

  it('what was chosen by hand is never overridden: paid, cancelled, draft', () => {
    expect(invoiceDisplayStatus(inv('paid', '2026-01-01'), 0, TODAY)).toBe('paid');
    expect(invoiceDisplayStatus(inv('cancelled', '2026-01-01'), 0, TODAY)).toBe('cancelled');
    expect(invoiceDisplayStatus(inv('draft', '2026-01-01'), 0, TODAY)).toBe('draft');
  });

  it('a stored overdue whose due date was moved ahead is no longer overdue', () => {
    expect(invoiceDisplayStatus(inv('overdue', '2026-12-01'), 0, TODAY)).toBe('sent');
    expect(invoiceDisplayStatus(inv('overdue', '2026-12-01'), 250, TODAY)).toBe('partially_paid');
    // Without the payments the person cannot tell it was part paid; it is simply not late.
    expect(invoiceDisplayStatus(inv('overdue', '2026-12-01'), null, TODAY)).toBe('sent');
  });

  it('without the payments the calendar still decides lateness for what is not settled', () => {
    expect(invoiceDisplayStatus(inv('sent', '2026-10-01'), null, TODAY)).toBe('overdue');
    expect(invoiceDisplayStatus(inv('partially_paid', '2026-10-01'), null, TODAY)).toBe('overdue');
    expect(invoiceDisplayStatus(inv('sent', '2026-12-01'), null, TODAY)).toBe('sent');
    expect(invoiceDisplayStatus(inv('partially_paid', '2026-12-01'), null, TODAY)).toBe('partially_paid');
  });
});
