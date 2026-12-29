// @ts-nocheck
/**
 * Arabic helpers for @react-pdf/renderer + Tajawal (turki-dairy-erp pattern).
 * Logical Unicode only — no Presentation Forms (U+FE70+).
 */

const HAS_ARABIC = /[\u0600-\u06FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

/** Invisible direction marks, as they come with names and notes pasted from chat apps. The document fonts cannot draw them. */
const MARKS = /[\u061C\u200B\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;

/**
 * «أ  ·  ب»: a line may break after the dot but never before it. Runs of plain spaces are cut to one, because the
 * engine takes the second space for a broken word and prints a stray hyphen at the end of the line.
 */
const tidySpaces = (text: string) => text.replace(/ +· +/g, '\u00A0\u00A0·\u00A0 ').replace(/ {2,}/g, ' ');

export const isArabic = (text: string) => HAS_ARABIC.test(text);

/** Text ready to print: a string, without invisible marks or doubled spaces. `PdfText` lays it out in the direction it is read. */
export function ar(text: string | number | null | undefined): string {
  return text == null ? '' : tidySpaces(String(text).replace(MARKS, ''));
}

function groupNumber(n: number, decimals = 0): string {
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Number.isFinite(n) ? Math.abs(n) : 0);
}

/** LTR money string: «د.ل 1,234» */
export function ltrAmountCurrency(amount: number, currency = 'د.ل', decimals = 0): string {
  const sign = Math.round(amount) < 0 ? '-' : '';
  const curr = String(currency ?? '').trim();
  return `${sign}${curr}\u00A0${groupNumber(amount, decimals)}`;
}

export function arMoney(amount: number, currency = 'د.ل', decimals = 0): string {
  return ltrAmountCurrency(amount, currency, decimals);
}

export function pdfDisplayValue(text: string | number | null | undefined): string {
  if (text == null) return '';
  const str = String(text);
  if (!str) return '';
  if (!HAS_ARABIC.test(str)) return str;
  if (/[0-9]/.test(str)) return str;
  return ar(str);
}

export function arDate(d: string | Date): string {
  try {
    const dt = typeof d === 'string' ? new Date(d.includes('T') ? d : `${d.slice(0, 10)}T12:00:00`) : d;
    if (Number.isNaN(dt.getTime())) return '—';
    return `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}/${dt.getFullYear()}`;
  } catch {
    return String(d ?? '');
  }
}

export function arDateMedium(date: Date | string): string {
  const d = typeof date === 'string' ? new Date(date.includes('T') ? date : `${date.slice(0, 10)}T12:00:00`) : date;
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat('ar-LY-u-ca-gregory', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(d);
  } catch {
    return arDate(d);
  }
}
