// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Invoice, Payment } from '../../types';

const h = vi.hoisted(() => ({ data: {} as Record<string, unknown>, canPayments: true }));
vi.mock('../../stores/useDataStore', () => ({ useDataSlice: () => h.data }));
vi.mock('../../core/access/useAccess', () => ({
  useAccess: () => ({ can: (p: string) => (p === 'payments.view' ? h.canPayments : true) }),
}));

import { InvoicesPage } from './InvoicesPage';

const inv = (o: Partial<Invoice> & { id: string }): Invoice => ({
  invoiceNumber: o.id.toUpperCase(),
  clientId: 'c1',
  items: [],
  subtotal: 1000,
  taxRate: 0,
  taxAmount: 0,
  total: 1000,
  status: 'sent',
  issueDate: '2020-01-01',
  dueDate: '2020-02-01',
  createdAt: '2020-01-01T08:00:00.000Z',
  updatedAt: '2020-01-01T08:00:00.000Z',
  ...o,
});
const pay = (invoiceId: string, amount: number): Payment =>
  ({ id: `p-${invoiceId}`, invoiceId, clientId: 'c1', amount, paymentMethod: 'cash', paymentDate: '2020-01-10' }) as Payment;

let root: Root;
const text = () => document.body.textContent ?? '';
async function mount() {
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => { root.render(createElement(MemoryRouter, null, createElement(InvoicesPage))); });
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  window.matchMedia = vi.fn().mockReturnValue({ matches: false, addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() });
  h.canPayments = true;
  h.data = {
    clients: [{ id: 'c1', name: 'عميل' }],
    isLoading: false,
    // Both were stored as «sent» / «partially_paid» long ago and their due date has passed since.
    invoices: [inv({ id: 'late', status: 'sent' }), inv({ id: 'part', status: 'partially_paid' }), inv({ id: 'fresh', status: 'sent', dueDate: '2999-01-01' })],
    payments: [pay('part', 300)],
  };
});
afterEach(async () => { await act(async () => { root?.unmount(); }); document.body.innerHTML = ''; });

describe('the invoices page and late invoices', () => {
  it('counts and totals the invoices that became late by the calendar, not only those stored as overdue', async () => {
    await mount();
    const chip = [...document.querySelectorAll('button, [role="radio"], [role="tab"]')].find((e) => e.textContent?.includes('متأخرة') && !e.textContent.includes('مرسلة'));
    expect(chip?.textContent).toContain('2');
    // 1000 (nothing paid) + 700 (what is left of the part-paid one).
    expect(text().replace(/\s+/g, '')).toContain('1,700');
  });

  it('shows each late invoice as «متأخرة» in the list', async () => {
    await mount();
    expect(document.querySelectorAll('[class*="danger"]').length).toBeGreaterThan(0);
    expect(text()).toContain('متأخرة');
  });

  it('without the payments it still counts what is late (the count replaces the amount)', async () => {
    h.canPayments = false;
    await mount();
    const strip = text();
    expect(strip).toContain('متأخرة');
    expect(strip).not.toContain('المحصّل');
  });
});
