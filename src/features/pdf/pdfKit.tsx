// @ts-nocheck
/**
 * pdfKit — the building blocks of every MAKIN document.
 *
 * The look is a printed ledger, not a dashboard: no boxes, no coloured bars, no repeated card shapes.
 * Structure comes from hairline rules and type alone, and each fact is printed once:
 *  - The letterhead (logo, company line, services, phones) is on the first page only.
 *  - Continuation pages carry a slim running header and a footer with the reference and page number.
 *  - A total is shown in one place, not again under the table.
 *  - The currency is named once per page, in the footer.
 *  - Every statement ends in a closing block: who issued it, who approves it.
 * Figures are set in Makin Figures (Montserrat's digits, the lettering of the logo, cut to even widths so columns line
 * up). It and Tajawal stand at different heights in their boxes, so texts that share a line are placed with `onLine`,
 * never by box alignment. Colours are the logo sheet's: obsidian text, slate for quiet text, gold for two rules.
 */
import React from 'react';
import { Image, Page, StyleSheet, View } from '@react-pdf/renderer';
import { Text } from './PdfText';
import './pdfFonts';
import { PDF_FONT_FAMILY, PDF_NUM_FONT } from './pdfFonts';
import { ar, arDate } from './arabicPDF';
import { getPdfBrand, type PdfBrandSnapshot } from './pdfBrand';
import { getPdfCompanyInfo } from './pdfCompanyInfo';
import { usePdfLogoDataUri, usePdfLogoRatio } from './pdf-logo-context';
import { percentLabel, shareOfTotal } from './pdfPercent';
import { EN, useBilingual, useLabel } from './pdfI18n';
import { PdfQr } from './PdfQr';
import { usePdfIssuer } from './pdf-issuer-context';

export const INK = {
  text: '#13151A',
  muted: '#4B505B',
  /** Small labels and notes: quieter than the text, still readable in print (5.3:1 on white). */
  faint: '#656B77',
  border: '#D3D6DC',
  hair: '#E5E7EB',
  zebra: '#F9FAFB',
  /** Every other table row: the light ground of the logo sheet. */
  stripe: '#F5F6F8',
  /** Hairlines and frame inside a table. */
  tableLine: '#D6D9DF',
  panel: '#F5F6F8',
  white: '#FFFFFF',
  gold: '#C6964A',
  success: '#0F766E',
  warning: '#B45309',
  danger: '#B42318',
};

/** Unfilled part of a meter: a light step of the colour that fills it. */
export const TRACK = { ok: '#D3E7E4', near: '#F4E2CC', over: '#F5D8D4', none: '#E5E7EB' } as const;

/**
 * How far below the top of its box a font sets its letters, as a share of the size (the font file's own ascent).
 * The PDF engine aligns boxes, not letters, so two fonts on one row need this to stand on the same line.
 */
export const ASCENT = { [PDF_FONT_FAMILY]: 0.643, [PDF_NUM_FONT]: 1.303 };

/**
 * Rows of text take `minHeight` or padding, never a fixed `height`: the engine silently drops a line that does not fit,
 * and the boxes of the figures font (Cairo's metrics) are nearly twice the size of its figures.
 *
 * Puts a text's first line of letters `line` points below the top of a row (`alignItems: 'flex-start'`). */
export const onLine = (line: number, size: number, font: string = PDF_FONT_FAMILY) => ({ marginTop: line - ASCENT[font] * size });

export const PDF_PAGINATION = {
  tableHead: 26,
  totalBar: 30,
  minRowHeight: 26,
  section: 34,
  /** Space kept clear above the fixed footer so flowing content never runs into it. */
  footerReserve: 52,
} as const;

/** Widths the logo is drawn at; the height follows the file's own shape. */
const LETTERHEAD_LOGO_WIDTH = 176;
const RUNNING_LOGO_WIDTH = 84;
const FF = PDF_FONT_FAMILY;
const NUM = PDF_NUM_FONT;
/** Said once per page, in the footer, instead of above every table. */
const UNIT_NOTE = 'المبالغ بالدينار الليبي (د.ل)';
const hasArabic = (value: string) => /[\u0600-\u06FF]/.test(value);

export function makePdfStyles(_B: PdfBrandSnapshot) {
  return StyleSheet.create({
    page: {
      fontFamily: FF,
      fontSize: 9,
      color: INK.text,
      backgroundColor: INK.white,
      paddingTop: 72,
      paddingBottom: PDF_PAGINATION.footerReserve + 8,
      paddingHorizontal: 40,
    },

    /* ── Letterhead (first page only) ── */
    letterhead: { alignItems: 'center', marginTop: -44, marginBottom: 16 },
    lhName: { marginTop: 3, fontFamily: NUM, fontSize: 8.6, fontWeight: 'bold', letterSpacing: 2, color: INK.text, textAlign: 'center' },
    lhServices: { marginTop: -4, fontFamily: NUM, fontSize: 6.6, letterSpacing: 0.5, color: INK.muted, textAlign: 'center' },
    lhPhones: { marginTop: -1, fontFamily: NUM, fontSize: 8.2, fontWeight: 'bold', letterSpacing: 0.6, color: INK.text, textAlign: 'center' },
    lhRule: { marginTop: 5, width: '100%', borderTopWidth: 1.6, borderTopColor: INK.gold },
    lhRuleThin: { marginTop: 2, width: '100%', borderTopWidth: 0.5, borderTopColor: INK.text },

    /* ── Running header + footer (every other page) ── */
    runHead: {
      position: 'absolute',
      top: 22,
      left: 40,
      right: 40,
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingBottom: 7,
      borderBottomWidth: 0.6,
      borderBottomColor: INK.border,
    },
    runTitle: { fontSize: 8.4, color: INK.muted, textAlign: 'left' },
    foot: {
      position: 'absolute',
      bottom: 20,
      left: 40,
      right: 40,
      flexDirection: 'row',
      alignItems: 'flex-start',
      borderTopWidth: 0.6,
      borderTopColor: INK.border,
    },
    footText: { fontSize: 7.6, color: INK.faint, ...onLine(13, 7.6) },
    footNum: { fontFamily: NUM, fontSize: 7.6, color: INK.faint, ...onLine(13, 7.6, NUM) },

    /* ── Document title ── */
    docTitleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 14, gap: 24 },
    docTitle: { fontSize: 21, fontWeight: 'bold', color: INK.text, textAlign: 'right', lineHeight: 1.25 },
    docSubject: { fontSize: 12.5, fontWeight: 'bold', color: INK.text, textAlign: 'right', lineHeight: 1.45, marginTop: 1 },
    docSubtitle: { fontSize: 9.4, color: INK.muted, textAlign: 'right', marginTop: 3 },
    docMetaRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', minHeight: 17.5, borderBottomWidth: 0.5, borderBottomColor: INK.hair },
    docMetaLabel: { fontSize: 7.8, color: INK.faint, textAlign: 'right', ...onLine(11.5, 7.8) },
    docMetaValue: { fontFamily: NUM, fontSize: 8.4, fontWeight: 'bold', color: INK.text, textAlign: 'left', ...onLine(11.5, 8.4, NUM) },
    docMetaText: { fontSize: 8.6, fontWeight: 'bold', color: INK.text, textAlign: 'left', ...onLine(11.5, 8.6) },

    /* ── Particulars (client, phone, period): plain labelled text, no box ── */
    infoGrid: { marginBottom: 12, gap: 9 },
    infoRow: { flexDirection: 'row-reverse', alignItems: 'flex-start' },
    infoCell: { alignItems: 'flex-end', paddingLeft: 14 },
    infoLabel: { fontSize: 7.6, color: INK.faint, textAlign: 'right' },
    infoValue: { fontSize: 9.6, fontWeight: 'bold', color: INK.text, textAlign: 'right', lineHeight: 1.4, ...onLine(11, 9.6) },
    infoValueNum: { fontFamily: NUM, fontSize: 9.2, fontWeight: 'bold', color: INK.text, textAlign: 'right', ...onLine(11, 9.2, NUM) },

    /* ── Key figures: one ruled band, figures divided by hairlines ── */
    keyBand: {
      flexDirection: 'row-reverse',
      borderTopWidth: 1.4,
      borderTopColor: INK.gold,
      borderBottomWidth: 0.6,
      borderBottomColor: INK.border,
      marginBottom: 6,
    },
    keyCell: { flex: 1, paddingTop: 10, paddingBottom: 9, paddingHorizontal: 12, alignItems: 'flex-end' },
    keyCellDivider: { borderRightWidth: 0.6, borderRightColor: INK.border },
    keyLabel: { fontSize: 7.8, color: INK.muted, textAlign: 'right' },
    keyHint: { fontSize: 7.4, color: INK.faint, marginTop: 1, textAlign: 'right' },

    /* ── Section heading: bold line over a hairline ── */
    sectionTitle: { fontSize: 11.5, fontWeight: 'bold', color: INK.text, textAlign: 'right' },
    sectionRule: { width: 26, borderTopWidth: 1, borderTopColor: INK.text, marginTop: 3, alignSelf: 'flex-end' },

    /* ── Totals + notes ── */
    totalsBox: { width: 250 },
    totalLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', minHeight: 19 },
    totalLabel: { fontSize: 9.4, color: INK.muted, textAlign: 'right', ...onLine(14, 9.4) },
    grandLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', minHeight: 29, marginTop: 3, borderTopWidth: 0.9, borderTopColor: INK.text },
    grandLbl: { fontSize: 10.5, fontWeight: 'bold', color: INK.text, textAlign: 'right', ...onLine(20, 10.5) },
    notesBox: { marginTop: 16, paddingTop: 8, borderTopWidth: 0.6, borderTopColor: INK.border, alignItems: 'flex-end' },
    notesLbl: { fontSize: 8.2, fontWeight: 'bold', color: INK.text, marginBottom: 4, textAlign: 'right' },
    notesTxt: { fontSize: 9.2, color: INK.muted, textAlign: 'right', lineHeight: 1.7 },
  });
}

/* ───────────────────────────── Figures ───────────────────────────── */

export const hasFraction = (n: number) => Math.abs(n % 1) > 1e-9;

/**
 * One number of decimals for a set of figures that sit together (a column, a statement, a strip):
 * none when they are all whole dinars, otherwise three (the dinar's thousandths) for every one of them,
 * so the decimal points line up.
 */
export const decimalsFor = (values: number[]) => (values.some((v) => Number.isFinite(v) && hasFraction(v)) ? 3 : 0);

function splitAmount(amount: number, decimals: number) {
  const value = Number.isFinite(amount) ? amount : 0;
  const rounded = Math.round(Math.abs(value) * 10 ** decimals) / 10 ** decimals;
  const [int, frac = ''] = new Intl.NumberFormat('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: true })
    .format(rounded)
    .split('.');
  const negative = value < 0 && rounded > 0;
  return { sign: negative ? '−' : '', int, frac };
}

/** Width of an amount with its currency, in ems of its size: digits 0.658, comma and point 0.246, minus 0.563, «د.ل» with its gap 1.2. */
export function amountWidth(value: number, decimals: number): number {
  const { sign, int, frac } = splitAmount(value, decimals);
  const digits = int.replace(/\D/g, '').length;
  return (sign ? 0.563 : 0) + digits * 0.658 + (int.length - digits) * 0.246 + (frac ? 0.8 * (0.246 + frac.length * 0.658) : 0) + 1.2;
}

/**
 * The size at which every amount of a row fits its cell. Too wide, the engine breaks «90,563,261.250» after the dinars
 * and adds a hyphen, which reads as a minus.
 */
export const fitAmounts = (amounts: number[], decimals: number, room: number, size: number): number =>
  Math.min(size, ...amounts.map((amount) => room / amountWidth(amount, decimals)));

/**
 * An amount, set in even-width digits: the whole part in full weight, the thousandths lighter and a
 * touch smaller, and the currency after it, small and quiet. `bare` drops the currency for table cells whose
 * header already names it.
 */
export const PdfAmount = ({
  amount,
  decimals,
  size = 9.2,
  color,
  bold = true,
  light = false,
  bare = false,
  currency = 'د.ل',
  align = 'end',
  containerStyle,
}: {
  amount: number;
  /** Fixed number of decimals; derived from the amount when omitted. */
  decimals?: number;
  size?: number;
  color?: string;
  bold?: boolean;
  light?: boolean;
  bare?: boolean;
  currency?: string;
  /** `end` packs to the right edge (the reading start), so decimal points line up in a column. */
  align?: 'start' | 'end';
  containerStyle?: any;
}) => {
  const d = decimals ?? (hasFraction(amount) ? 3 : 0);
  const { sign, int, frac } = splitAmount(amount, d);
  const ink = color || (light ? INK.white : INK.text);
  return (
    <View wrap={false} style={[{ flexDirection: 'row-reverse', alignItems: 'flex-start', justifyContent: align === 'end' ? 'flex-start' : 'flex-end' }, containerStyle]}>
      <Text style={{ fontFamily: NUM, fontSize: size, fontWeight: bold ? 'bold' : 'normal', color: ink }}>
        {`${sign}${int}`}
        {frac ? <Text style={{ fontSize: size * 0.8, fontWeight: 'normal', opacity: 0.7 }}>{`.${frac}`}</Text> : null}
      </Text>
      {bare ? null : (
        <Text style={{ fontFamily: FF, fontSize: size * 0.72, color: light ? 'rgba(255,255,255,0.78)' : INK.faint, marginRight: size * 0.32, ...onLine(ASCENT[NUM] * size, size * 0.72) }}>{currency}</Text>
      )}
    </View>
  );
};

/** Back-compatible name for an amount in a flowing layout. */
export const PdfMoneyText = ({ amount, style, containerStyle, color, light = false, bare = false, decimals }: any) => (
  <PdfAmount amount={amount} decimals={decimals} color={color} light={light} bare={bare} size={style?.fontSize ?? 9.2} bold={style?.fontWeight !== 'normal'} containerStyle={containerStyle} />
);

/** A value made only of digits and separators (a phone, a date range, a percent) is set in the figures font. */
const isNumeric = (value?: string | null) => !!value && /^[\d\s+\-/–.:,%]+$/.test(value);

/* ───────────────────────────── Page frame ───────────────────────────── */

/** The letterhead: the logo, then the company line, the services line and the phones, centred. First page only. */
export const PdfLetterhead = ({ s, logo }: { s: any; logo?: string | null }) => {
  const info = getPdfCompanyInfo();
  const ratio = usePdfLogoRatio();
  return (
    <View style={s.letterhead} wrap={false}>
      {logo ? <Image src={logo} style={{ width: LETTERHEAD_LOGO_WIDTH, height: LETTERHEAD_LOGO_WIDTH * ratio }} /> : <Text style={{ fontSize: 26, fontWeight: 'bold', letterSpacing: 4 }}>MAKIN</Text>}
      <Text style={s.lhName}>{info.nameEn}</Text>
      <Text style={s.lhServices}>{info.servicesEn}</Text>
      {info.phones.length > 0 ? <Text style={s.lhPhones}>{info.phones.join('   |   ')}</Text> : null}
      <View style={s.lhRule} />
      <View style={s.lhRuleThin} />
    </View>
  );
};

/**
 * A page of a document. `letterhead` puts the full letterhead on top of the first page; every page
 * without it gets the slim running header. The footer is the same on all of them.
 */
export const PdfPage = ({
  s,
  letterhead = false,
  runningTitle,
  docRef,
  money = true,
  children,
}: {
  B?: PdfBrandSnapshot;
  s: any;
  letterhead?: boolean;
  /** What the slim header says (e.g. «كشف المصروفات · مشروع الفيلا»). */
  runningTitle: string;
  docRef?: string;
  /** Whether the pages carry amounts, so the footer names their currency. */
  money?: boolean;
  children: React.ReactNode;
}) => {
  const logo = usePdfLogoDataUri();
  const ratio = usePdfLogoRatio();
  return (
    <Page size="A4" style={s.page} wrap>
      <View
        fixed
        style={{ position: 'absolute', top: 0, left: 0, right: 0 }}
        render={({ subPageNumber }) =>
          letterhead && subPageNumber === 1 ? null : (
            <View style={s.runHead}>
              <Text style={s.runTitle}>{ar(runningTitle)}</Text>
              {logo ? <Image src={logo} style={{ width: RUNNING_LOGO_WIDTH, height: RUNNING_LOGO_WIDTH * ratio }} /> : <Text style={{ fontSize: 10, fontWeight: 'bold', letterSpacing: 2 }}>MAKIN</Text>}
            </View>
          )
        }
      />
      {letterhead ? <PdfLetterhead s={s} logo={logo} /> : null}
      {children}
      <View fixed style={s.foot}>
        <Text rtl style={[s.footText, { width: 110, textAlign: 'left' }]} render={({ pageNumber, totalPages }) => ar(`صفحة ${pageNumber} من ${totalPages}`)} />
        <Text style={[s.footText, { flex: 1, textAlign: 'center' }]}>{money ? ar(UNIT_NOTE) : ''}</Text>
        <Text style={[s.footNum, { width: 110, textAlign: 'right' }]}>{docRef ?? ''}</Text>
      </View>
    </Page>
  );
};

/**
 * Title block: what the document is, and whom or what it is about, on the start side; reference, dates and state as a
 * small ruled list on the other.
 */
export const PdfDocTitle = ({
  s,
  titleAr,
  subject,
  subtitle,
  meta,
}: {
  s: any;
  titleAr: string;
  /** The one thing the document is about (a phase, a worker, a supplier). */
  subject?: string;
  subtitle?: string;
  /** `color` marks a state that matters (late, paid); its word is always printed too. */
  meta?: { label: string; value: string; color?: string }[];
}) => {
  const lb = useLabel();
  const both = useBilingual();
  const line = subtitle ?? (both ? EN[titleAr] : undefined);
  return (
    <View style={s.docTitleRow} wrap={false} bookmark={subject ? `${titleAr}: ${subject}` : titleAr}>
      <View style={{ width: both ? 206 : 176 }}>
        {(meta ?? [{ label: 'تاريخ الإصدار', value: arDate(new Date().toISOString()) }]).map((m) => (
          <View key={m.label} style={s.docMetaRow}>
            <Text style={[hasArabic(m.value) ? s.docMetaText : s.docMetaValue, m.color ? { color: m.color } : null]}>{ar(m.value)}</Text>
            <Text style={s.docMetaLabel}>{ar(lb(m.label))}</Text>
          </View>
        ))}
      </View>
      <View style={{ flex: 1, alignItems: 'flex-end' }}>
        <Text style={s.docTitle}>{ar(titleAr)}</Text>
        {subject ? <Text style={s.docSubject}>{ar(subject)}</Text> : null}
        {line ? <Text style={s.docSubtitle}>{ar(line)}</Text> : null}
      </View>
    </View>
  );
};

/** Four particulars to a line; five to eight take two lines whose columns stand under each other. */
const infoLines = <T,>(items: T[]): T[][] => {
  const columns = items.length <= 4 ? items.length : Math.ceil(items.length / 2);
  return items.length <= columns ? [items] : [items.slice(0, columns), items.slice(columns)];
};

/** The particulars of a document (client, phone, address, period) as plain labelled text. Empty values are dropped. */
export const PdfInfoCard = ({ s, items }: { s: any; items: { label: string; value?: string | null }[] }) => {
  const lb = useLabel();
  const lines = infoLines(items.filter((i) => i.value));
  if (lines[0].length === 0) return null;
  // A column is as wide as its longest value needs: names and periods more, phones and dates less.
  const weight = lines[0].map((_, column) => Math.min(30, Math.max(12, ...lines.map((line) => (line[column] ? ar(line[column].value).length : 0)))));
  const whole = weight.reduce((sum, w) => sum + w, 0);
  return (
    <View style={s.infoGrid} wrap={false}>
      {lines.map((line, n) => (
        <View key={n} style={s.infoRow}>
          {line.map((item, column) => (
            <View key={item.label} style={[s.infoCell, { width: `${(weight[column] / whole) * 100}%` }]}>
              <Text style={s.infoLabel}>{ar(lb(item.label))}</Text>
              <Text style={isNumeric(item.value) ? s.infoValueNum : s.infoValue}>{ar(item.value)}</Text>
            </View>
          ))}
        </View>
      ))}
    </View>
  );
};

/**
 * The headline figures in one ruled band. A colour sits on the figure itself when it carries a meaning;
 * nothing is boxed. Amounts share one number of decimals so they read as a set.
 */
export const PdfSummaryStrip = ({
  s,
  cells,
}: {
  s: any;
  cells: { label: string; value: string | number; color?: string; hint?: string; count?: boolean; accent?: boolean }[];
}) => {
  const lb = useLabel();
  const amounts = cells.filter((c) => typeof c.value === 'number' && !c.count).map((c) => c.value as number);
  const decimals = decimalsFor(amounts);
  // An A4 page less its margins, shared by the cells, less the padding of a cell.
  const size = fitAmounts(amounts, decimals, 515 / cells.length - 24, 14);
  return (
    <View style={s.keyBand} wrap={false}>
      {cells.map((cell, i) => (
        <View key={i} style={[s.keyCell, i > 0 ? s.keyCellDivider : null]}>
          <Text style={s.keyLabel}>{ar(lb(cell.label))}</Text>
          {/* The figure, or the word, of every cell stands on the same line. */}
          {typeof cell.value === 'number' && !cell.count ? (
            <PdfAmount amount={cell.value} decimals={decimals} size={size} color={cell.color} containerStyle={onLine(19, size, NUM)} />
          ) : typeof cell.value === 'number' || isNumeric(String(cell.value)) ? (
            <Text style={{ fontFamily: NUM, fontSize: 14, fontWeight: 'bold', color: cell.color || INK.text, ...onLine(19, 14, NUM) }}>{String(cell.value)}</Text>
          ) : (
            <Text style={{ fontFamily: FF, fontSize: 11.5, fontWeight: 'bold', color: cell.color || INK.text, textAlign: 'right', lineHeight: 1.3, ...onLine(19, 11.5) }}>{ar(String(cell.value))}</Text>
          )}
          {cell.hint ? <Text style={s.keyHint}>{ar(cell.hint)}</Text> : null}
        </View>
      ))}
    </View>
  );
};

/** Section heading over a full-width hairline, marked with a short navy bar; an optional note sits on the far side. It is also an entry in the PDF's outline. */
export const PdfSectionHeading = ({ s, children, hint }: { s: any; children: string; hint?: string }) => {
  const lb = useLabel();
  return (
    <View style={{ marginTop: 17, marginBottom: 8 }} minPresenceAhead={PDF_PAGINATION.section + PDF_PAGINATION.minRowHeight} bookmark={children}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', minHeight: 20, borderBottomWidth: 0.6, borderBottomColor: INK.border }}>
        <Text style={{ fontSize: 7.8, color: INK.faint, ...onLine(12, 7.8) }}>{hint ? ar(hint) : ''}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
          <Text style={[s.sectionTitle, onLine(12, 11.5)]}>{ar(lb(children))}</Text>
          <View style={{ width: 3.5, height: 12, marginTop: 2.5, backgroundColor: INK.text, marginLeft: 7 }} />
        </View>
      </View>
    </View>
  );
};

/**
 * Share of the whole as quiet horizontal bars: where the money went (categories) or how it came in (methods).
 * Rows are sorted largest first by the caller. Shares are of the rows shown, and the labels add up to 100.
 */
export const PdfBreakdown = ({ rows, color = INK.text }: { rows: { label: string; amount: number }[]; color?: string; /** @deprecated shares are of the rows shown. */ total?: number }) => {
  const decimals = decimalsFor(rows.map((r) => r.amount));
  const whole = rows.reduce((sum, r) => sum + (Number.isFinite(r.amount) && r.amount > 0 ? r.amount : 0), 0);
  const shares = shareOfTotal(rows.map((r) => r.amount));
  return (
    <View style={{ gap: 2 }}>
      {rows.map((row, i) => {
        const exact = whole > 0 ? Math.max(0, row.amount) / whole : 0;
        return (
          <View key={row.label} wrap={false} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
            <View style={{ width: 64 }}>
              <PdfAmount amount={row.amount} decimals={decimals} bare bold={false} size={8.6} containerStyle={onLine(9, 8.6, NUM)} />
            </View>
            <Text style={{ width: 28, fontFamily: NUM, fontSize: 7.8, color: INK.muted, textAlign: 'left', ...onLine(9, 7.8, NUM) }}>{percentLabel(shares[i], exact * 100)}</Text>
            <View style={{ flex: 1, height: 5, marginTop: 3.6, backgroundColor: INK.hair, flexDirection: 'row-reverse' }}>
              <View style={{ width: `${Math.max(exact * 100, exact > 0 ? 1.5 : 0)}%`, height: 5, backgroundColor: color, borderTopLeftRadius: 2, borderBottomLeftRadius: 2 }} />
            </View>
            <Text style={{ width: 120, fontSize: 8.8, color: INK.text, textAlign: 'right', ...onLine(9, 8.8) }}>{ar(row.label)}</Text>
          </View>
        );
      })}
    </View>
  );
};

const DoubleRule = () => (
  <View>
    <View style={{ borderTopWidth: 0.7, borderTopColor: INK.text }} />
    <View style={{ marginTop: 1.6, borderTopWidth: 0.7, borderTopColor: INK.text }} />
  </View>
);

/**
 * An account in ledger form: lines with a sign (+ −) and a final figure under a double rule (=).
 * No fills, no boxes; the lines share one number of decimals.
 */
export const PdfStatement = ({
  lines,
  net,
}: {
  lines: { label: string; note?: string; sign?: string; amount: number; color?: string }[];
  net: { label: string; amount: number; color?: string };
}) => {
  const lb = useLabel();
  const decimals = decimalsFor([...lines.map((l) => l.amount), net.amount]);
  return (
    <View wrap={false} style={{ marginBottom: 8 }}>
      {lines.map((line) => (
        <View key={line.label} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', paddingTop: 1, paddingBottom: 5, borderBottomWidth: 0.6, borderBottomColor: INK.hair }}>
          <PdfAmount amount={line.amount} decimals={decimals} size={10} color={line.color} bold={false} containerStyle={onLine(14, 10, NUM)} />
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
            <View style={{ alignItems: 'flex-end', ...onLine(14, 9.6) }}>
              <Text style={{ fontSize: 9.6, color: INK.text, textAlign: 'right' }}>{ar(lb(line.label))}</Text>
              {line.note ? <Text style={{ fontSize: 7.6, color: INK.faint, textAlign: 'right', marginTop: 1 }}>{ar(line.note)}</Text> : null}
            </View>
            <Text style={{ width: 10, fontFamily: NUM, fontSize: 10.5, color: INK.faint, textAlign: 'center', ...onLine(14, 10.5, NUM) }}>{line.sign ?? ''}</Text>
          </View>
        </View>
      ))}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', minHeight: 32 }}>
        <PdfAmount amount={net.amount} decimals={decimals} size={15} color={net.color} containerStyle={onLine(21, 15, NUM)} />
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
          <Text style={{ fontSize: 11, fontWeight: 'bold', color: INK.text, textAlign: 'right', ...onLine(21, 11) }}>{ar(lb(net.label))}</Text>
          <Text style={{ width: 10, fontFamily: NUM, fontSize: 11, color: INK.faint, textAlign: 'center', ...onLine(21, 11, NUM) }}>=</Text>
        </View>
      </View>
      <DoubleRule />
    </View>
  );
};

/**
 * The foot of an invoice in ledger form: subtotal and tax when there is tax, the total, and once something was paid,
 * the paid amount and what is left. The last figure stands under a double rule.
 */
export const PdfTotalsBlock = ({
  s,
  subtotal,
  taxAmount = 0,
  taxRate,
  total,
  settlement,
}: {
  s: any;
  subtotal: number;
  taxAmount?: number;
  taxRate?: number;
  total: number;
  settlement?: { paid: number; remaining: number };
}) => {
  const lb = useLabel();
  const both = useBilingual();
  const decimals = decimalsFor([subtotal, taxAmount, total, settlement?.paid ?? 0, settlement?.remaining ?? 0]);
  const lines = [
    ...(taxAmount > 0
      ? [
          { label: lb('المجموع الفرعي'), amount: subtotal },
          { label: taxRate ? `${lb('الضريبة')} (${taxRate}%)` : lb('الضريبة'), amount: taxAmount },
        ]
      : []),
    ...(settlement ? [{ label: lb('إجمالي الفاتورة'), amount: total, bold: true }, { label: lb('المدفوع'), amount: -settlement.paid, color: INK.success }] : []),
  ];
  const grand = settlement
    ? { label: settlement.remaining > 0 ? 'المتبقي على الفاتورة' : 'الفاتورة مسددة بالكامل', amount: settlement.remaining, color: settlement.remaining > 0 ? INK.danger : INK.success }
    : { label: 'الإجمالي المستحق', amount: total };
  return (
    <View style={[s.totalsBox, both ? { width: 280 } : null]} wrap={false}>
      {lines.map((line) => (
        <View key={line.label} style={s.totalLine}>
          <PdfAmount amount={line.amount} decimals={decimals} bold={!!line.bold} size={9.8} color={line.color} containerStyle={onLine(14, 9.8, NUM)} />
          <Text style={[s.totalLabel, line.bold ? { fontWeight: 'bold', color: INK.text } : null]}>{ar(line.label)}</Text>
        </View>
      ))}
      <View style={[s.grandLine, lines.length === 0 ? { borderTopWidth: 0, marginTop: 0 } : null]}>
        <PdfAmount amount={grand.amount} decimals={decimals} size={14.5} color={grand.color} containerStyle={onLine(20, 14.5, NUM)} />
        <Text style={s.grandLbl}>{ar(lb(grand.label))}</Text>
      </View>
      <DoubleRule />
    </View>
  );
};

/** An amount in words under its label, in one language or two. */
export const PdfInWords = ({ words, wordsEn, ruled = true }: { words: string; wordsEn?: string; ruled?: boolean }) => {
  const lb = useLabel();
  return (
    <View style={ruled ? { paddingTop: 7, paddingBottom: 6, borderBottomWidth: 0.6, borderBottomColor: INK.border } : {}} wrap={false}>
      <Text style={{ fontSize: 7.8, color: INK.faint, textAlign: 'right', marginBottom: 3, fontFamily: FF }}>{ar(lb('المبلغ كتابةً'))}</Text>
      <Text style={{ fontSize: 12, fontWeight: 'bold', color: INK.text, textAlign: 'right', lineHeight: 1.6, fontFamily: FF }}>{ar(words)}</Text>
      {wordsEn ? <Text style={{ marginTop: 2, fontSize: 10, color: INK.muted, textAlign: 'right', lineHeight: 1.5, fontFamily: FF }}>{wordsEn}</Text> : null}
    </View>
  );
};

/** A signature line: the role under a ruled space, the name beneath when known, and an optional seal pressed over the line. */
export const PdfSignature = ({ role, name, stamp, height = 46 }: { role: string; name?: string; stamp?: React.ReactNode; height?: number }) => {
  const lb = useLabel();
  return (
    <View style={{ flex: 1, alignItems: 'center' }} wrap={false}>
      <View style={{ width: '88%', height, borderBottomWidth: 0.8, borderBottomColor: INK.text, alignItems: 'center', justifyContent: 'flex-end' }}>
        {stamp ? <View style={{ marginBottom: 3 }}>{stamp}</View> : null}
      </View>
      <Text style={{ marginTop: 6, fontSize: 9, fontWeight: 'bold', color: INK.text, fontFamily: FF }}>{ar(lb(role))}</Text>
      {name ? <Text style={{ marginTop: 2, fontSize: 8.4, color: INK.muted, fontFamily: FF, textAlign: 'center' }}>{ar(name)}</Text> : null}
    </View>
  );
};

export type PdfSigner = { role: string; name?: string; stamp?: React.ReactNode };

/**
 * The end of a document: the signature lines side by side on one level, the QR code that checks it when it has one,
 * and one line of small print. Kept whole, so a signature never stands on a page away from its line.
 */
export const PdfClosing = ({ signers, qr, note, top = 20 }: { signers: PdfSigner[]; qr?: { value: string; docRef: string }; note?: string; top?: number }) => {
  const both = useBilingual();
  const height = qr || signers.some((x) => x.stamp) ? 74 : 42;
  return (
    <View wrap={false} style={{ marginTop: top }}>
      <View style={{ flexDirection: 'row-reverse', alignItems: 'flex-start', gap: 18 }}>
        {signers.map((signer) => (
          <PdfSignature key={signer.role} {...signer} height={height} />
        ))}
        {qr ? (
          <View style={{ alignItems: 'center', width: 88 }}>
            <PdfQr value={qr.value} size={76} />
            <Text style={{ fontFamily: NUM, fontSize: 6.6, color: INK.faint, textAlign: 'center' }}>{qr.docRef}</Text>
          </View>
        ) : null}
      </View>
      {note ? <Text style={{ marginTop: 9, fontSize: 7.6, lineHeight: 1.6, color: INK.faint, textAlign: 'center', fontFamily: FF }}>{ar(note)}</Text> : null}
      {note && both && EN[note] ? <Text style={{ fontSize: 7.4, lineHeight: 1.6, color: INK.faint, textAlign: 'center', fontFamily: FF }}>{EN[note]}</Text> : null}
    </View>
  );
};

/** What a statement drawn from the records says about itself: it holds what was recorded up to the day it was issued. */
const AS_RECORDED = 'هذا الكشف مستخرج من سجلات الشركة كما هي في تاريخ إصداره.';

/** The closing of a statement or a report: who issued it and who approves it, or the signers given. */
export const PdfStatementClosing = ({ signers, note = AS_RECORDED }: { signers?: PdfSigner[]; note?: string }) => {
  const issuer = usePdfIssuer();
  return <PdfClosing signers={signers ?? [{ role: 'أصدره', name: issuer }, { role: 'اعتماد الإدارة' }]} note={note} />;
};

/**
 * The company's electronic seal: two thin rings round the company name, "approved electronically", the document's
 * reference and its date. Drawn with views (no image), slightly tilted like a pressed stamp, in the brand ink.
 */
export const PdfSeal = ({ B, docRef, date, size = 66 }: { B: PdfBrandSnapshot; docRef: string; date?: string; size?: number }) => {
  const color = B.palette.primary || INK.text;
  const ring = (inset: number, width: number) => ({
    position: 'absolute' as const,
    top: inset,
    left: inset,
    right: inset,
    bottom: inset,
    borderRadius: size,
    borderWidth: width,
    borderColor: color,
  });
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center', transform: 'rotate(-8deg)', opacity: 0.88 }} wrap={false}>
      <View style={ring(0, 1.3)} />
      <View style={ring(4, 0.5)} />
      <Text style={{ fontFamily: PDF_FONT_FAMILY, fontWeight: 'bold', fontSize: 8.6, color, textAlign: 'center' }}>{ar(B.name)}</Text>
      <Text style={{ marginTop: 2, fontFamily: PDF_FONT_FAMILY, fontSize: 6.2, color, textAlign: 'center' }}>{ar('معتمد إلكترونياً')}</Text>
      <View style={{ width: size * 0.5, borderTopWidth: 0.5, borderTopColor: color, marginVertical: 3 }} />
      {/* A long reference is set smaller, so it stays inside the ring. */}
      <Text style={{ fontFamily: PDF_NUM_FONT, fontSize: Math.min(5.6, (size * 0.73) / (docRef.length * 0.65)), color, textAlign: 'center' }}>{docRef}</Text>
      {date ? <Text style={{ marginTop: -2, fontFamily: PDF_NUM_FONT, fontSize: 5.6, color, textAlign: 'center' }}>{arDate(date)}</Text> : null}
    </View>
  );
};

/** Notes under a hairline. */
export const PdfNotesBox = ({ s, label = 'ملاحظات', children }: { s: any; label?: string; children: React.ReactNode }) => {
  const lb = useLabel();
  return (
    <View style={s.notesBox} wrap={false}>
      <Text style={s.notesLbl}>{ar(lb(label))}</Text>
      {children}
    </View>
  );
};

/** «١ دفعة، دفعتان، ٣ دفعات، ١١ دفعة»: the Arabic counted noun. */
export function countWord(n: number, forms: { one: string; two: string; few: string; many: string }): string {
  if (n === 1) return forms.one;
  if (n === 2) return forms.two;
  return `${n} ${n >= 3 && n <= 10 ? forms.few : forms.many}`;
}

/** What a viewer shows as the file's title and particulars. `parts` are joined as «كشف المصروفات - المشروع - المرحلة». */
export const pdfInfo = (B: PdfBrandSnapshot, parts: (string | undefined)[], subject?: string) => {
  const title = parts.filter(Boolean).join(' - ');
  return { title, subject: subject ?? title, author: B.fullName, creator: B.fullName, producer: B.fullName, language: 'ar' };
};

export { ar, arDate, getPdfBrand };
