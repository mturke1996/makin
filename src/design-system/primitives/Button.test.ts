import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { Button } from './Button';

const classes = (props: { block?: boolean }) => renderToStaticMarkup(createElement(Button, props, 'حذف')).match(/class="([^"]*)"/)![1].split(' ');

it('two full-width buttons in one row share it: neither may refuse to shrink and push the other off the screen', () => {
  expect(classes({ block: true })).toContain('w-full');
  expect(classes({ block: true })).not.toContain('shrink-0');
});

it('a button of its own width keeps it beside long text', () => {
  expect(classes({})).toContain('shrink-0');
  expect(classes({})).not.toContain('w-full');
});
