import { describe, expect, it } from 'vitest';
import { amountWidth, fitAmounts } from './pdfKit';

const FOUR_CELLS = 515 / 4 - 24;

describe('fitAmounts: summary figures never break across lines', () => {
  it('leaves ordinary amounts at full size', () => {
    expect(fitAmounts([73390, 7339], 0, FOUR_CELLS, 14)).toBe(14);
    expect(fitAmounts([], 0, FOUR_CELLS, 14)).toBe(14);
  });

  it('sets every figure of the row at the size its widest one needs', () => {
    const amounts = [90563261.25, -9056326.125];
    const size = fitAmounts(amounts, 3, FOUR_CELLS, 14);
    expect(size).toBeLessThan(14);
    expect(size).toBeGreaterThan(11);
    for (const amount of amounts) expect(amountWidth(amount, 3) * size).toBeLessThanOrEqual(FOUR_CELLS + 0.001);
  });
});
