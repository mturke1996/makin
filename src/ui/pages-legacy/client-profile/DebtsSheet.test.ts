// @vitest-environment jsdom
import { act, createElement, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Client, StandaloneDebt } from '../../../types';
import { DebtsSheet } from './DebtsSheet';
import { DebtPaySheet } from '../money/DebtPaySheet';
import { getDebtState } from '../money/debtState';

let root: Root;
let host: HTMLDivElement;

const client = { id: 'c1', name: 'مشروع الفيلا' } as Client;
const debt = (o: Partial<StandaloneDebt> & { id: string }): StandaloneDebt => ({
  clientId: 'c1',
  partyType: 'external',
  partyName: 'مورد الحديد',
  description: 'توريد حديد',
  amount: 1000,
  paidAmount: 400,
  remainingAmount: 600,
  status: 'partially_paid',
  date: '2026-09-01',
  createdAt: '2026-09-01T08:00:00.000Z',
  updatedAt: '2026-09-01T08:00:00.000Z',
  ...o,
});

const open = debt({ id: 'open' });
const settled = debt({ id: 'done', partyName: 'شركة النور', paidAmount: 500, amount: 500, remainingAmount: 0, status: 'paid' });

/** The sheet with the repayment sheet over it, wired the way the client profile wires them. */
function Harness({ debts, onPaid, canPay = true }: { debts: StandaloneDebt[]; onPaid: (id: string, amount: number) => void; canPay?: boolean }) {
  const [payId, setPayId] = useState<string | null>(null);
  const paying = debts.find((d) => d.id === payId) ?? null;
  return createElement(
    'div',
    null,
    createElement(DebtsSheet, {
      open: true,
      onClose: vi.fn(),
      client,
      clientDebts: debts,
      totalDebts: 600,
      phases: [], pdfLoading: false,
      onEdit: vi.fn(),
      onPay: canPay ? (d: StandaloneDebt) => setPayId(d.id) : undefined,
    }),
    createElement(DebtPaySheet, {
      open: !!paying,
      debt: paying,
      state: paying ? getDebtState(paying) : null,
      onClose: () => setPayId(null),
      onPay: async (d: StandaloneDebt, amount: number) => onPaid(d.id, amount),
    }),
  );
}

async function mount(props: Parameters<typeof Harness>[0]) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => { root.render(createElement(Harness, props)); });
}
const payButtons = () => [...document.querySelectorAll<HTMLButtonElement>('button')].filter((b) => b.getAttribute('aria-label')?.startsWith('تسديد دين'));
const byText = (text: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === text);
async function click(el: HTMLElement | undefined) {
  expect(el).toBeTruthy();
  await act(async () => { el!.click(); });
}
async function type(el: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const amountField = () => document.querySelector<HTMLInputElement>('input[inputmode="decimal"]')!;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  window.matchMedia = vi.fn().mockReturnValue({ matches: false, addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() });
});
afterEach(async () => { await act(async () => { root?.unmount(); }); document.body.innerHTML = ''; });

describe('repaying a debt from the client profile', () => {
  it('every debt that still has something owed has a «تسديد» button, and a settled one has none', async () => {
    await mount({ debts: [open, settled], onPaid: vi.fn() });
    const buttons = payButtons();
    expect(buttons).toHaveLength(1);
    expect(buttons[0].getAttribute('aria-label')).toBe('تسديد دين مورد الحديد');
    expect(buttons[0].textContent?.trim()).toBe('تسديد');
  });

  it('a debt past its due date still has it, even if it was saved as unpaid', async () => {
    await mount({ debts: [debt({ id: 'late', status: 'unpaid', paidAmount: 0, remainingAmount: 1000, dueDate: '2020-01-01' })], onPaid: vi.fn() });
    expect(payButtons()).toHaveLength(1);
    expect(document.body.textContent).toContain('متأخر');
  });

  it('a person who may not change debts only reads them: no button', async () => {
    await mount({ debts: [open], onPaid: vi.fn(), canPay: false });
    expect(payButtons()).toHaveLength(0);
    expect(document.body.textContent).toContain('مورد الحديد');
  });

  it('opens the repayment with what is left filled in, and pays it in full with one tap', async () => {
    const onPaid = vi.fn();
    await mount({ debts: [open], onPaid });
    await click(payButtons()[0]);
    expect(document.body.textContent).toContain('تسديد دين');
    expect(amountField().value).toBe('600');
    await click(byText('تأكيد التسديد'));
    expect(onPaid).toHaveBeenCalledTimes(1);
    expect(onPaid).toHaveBeenCalledWith('open', 600);
  });

  it('pays a part: the half button, or a typed amount', async () => {
    const onPaid = vi.fn();
    await mount({ debts: [open], onPaid });
    await click(payButtons()[0]);
    await click(byText('النصف'));
    expect(amountField().value).toBe('300');
    await type(amountField(), '125.5');
    await click(byText('تأكيد التسديد'));
    expect(onPaid).toHaveBeenCalledWith('open', 125.5);
  });

  it('an amount above what is left is cut to what is left, and the person is told', async () => {
    const onPaid = vi.fn();
    await mount({ debts: [open], onPaid });
    await click(payButtons()[0]);
    await type(amountField(), '9999');
    expect(document.querySelector('[role="status"]')?.textContent).toContain('سيُسجَّل التسديد حتى');
    await click(byText('تأكيد التسديد'));
    expect(onPaid).toHaveBeenCalledWith('open', 600);
  });

  it('nothing is sent for an empty, zero or sub-thousandth amount; the sheet says why', async () => {
    const onPaid = vi.fn();
    await mount({ debts: [open], onPaid });
    await click(payButtons()[0]);
    for (const bad of ['', '0', '0.0004']) {
      await type(amountField(), bad);
      await click(byText('تأكيد التسديد'));
      expect(onPaid, bad).not.toHaveBeenCalled();
      expect(document.body.textContent, bad).toContain('أدخل مبلغاً أكبر من صفر');
    }
  });

  it('the repayment sheet closes after the payment, and the debts stay open underneath', async () => {
    await mount({ debts: [open], onPaid: vi.fn() });
    await click(payButtons()[0]);
    await click(byText('تأكيد التسديد'));
    expect(document.body.textContent).not.toContain('تأكيد التسديد');
    expect(document.body.textContent).toContain('مورد الحديد');
  });
});
