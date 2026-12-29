import { describe, expect, it } from 'vitest';
import { ar, isArabic } from './arabicPDF';

describe('ar', () => {
  it('drops the invisible direction marks that come with pasted text', () => {
    expect(ar('\u200Fفيلا\u202C خالد\u200E')).toBe('فيلا خالد');
  });
  it('lets a line break after the separating dot, never before it', () => {
    expect(ar('الهاتف  ·  Phone')).toBe('الهاتف\u00A0\u00A0·\u00A0 Phone');
  });
  it('cuts runs of spaces, which the engine would print with a hyphen, and keeps line breaks', () => {
    expect(ar('حديد   تسليح\nسطر  ثان')).toBe('حديد تسليح\nسطر ثان');
  });
  it('prints nothing for a missing value and keeps zero', () => {
    expect([ar(undefined), ar(null), ar(0)]).toEqual(['', '', '0']);
  });
  it('knows Arabic text', () => {
    expect([isArabic('MK-2026-001'), isArabic('فاتورة MK')]).toEqual([false, true]);
  });
});
