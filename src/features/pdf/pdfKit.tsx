// @ts-nocheck
/**
 * pdfKit — the building blocks of every MAKIN document.
 *
 * The look is a printed ledger, not a dashboard: no boxes, no coloured bars, no repeated card shapes.
 * Structure comes from hairline rules and type alone, and each fact is printed once:
 *  - The letterhead (logo, company line, services, phones) is on the first page only.
 *  - Continuation pages carry a slim running header and a footer with the reference and page number.
 *  - A total is shown in one place, not again under the table.
 * Figures are set in Cairo, whose digits are all the same width, so columns line up.
 */
import React from 'react';
import { Image, Page, StyleSheet, Text, View } from '@react-pdf/renderer';
import './pdfFonts';
import { PDF_FONT_FAMILY, PDF_NUM_FONT } from './pdfFonts';
import { ar, arDate } from './arabicPDF';
import { getPdfBrand, type PdfBrandSnapshot } from './pdfBrand';
import { getPdfCompanyInfo } from './pdfCompanyInfo';
import { usePdfLogoDataUri, usePdfLogoRatio } from './pdf-logo-context';
import { percentLabel, shareOfTotal } from './pdfPercent';
import { EN, useBilingual, useLabel } from './pdfI18n';

export const INK = {
  text: '#1F2633',
  muted: '#5E6472',
  faint: '#8B909B',
  border: '#DAD6CB',
  hair: '#E9E6DE',
  zebra: '#FBFAF7',
  /** Every other table row (a cool tint to sit with the navy header). */
  stripe: '#F3F5F9',
  /** Hairlines and frame inside a table. */
  tableLine: '#D5DAE3',
  panel: '#F6F3EC',
  white: '#FFFFFF',
  gold: '#C9972B',
  success: '#0F766E',
  warning: '#B45309',
  danger: '#B42318',
};

export const PDF_PAGINATION = {
  tableHead: 26,
  totalBar: 30,
  minRowHeight: 26,
  section: 34,
  /** Space kept clear above the fixed footer so flowing content never runs into it. */
  footerReserve: 52,
} as const;

/** Widths the logo is drawn at; the height follows the file's own shape. */
const LETTERHEAD_LOGO_WIDTH = 200;
const RUNNING_LOGO_WIDTH = 84;
const FF = PDF_FONT_FAMILY;
const NUM = PDF_NUM_FONT;

export function makePdfStyles(_B: PdfBrandSnapshot) {
  return StyleSheet.create({
    page: {
      fontFamily: FF,
      fontSize: 9,
      color: INK.text,
      backgroundColor: INK.white,
      paddingTop: 62,
      paddingBottom: PDF_PAGINATION.footerReserve + 8,
      paddingHorizontal: 40,
    },

    /* ── Letterhead (first page only) ── */
    letterhead: { alignItems: 'center', marginTop: -26, marginBottom: 20 },
    lhName: { marginTop: 9, fontSize: 10.5, fontWeight: 'bold', letterSpacing: 2.4, color: INK.text, textAlign: 'center' },
    lhServices: { marginTop: 3, fontSize: 7.8, letterSpacing: 0.7, color: INK.muted, textAlign: 'center' },
    lhPhones: { marginTop: 4, fontFamily: NUM, fontSize: 8.6, fontWeight: 'bold', letterSpacing: 0.6, color: INK.text, textAlign: 'center' },
    lhRule: { marginTop: 11, width: '100%', borderTopWidth: 1.6, borderTopColor: INK.gold },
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
      bottom: 22,
      left: 40,
      right: 40,
      flexDirection: 'row',
      justifyContent: 'space-between',
      paddingTop: 7,
      borderTopWidth: 0.6,
      borderTopColor: INK.border,
    },
    footText: { fontSize: 7.8, color: INK.faint },
    footNum: { fontFamily: NUM, fontSize: 7.6, color: INK.faint },

    /* ── Document title ── */
    docTitleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 16 },
    docTitle: { fontSize: 20, fontWeight: 'bold', color: INK.text, textAlign: 'right', lineHeight: 1.25 },
    docSubtitle: { fontSize: 9.6, color: INK.muted, textAlign: 'right', marginTop: 4 },
    docMeta: { alignItems: 'flex-start', gap: 3 },
    docMetaRow: { flexDirection: 'row', gap: 6 },
    docMetaLabel: { fontSize: 7.8, color: INK.faint, textAlign: 'left' },
    docMetaValue: { fontFamily: NUM, fontSize: 8.4, fontWeight: 'bold', color: INK.text, textAlign: 'left' },

    /* ── Particulars (client, phone, period): plain labelled text, no box ── */
    infoRow: { flexDirection: 'row-reverse', marginBottom: 14, gap: 18 },
    infoCell: { flex: 1, alignItems: 'flex-end' },
    infoLabel: { fontSize: 7.4, color: INK.faint, marginBottom: 3, textAlign: 'right' },
    infoValue: { fontSize: 9.6, fontWeight: 'bold', color: INK.text, textAlign: 'right', lineHeight: 1.35 },
    infoValueNum: { fontFamily: NUM, fontSize: 9.4, fontWeight: 'bold', color: INK.text, textAlign: 'right' },

    /* ── Key figures: one ruled band, figures divided by hairlines ── */
    keyBand: {
      flexDirection: 'row-reverse',
      borderTopWidth: 1.4,
      borderTopColor: INK.gold,
      borderBottomWidth: 0.6,
      borderBottomColor: INK.border,
      marginBottom: 6,
    },
    keyCell: { flex: 1, paddingVertical: 11, paddingHorizontal: 12, alignItems: 'flex-end' },
    keyCellDivider: { borderRightWidth: 0.6, borderRightColor: INK.border },
    keyLabel: { fontSize: 7.8, color: INK.muted, marginBottom: 5, textAlign: 'right' },
    keyHint: { fontSize: 7.4, color: INK.faint, marginTop: 3, textAlign: 'right' },

    /* ── Section heading: bold line over a hairline ── */
    sectionTitle: { fontSize: 11, fontWeight: 'bold', color: INK.text, textAlign: 'right' },
    sectionRule: { width: 26, borderTopWidth: 1, borderTopColor: INK.text, marginTop: 3, alignSelf: 'flex-end' },

    /* ── Totals + notes ── */
    totalsBox: { width: 240, alignSelf: 'flex-start', marginTop: 14 },
    totalLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingVertical: 4 },
    totalLabel: { fontSize: 9.4, color: INK.muted, textAlign: 'right' },
    grandLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingTop: 8, paddingBottom: 6, marginTop: 4, borderTopWidth: 0.9, borderTopColor: INK.text },
    grandLbl: { fontSize: 10.5, fontWeight: 'bold', color: INK.text, textAlign: 'right' },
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

/**
 * An amount, set in Cairo's even-width digits: the whole part in full weight, the thousandths lighter and a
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
    <View wrap={false} style={[{ flexDirection: 'row-reverse', alignItems: 'baseline', justifyContent: align === 'end' ? 'flex-start' : 'flex-end' }, containerStyle]}>
      <Text style={{ fontFamily: NUM, fontSize: size, fontWeight: bold ? 'bold' : 'normal', color: ink }}>
        {`${sign}${int}`}
        {frac ? <Text style={{ fontSize: size * 0.8, fontWeight: 'normal', opacity: 0.6 }}>{`.${frac}`}</Text> : null}
      </Text>
      {bare ? null : (
        <Text style={{ fontFamily: FF, fontSize: size * 0.74, color: light ? 'rgba(255,255,255,0.78)' : INK.faint, marginRight: size * 0.32 }}>{currency}</Text>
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
  children,
}: {
  B?: PdfBrandSnapshot;
  s: any;
  letterhead?: boolean;
  /** What the slim header says (e.g. «كشف المصروفات · مشروع الفيلا»). */
  runningTitle: string;
  docRef?: string;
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
        <Text style={s.footText} render={({ pageNumber, totalPages }) => ar(`صفحة ${pageNumber} من ${totalPages}`)} />
        <Text style={s.footNum}>{docRef ?? ''}</Text>
      </View>
    </Page>
  );
};

/** Title block: the Arabic title (and a line under it) on the start side, reference and date on the other. */
export const PdfDocTitle = ({
  s,
  titleAr,
  subtitle,
  meta,
}: {
  s: any;
  titleAr: string;
  subtitle?: string;
  meta?: { label: string; value: string }[];
  /** @deprecated documents no longer carry an English kicker. */
  titleEn?: string;
}) => {
  const lb = useLabel();
  const both = useBilingual();
  const line = subtitle ?? (both ? EN[titleAr] : undefined);
  return (
    <View style={s.docTitleRow} wrap={false}>
      <View style={s.docMeta}>
        {(meta ?? [{ label: 'تاريخ الإصدار', value: arDate(new Date().toISOString()) }]).map((m) => (
          <View key={m.label} style={s.docMetaRow}>
            <Text style={[s.docMetaValue, /[\u0600-\u06FF]/.test(m.value) ? { fontFamily: FF } : null]}>{/[\u0600-\u06FF]/.test(m.value) ? ar(m.value) : m.value}</Text>
            <Text style={s.docMetaLabel}>{ar(lb(m.label))}</Text>
          </View>
        ))}
      </View>
      <View style={{ flex: 1, alignItems: 'flex-end' }}>
        <Text style={s.docTitle}>{ar(titleAr)}</Text>
        {line ? <Text style={s.docSubtitle}>{ar(line)}</Text> : null}
      </View>
    </View>
  );
};

/** The particulars of a document (client, phone, address, period) as plain labelled text. Empty values are dropped. */
export const PdfInfoCard = ({ s, items }: { s: any; items: { label: string; value?: string | null }[] }) => {
  const lb = useLabel();
  const shown = items.filter((i) => i.value);
  if (shown.length === 0) return null;
  return (
    <View style={s.infoRow} wrap={false}>
      {shown.map((item) => (
        <View key={item.label} style={s.infoCell}>
          <Text style={s.infoLabel}>{ar(lb(item.label))}</Text>
          <Text style={isNumeric(item.value) ? s.infoValueNum : s.infoValue}>{isNumeric(item.value) ? item.value : ar(item.value)}</Text>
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
  const decimals = decimalsFor(cells.filter((c) => typeof c.value === 'number' && !c.count).map((c) => c.value as number));
  return (
    <View style={s.keyBand} wrap={false}>
      {cells.map((cell, i) => (
        <View key={i} style={[s.keyCell, i > 0 ? s.keyCellDivider : null]}>
          <Text style={s.keyLabel}>{ar(lb(cell.label))}</Text>
          {typeof cell.value === 'number' && !cell.count ? (
            <PdfAmount amount={cell.value} decimals={decimals} size={14} color={cell.color} />
          ) : typeof cell.value === 'number' || isNumeric(String(cell.value)) ? (
            <Text style={{ fontFamily: NUM, fontSize: 14, fontWeight: 'bold', color: cell.color || INK.text }}>{String(cell.value)}</Text>
          ) : (
            <Text style={{ fontFamily: FF, fontSize: 11.5, fontWeight: 'bold', color: cell.color || INK.text, textAlign: 'right', lineHeight: 1.3 }}>{ar(String(cell.value))}</Text>
          )}
          {cell.hint ? <Text style={s.keyHint}>{ar(cell.hint)}</Text> : null}
        </View>
      ))}
    </View>
  );
};

/** Section heading over a full-width hairline, marked with a short navy bar; an optional note sits on the far side. */
export const PdfSectionHeading = ({ s, children, hint }: { s: any; children: string; hint?: string }) => {
  const lb = useLabel();
  return (
  <View style={{ marginTop: 18, marginBottom: 8 }} minPresenceAhead={PDF_PAGINATION.section + PDF_PAGINATION.minRowHeight}>
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 6, borderBottomWidth: 0.6, borderBottomColor: INK.border }}>
      <Text style={{ fontSize: 7.8, color: INK.faint }}>{hint ? ar(hint) : ''}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Text style={s.sectionTitle}>{ar(lb(children))}</Text>
        <View style={{ width: 3.5, height: 13, backgroundColor: INK.text, marginLeft: 7 }} />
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
    <View style={{ gap: 7 }}>
      {rows.map((row, i) => {
        const exact = whole > 0 ? Math.max(0, row.amount) / whole : 0;
        return (
          <View key={row.label} wrap={false} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ width: 64 }}>
              <PdfAmount amount={row.amount} decimals={decimals} bare bold={false} size={8.6} />
            </View>
            <Text style={{ width: 28, fontFamily: NUM, fontSize: 7.8, color: INK.muted, textAlign: 'left' }}>{percentLabel(shares[i], exact * 100)}</Text>
            <View style={{ flex: 1, height: 4, backgroundColor: INK.hair, flexDirection: 'row-reverse' }}>
              <View style={{ width: `${Math.max(exact * 100, exact > 0 ? 1.5 : 0)}%`, height: 4, backgroundColor: color }} />
            </View>
            <Text style={{ width: 120, fontSize: 8.8, color: INK.text, textAlign: 'right' }}>{ar(row.label)}</Text>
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
        <View key={line.label} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 7, borderBottomWidth: 0.6, borderBottomColor: INK.hair }}>
          <PdfAmount amount={line.amount} decimals={decimals} size={10} color={line.color} bold={false} />
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={{ fontSize: 9.6, color: INK.text, textAlign: 'right' }}>{ar(lb(line.label))}</Text>
              {line.note ? <Text style={{ fontSize: 7.6, color: INK.faint, textAlign: 'right', marginTop: 1 }}>{ar(line.note)}</Text> : null}
            </View>
            <Text style={{ width: 10, fontFamily: NUM, fontSize: 10.5, color: INK.faint, textAlign: 'center' }}>{line.sign ?? ''}</Text>
          </View>
        </View>
      ))}
      <View style={{ paddingTop: 9, paddingBottom: 7 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <PdfAmount amount={net.amount} decimals={decimals} size={15} color={net.color} />
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
            <Text style={{ fontSize: 11, fontWeight: 'bold', color: INK.text, textAlign: 'right' }}>{ar(lb(net.label))}</Text>
            <Text style={{ width: 10, fontFamily: NUM, fontSize: 11, color: INK.faint, textAlign: 'center' }}>=</Text>
          </View>
        </View>
      </View>
      <DoubleRule />
    </View>
  );
};

/** Subtotal, tax and the grand total, for documents that bill (invoices). */
export const PdfTotalsBlock = ({
  s,
  subtotal,
  taxAmount = 0,
  taxRate,
  total,
  subtotalLabel = 'المجموع الفرعي',
  taxLabel,
  grandLabel = 'الإجمالي المستحق',
}: {
  s: any;
  B?: PdfBrandSnapshot;
  subtotal: number;
  taxAmount?: number;
  taxRate?: number;
  total: number;
  subtotalLabel?: string;
  taxLabel?: string;
  grandLabel?: string;
}) => {
  const lb = useLabel();
  const taxLbl = taxLabel || (taxRate != null ? `ضريبة (${taxRate} بالمئة)` : 'الضريبة');
  const decimals = decimalsFor([subtotal, taxAmount, total]);
  return (
    <View style={s.totalsBox} wrap={false}>
      {taxAmount > 0 ? (
        <>
          <View style={s.totalLine}>
            <PdfAmount amount={subtotal} decimals={decimals} bold={false} size={9.8} />
            <Text style={s.totalLabel}>{ar(lb(subtotalLabel))}</Text>
          </View>
          <View style={s.totalLine}>
            <PdfAmount amount={taxAmount} decimals={decimals} bold={false} size={9.8} />
            <Text style={s.totalLabel}>{ar(lb(taxLbl))}</Text>
          </View>
        </>
      ) : null}
      <View style={s.grandLine}>
        <PdfAmount amount={total} decimals={decimals} size={14.5} />
        <Text style={s.grandLbl}>{ar(lb(grandLabel))}</Text>
      </View>
      <DoubleRule />
    </View>
  );
};

/** Notes under a hairline. */
/** A signature line: the role under a ruled space, the name beneath when known, and an optional seal pressed over the line. */
export const PdfSignature = ({ role, name, stamp }: { role: string; name?: string; stamp?: React.ReactNode }) => {
  const lb = useLabel();
  return (
  <View style={{ flex: 1, alignItems: 'center' }} wrap={false}>
    <View style={{ width: '82%', height: stamp ? 70 : 44, borderBottomWidth: 0.8, borderBottomColor: INK.text, alignItems: 'center', justifyContent: 'flex-end' }}>
      {stamp ? <View style={{ marginBottom: 3 }}>{stamp}</View> : null}
    </View>
    <Text style={{ marginTop: 6, fontSize: 9, fontWeight: 'bold', color: INK.text, fontFamily: PDF_FONT_FAMILY }}>{ar(lb(role))}</Text>
    {name ? <Text style={{ marginTop: 2, fontSize: 8.4, color: INK.muted, fontFamily: PDF_FONT_FAMILY }}>{ar(name)}</Text> : null}
  </View>
  );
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
      <Text style={{ fontFamily: PDF_NUM_FONT, fontSize: 5.6, color, textAlign: 'center' }}>{docRef}</Text>
      {date ? <Text style={{ marginTop: 1, fontFamily: PDF_NUM_FONT, fontSize: 5.6, color, textAlign: 'center' }}>{date}</Text> : null}
    </View>
  );
};

export const PdfNotesBox = ({ s, label = 'ملاحظات', children }: { s: any; label?: string; children: React.ReactNode }) => (
  <View style={s.notesBox} wrap={false}>
    <Text style={s.notesLbl}>{ar(label)}</Text>
    {children}
  </View>
);

/** «١ دفعة، دفعتان، ٣ دفعات، ١١ دفعة»: the Arabic counted noun. */
export function countWord(n: number, forms: { one: string; two: string; few: string; many: string }): string {
  if (n === 1) return forms.one;
  if (n === 2) return forms.two;
  return `${n} ${n >= 3 && n <= 10 ? forms.few : forms.many}`;
}

export { ar, arDate, getPdfBrand };
