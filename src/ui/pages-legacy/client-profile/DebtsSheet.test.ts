// @vitest-environment jsdom
import { act, createElement, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Client, StandaloneDebt } from '../../../types';
import { useAuthStore } from '../../../stores/useAuthStore';
import { useDataStore } from '../../../stores/useDataStore';
import { useGlobalFundStore } from '../../../stores/useGlobalFundStore';
import { isoDay } from '../money/moneyUtils';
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
function Harness({ debts, onPaid, onOptions, canPay = true }: { debts: StandaloneDebt[]; onPaid: (id: string, amount: number) => void; onOptions?: (options: object) => void; canPay?: boolean }) {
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
      onPay: async (d: StandaloneDebt, amount: number, options: object) => { onPaid(d.id, amount); onOptions?.(options); },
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
const signIn = (who: object) =>
  useAuthStore.setState({ user: { id: 'u1', email: 'a@b.c', displayName: 'سالم', ...who } as never, isAuthenticated: true, isLoading: false });
const select = (label: string) => [...document.querySelectorAll('select')].find((el) => el.closest('div,label')?.textContent?.includes(label) || document.querySelector(`label[for="${el.id}"]`)?.textContent?.includes(label));
async function choose(el: HTMLSelectElement | undefined, value: string) {
  expect(el).toBeTruthy();
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(el, value);
    el!.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
const amountField = () => document.querySelector<HTMLInputElement>('input[inputmode="decimal"]')!;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  signIn({ role: 'admin' });
  useDataStore.setState({ clients: [client], projectPhases: [], expenses: [] });
  useGlobalFundStore.setState({ transactions: [] });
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

describe('what the repayment becomes in the expenses', () => {
  const phase = (id: string, status: string) => ({ id, clientId: 'c1', name: `مرحلة ${id}`, status, order: 1, createdAt: '', updatedAt: '' }) as never;
  const says = () => document.body.textContent ?? '';

  it('names the project it is recorded on, and sends the day of the payment and one id for the operation', async () => {
    const onOptions = vi.fn();
    await mount({ debts: [open], onPaid: vi.fn(), onOptions });
    await click(payButtons()[0]);
    expect(says()).toContain('يُسجَّل المبلغ مصروفاً على «مشروع الفيلا»');
    expect(says()).not.toContain('عهدتك');
    expect(says()).not.toContain('النسبة المتفق عليها');
    await click(byText('تأكيد التسديد'));
    expect(onOptions).toHaveBeenCalledWith(expect.objectContaining({ clientId: 'c1', date: isoDay(), phaseId: undefined }));
    expect(onOptions.mock.calls[0][0].operationId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('says that an agreed percentage of the expenses counts this one too', async () => {
    useDataStore.setState({ clients: [{ ...client, profitPercentage: 10, profitBase: 'expenses' }] });
    await mount({ debts: [open], onPaid: vi.fn() });
    await click(payButtons()[0]);
    expect(says()).toContain('وتُحسب عليه النسبة المتفق عليها (10%)');
  });

  it('with two phases open and none on the debt, the phase must be chosen', async () => {
    const onPaid = vi.fn();
    const onOptions = vi.fn();
    useDataStore.setState({ projectPhases: [phase('p1', 'in_progress'), phase('p2', 'in_progress')] });
    await mount({ debts: [open], onPaid, onOptions });
    await click(payButtons()[0]);
    await click(byText('تأكيد التسديد'));
    expect(onPaid).not.toHaveBeenCalled();
    await choose(select('مرحلة المشروع'), 'p2');
    await click(byText('تأكيد التسديد'));
    expect(onOptions).toHaveBeenCalledWith(expect.objectContaining({ phaseId: 'p2' }));
  });

  it('a debt that has its phase does not ask again', async () => {
    useDataStore.setState({ projectPhases: [phase('p1', 'in_progress'), phase('p2', 'in_progress')] });
    await mount({ debts: [debt({ id: 'open', phaseId: 'p1' })], onPaid: vi.fn() });
    await click(payButtons()[0]);
    expect(select('مرحلة المشروع')).toBeUndefined();
    expect(says()).toContain('مرحلة «مرحلة p1»');
  });

  it('a debt that names no project asks which one, and «no project» is an answer', async () => {
    const onPaid = vi.fn();
    const onOptions = vi.fn();
    const loose = debt({ id: 'loose', clientId: undefined });
    await mount({ debts: [loose], onPaid, onOptions });
    await click(payButtons()[0]);
    await click(byText('تأكيد التسديد'));
    expect(onPaid).not.toHaveBeenCalled();
    expect(says()).toContain('اختر المشروع الذي يخصه هذا التسديد');
    await choose(select('المشروع'), 'none');
    expect(says()).toContain('لا يُسجَّل هذا التسديد في المصروفات');
    await click(byText('تأكيد التسديد'));
    expect(onOptions).toHaveBeenLastCalledWith(expect.objectContaining({ clientId: undefined }));
    await click(payButtons()[0]);
    await choose(select('المشروع'), 'c1');
    await click(byText('تأكيد التسديد'));
    expect(onOptions).toHaveBeenLastCalledWith(expect.objectContaining({ clientId: 'c1' }));
  });

  it('what the client owes is money in: no expense, and it says so', async () => {
    await mount({ debts: [debt({ id: 'open', partyType: 'client' })], onPaid: vi.fn() });
    await click(payButtons()[0]);
    expect(says()).toContain('مال يدخل إليك ولا يُسجَّل في المصروفات');
    expect(document.querySelector('input[type="date"]')).toBeNull();
  });

  it('whoever may not record expenses is told before trying, and nothing is sent', async () => {
    const onPaid = vi.fn();
    signIn({ role: 'employee', permissions: ['debts.view', 'debts.manage'] });
    await mount({ debts: [open], onPaid });
    await click(payButtons()[0]);
    expect(says()).toContain('لا تملك صلاحية تسجيل المصروفات');
    await click(byText('تأكيد التسديد'));
    expect(onPaid).not.toHaveBeenCalled();
  });

  it('an employee sees that it comes out of their custody and waits for approval', async () => {
    signIn({ role: 'employee', permissions: ['clients.view', 'expenses.create', 'custody.view.own', 'debts.view', 'debts.manage'] });
    useGlobalFundStore.setState({ transactions: [{ id: 't1', userId: 'u1', userName: 'سالم', type: 'deposit', amount: 100, createdAt: '2026-09-01T08:00:00.000Z', date: '2026-09-01' }] as never });
    await mount({ debts: [open], onPaid: vi.fn() });
    await click(payButtons()[0]);
    expect(says()).toContain('ويُخصم من عهدتك');
    expect(says()).toContain('وينتظر الاعتماد');
    expect(says()).toContain('المبلغ أكبر من رصيد العهدة المتبقي');
  });
});
