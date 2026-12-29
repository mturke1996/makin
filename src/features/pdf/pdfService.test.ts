// @vitest-environment jsdom
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@react-pdf/renderer', () => ({ pdf: () => ({ updateContainer: () => {}, toBlob: async () => new Blob(['%PDF'], { type: 'application/pdf' }) }) }));
vi.mock('./pdfFonts', () => ({ ensurePdfFontsLoaded: async () => {} }));
vi.mock('./prepare-pdf-tree', () => ({ preparePdfTree: async (tree: unknown) => tree }));

import { downloadPdf } from './pdfService';

const showsPdf = (value: boolean) => Object.defineProperty(navigator, 'pdfViewerEnabled', { value, configurable: true });

describe('downloadPdf', () => {
  let saved: string[];
  beforeEach(() => {
    saved = [];
    URL.createObjectURL = () => 'blob:makin/1';
    URL.revokeObjectURL = () => {};
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      saved.push(this.download);
    });
  });
  afterEach(() => vi.restoreAllMocks());

  it('opens the document in a tab where the browser can show it', async () => {
    showsPdf(true);
    const open = vi.spyOn(window, 'open').mockReturnValue(window);
    await downloadPdf(createElement('div'), 'فاتورة-1');
    expect(open).toHaveBeenCalledWith('blob:makin/1', '_blank');
    expect(saved).toEqual([]);
  });

  it('saves the file under its own name where the browser cannot show it', async () => {
    showsPdf(false);
    const open = vi.spyOn(window, 'open').mockReturnValue(window);
    await downloadPdf(createElement('div'), 'فاتورة-1');
    expect(open).not.toHaveBeenCalled();
    expect(saved).toEqual(['فاتورة-1.pdf']);
  });

  it('saves the file when the browser blocks the tab', async () => {
    showsPdf(true);
    vi.spyOn(window, 'open').mockReturnValue(null);
    await downloadPdf(createElement('div'), 'كشف.pdf');
    expect(saved).toEqual(['كشف.pdf']);
  });
});
