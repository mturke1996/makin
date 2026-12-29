import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Amount } from './CurrencyAmount';

const html = (props: Parameters<typeof Amount>[0]) => renderToStaticMarkup(createElement(Amount, props));
const text = (markup: string) => markup.replace(/<[^>]*>/g, '');

describe('Amount', () => {
  it('sets the thousandths apart from the dinars without changing what is read or copied', () => {
    const markup = html({ amount: 20000.25 });
    expect(markup).toContain('20,000<span data-fraction="true">.250</span>');
    expect(text(markup)).toBe('20,000.250د.ل');
  });

  it('shows a whole amount without a fraction', () => {
    const markup = html({ amount: 1250, bare: true });
    expect(markup).not.toContain('data-fraction');
    expect(text(markup)).toBe('1,250');
  });

  it('uses the figures font', () => {
    expect(html({ amount: -7.5 })).toContain('font-num');
  });
});
