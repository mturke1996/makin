// @vitest-environment jsdom
import { act, createElement, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Expense, Payment, ProjectPhase, StandaloneDebt } from '../../../../types';
import { buildPhaseAccounts } from '../../../../core/finance/projectPhases';
import { PhasePicker } from './PhasePicker';

let root: Root;
let host: HTMLDivElement;
const phase = (id: string, status: ProjectPhase['status'], order: number) => ({ id, clientId: 'c1', name: `مرحلة ${id}`, status, order }) as ProjectPhase;
const accounts = buildPhaseAccounts({
  phases: [phase('done', 'completed', 1), phase('a', 'in_progress', 2), phase('b', 'in_progress', 3)],
  expenses: [{ id: 'e1', clientId: 'c1', amount: 30, phaseId: 'a', date: '2026-01-01' }, { id: 'e2', clientId: 'c1', amount: 5, date: '2026-01-01' }] as Expense[],
  payments: [{ id: 'p1', clientId: 'c1', amount: 100, phaseId: 'a', paymentDate: '2026-01-01' }] as Payment[],
  debts: [{ id: 'd1', clientId: 'c1', amount: 20, paidAmount: 0, remainingAmount: 20, phaseId: 'a', date: '2026-01-01' }] as StandaloneDebt[],
  client: { id: 'c1' },
});
const onChange = vi.fn();

function Harness({ known = true, start = '' }: { known?: boolean; start?: string }) {
  const [value, setValue] = useState(start);
  return createElement(PhasePicker, {
    accounts, value, spentKnown: known, collectedKnown: known, full: known, onAssign: vi.fn(), onManage: vi.fn(),
    onChange: (key: string) => { onChange(key); setValue(key); },
  });
}
const show = (props = {}) => act(() => root.render(createElement(Harness, props)));
const buttons = () => [...host.querySelectorAll('button')];
const byText = (text: string) => buttons().find((b) => (b.getAttribute('aria-label') ?? b.textContent ?? '').includes(text))!;

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  onChange.mockReset();
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

describe('entering a client', () => {
  it('lists the phases, the open ones first, then what has no phase', () => {
    show();
    expect(host.querySelector('h2')?.textContent).toBe('اختر المرحلة');
    expect(buttons().map((b) => b.getAttribute('aria-label'))).toEqual(['عرض «مرحلة a» وحدها', 'عرض «مرحلة b» وحدها', 'عرض «مرحلة done» وحدها', 'عرض السجلات بدون مرحلة وحدها']);
    expect(byText('مرحلة a').textContent).toMatch(/محصّل.*100.*مصروف.*30.*ديون.*20.*الرصيد.*50/s);
  });

  it('narrows the page to the phase chosen, keeps the focus there, and goes back to the whole project', () => {
    show();
    byText('مرحلة a').focus();
    act(() => byText('مرحلة a').click());
    expect(onChange).toHaveBeenLastCalledWith('a');
    expect(host.querySelector('select')?.value).toBe('a');
    expect(host.contains(document.activeElement) && document.activeElement !== document.body).toBe(true);
    act(() => byText('المشروع كله').click());
    expect(onChange).toHaveBeenLastCalledWith('');
    expect(host.querySelector('h2')?.textContent).toBe('اختر المرحلة');
  });

  it('shows no figure to a person who sees part of the records', () => {
    show({ known: false });
    expect(host.textContent).not.toMatch(/محصّل|مصروف |الرصيد/);
  });

  it('says a closed phase takes nothing new, and offers to file what has none', () => {
    show({ start: 'done' });
    expect(host.textContent).toContain('المرحلة مغلقة');
    expect(byText('تفاصيل المرحلة')).toBeTruthy();
    act(() => { const s = host.querySelector('select')!; s.value = 'none'; s.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(byText('توزيع على المراحل')).toBeTruthy();
  });
});
