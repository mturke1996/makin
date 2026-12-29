// @ts-nocheck
/**
 * PdfTable — a clear, printable ledger table.
 *
 * - Header: white bold words on the brand navy, so it is unmistakable on paper and on screen.
 * - Rows: alternating tints, hairline separators and a light frame on both sides, so the eye can follow a row
 *   across the page. Amounts are set in even-width digits, right-aligned, with one number of
 *   decimals per column so the decimal points line up; the currency is named once per page, in the footer.
 * - The first line of every cell in a row stands on one line of letters, whatever its font.
 * - Columns are given in reading order (first = rightmost); money ends up on the physical left.
 * - A cell of kind `stack` carries a title and a muted second line, so a category or a worker
 *   sits under the description instead of taking a column of its own.
 * - A list of records passes `footer`, so its total stands under the last row where the reader looks for it.
 */
import { useLabel } from './pdfI18n';
import React from 'react';
import { View } from '@react-pdf/renderer';
import { Text } from './PdfText';
import { ar } from './arabicPDF';
import { PDF_FONT_FAMILY, PDF_NUM_FONT } from './pdfFonts';
import { INK, PDF_PAGINATION, PdfAmount, PdfSectionHeading, TRACK, decimalsFor, onLine } from './pdfKit';

export type PdfColKind = 'text' | 'num' | 'money' | 'date' | 'multiline' | 'stack' | 'meter';

export type PdfColumn = {
  key: string;
  label: string;
  flex: number;
  kind?: PdfColKind;
  /** Full weight for the figure or title that matters most in the row (the amount, the balance). */
  bold?: boolean;
};

export type PdfStack = { t: string; s?: string };
/** A percentage with a small bar under it. The state is always also written in the row, so the colour is never the only sign. */
export type PdfMeterValue = { label: string; ratio: number | null; state: keyof typeof TRACK };

const FF = PDF_FONT_FAMILY;
const NUM = PDF_NUM_FONT;
/** Room a heading needs under it before it may stay at the foot of a page: the column header and two rows. */
const HEAD_AND_TWO_ROWS = PDF_PAGINATION.tableHead + 2 * 44;
/** Padding of a cell, and of a row on each side (its frame included), the same in the header, the rows and the total. */
const CELL = 5;
const SIDE = 6.6;
/** Where the first line of letters stands inside a row. */
const LINE = 13;
const METER_INK = { ok: INK.success, near: INK.warning, over: INK.danger, none: INK.faint };

/** Render columns reversed so money ends up on the physical left. */
const visualCols = (columns: PdfColumn[]) => [...columns].reverse();

const alignOf = (kind: PdfColKind = 'text') => (kind === 'num' || kind === 'date' || kind === 'meter' ? 'center' : 'right');

export function PdfTh({ flex, kind = 'text', children }: { flex: number; kind?: PdfColKind; children: string }) {
  const lb = useLabel();
  return (
    <Text style={{ flex, color: INK.white, fontSize: 8.4, fontWeight: 'bold', textAlign: alignOf(kind), lineHeight: 1.35, fontFamily: FF, paddingHorizontal: CELL }}>
      {ar(lb(children))}
    </Text>
  );
}

function PdfTd({ flex, kind = 'text', color, bold, children }: { flex: number; kind?: PdfColKind; color?: string; bold?: boolean; children: any }) {
  if (kind === 'stack') {
    const v: PdfStack = typeof children === 'object' && children ? children : { t: String(children ?? '') };
    return (
      <View style={{ flex, alignItems: 'flex-end', paddingHorizontal: CELL, ...onLine(LINE, 9) }}>
        <Text style={{ fontSize: 9, fontWeight: bold ? 'bold' : 'normal', color: color || INK.text, textAlign: 'right', lineHeight: 1.45, fontFamily: FF }}>{ar(v.t)}</Text>
        {v.s ? <Text style={{ fontSize: 7.6, color: INK.faint, textAlign: 'right', lineHeight: 1.5, marginTop: 1, fontFamily: FF }}>{ar(v.s)}</Text> : null}
      </View>
    );
  }
  if (kind === 'meter') {
    const v = children as PdfMeterValue;
    return (
      <View style={{ flex, alignItems: 'center', paddingHorizontal: CELL }}>
        <Text style={{ fontFamily: NUM, fontSize: 8.6, color: v.ratio == null ? INK.faint : INK.text, ...onLine(LINE, 8.6, NUM) }}>{v.label}</Text>
        {v.ratio == null ? null : (
          <View style={{ width: 40, height: 3, marginTop: -0.5, backgroundColor: TRACK[v.state], flexDirection: 'row-reverse' }}>
            <View style={{ width: `${Math.min(100, Math.max(0, v.ratio * 100))}%`, height: 3, backgroundColor: METER_INK[v.state] }} />
          </View>
        )}
      </View>
    );
  }
  const raw = String(children ?? '');
  const isMulti = kind === 'multiline';
  const figures = kind === 'num' || kind === 'date';
  const size = figures ? 8.6 : isMulti ? 8.3 : 9;
  return (
    <Text
      style={{
        flex,
        ...onLine(LINE, size, figures ? NUM : FF),
        fontFamily: figures ? NUM : FF,
        fontSize: size,
        fontWeight: bold ? 'bold' : 'normal',
        color: color || (raw === '—' || raw === '-' ? INK.faint : INK.text),
        textAlign: alignOf(kind),
        lineHeight: isMulti ? 1.6 : 1.45,
        paddingHorizontal: CELL,
      }}
    >
      {figures ? raw : raw === '—' ? raw : ar(raw)}
    </Text>
  );
}

function PdfTdMoney({ flex, amount, decimals, color, bold }: { flex: number; amount: number; decimals: number; color?: string; bold?: boolean }) {
  return (
    <View style={{ flex, paddingHorizontal: CELL }}>
      <PdfAmount amount={amount} decimals={decimals} bare size={9.2} bold={!!bold} color={color} containerStyle={onLine(LINE, 9.2, NUM)} />
    </View>
  );
}

const headRow = {
  flexDirection: 'row',
  paddingTop: 8.5,
  paddingBottom: 5.5,
  paddingHorizontal: SIDE,
  alignItems: 'center',
  backgroundColor: INK.text,
};

/** A body row: tinted on every other line, ruled below, and framed on both sides so the table reads as one block. */
const bodyRow = (index: number, last: boolean, total: boolean) => ({
  flexDirection: 'row',
  paddingTop: 4,
  paddingBottom: 7,
  paddingHorizontal: 6,
  alignItems: 'flex-start',
  backgroundColor: index % 2 === 1 ? INK.stripe : INK.white,
  borderLeftWidth: 0.6,
  borderLeftColor: INK.tableLine,
  borderRightWidth: 0.6,
  borderRightColor: INK.tableLine,
  // Above a total, the total's own rule closes the rows.
  borderBottomWidth: last ? (total ? 0 : 0.9) : 0.5,
  borderBottomColor: last ? INK.text : INK.tableLine,
});

const numberOf = (val: any) => (typeof val === 'number' ? val : parseFloat(String(val).replace(/,/g, '')));

export function PdfTable({
  s,
  heading,
  lead,
  intro,
  hint,
  columns,
  rows,
  emptyMessage = 'لا توجد بيانات',
  footer,
  closing,
  moneyColor,
  repeatHeader,
}: {
  /** With `heading`: the section title printed above the table and kept together with it. */
  s?: any;
  heading?: string;
  /** Printed above the heading and never parted from the first row (the title band of a longer section). */
  lead?: React.ReactNode;
  /** Printed between the heading and the table (figures that belong to it), and kept with both. */
  intro?: React.ReactNode;
  hint?: string;
  columns: PdfColumn[];
  rows: Record<string, string | number | PdfStack | PdfMeterValue>[];
  emptyMessage?: string;
  /** The total under the last row, one figure per money column. */
  footer?: { label: string; values: Record<string, number>; colors?: Record<string, string> };
  /** The end of the document (signatures), kept with the last row and the total so that it never stands alone on a page. */
  closing?: React.ReactNode;
  moneyColor?: string;
  /** Repeat the column header on every page the table runs onto (default: any table long enough to be split). */
  repeatHeader?: boolean;
  /** @deprecated the header is always ink on white. */
  primary?: string;
}) {
  const lb = useLabel();
  const cols = visualCols(columns);
  const firstMoney = columns.findIndex((c) => c.kind === 'money');
  const labelCols = firstMoney < 0 ? columns.length : firstMoney;
  // One number of decimals per money column (none for whole dinars, else three), so the points line up.
  const decimals = Object.fromEntries(
    columns
      .filter((c) => c.kind === 'money')
      .map((c) => [c.key, decimalsFor([...rows.map((r) => numberOf(r[c.key])), footer?.values?.[c.key] ?? 0].filter(Number.isFinite))]),
  );
  // A short table is kept whole with its header and heading (never a header alone at the foot of a page).
  // Any other may run onto a new page, so it repeats its header there.
  const whole = rows.length <= 4;
  const repeat = repeatHeader ?? !whole;
  const renderRow = (row, i) => (
    <View key={i} style={bodyRow(i, i === rows.length - 1, !!footer)} wrap={false}>
      {cols.map((c) => {
        const kind = c.kind ?? 'text';
        const val = row[c.key] ?? '';
        if (kind === 'money') {
          const n = numberOf(val);
          // A figure below zero (an overspent budget, a shortfall) is red unless the table sets its own colour.
          return <PdfTdMoney key={c.key} flex={c.flex} amount={Number.isFinite(n) ? n : 0} decimals={decimals[c.key]} color={moneyColor ?? (n < 0 ? INK.danger : undefined)} bold={c.bold} />;
        }
        return <PdfTd key={c.key} flex={c.flex} kind={kind} bold={c.bold}>{val}</PdfTd>;
      })}
    </View>
  );
  const head = (
    <View style={headRow} fixed={repeat || undefined}>
      {cols.map((c) => (
        <PdfTh key={c.key} flex={c.flex} kind={c.kind}>{c.label}</PdfTh>
      ))}
    </View>
  );
  const opening = (
    <>
      {lead}
      {heading ? <PdfSectionHeading s={s} hint={hint}>{heading}</PdfSectionHeading> : null}
      {intro}
    </>
  );
  const total = footer ? (
    <View style={{ flexDirection: 'row', paddingTop: 5, paddingBottom: 8, paddingHorizontal: SIDE, backgroundColor: INK.panel, borderTopWidth: 1, borderTopColor: INK.text, borderBottomWidth: 1, borderBottomColor: INK.text, alignItems: 'flex-start' }}>
      {/* The same cells as a row, so a total stands exactly under its column; the label takes the columns before the first figure,
          and their padding with them, or the widths would be shared out differently. */}
      {cols.slice(0, cols.length - labelCols).map((c) =>
        c.kind === 'money' && footer.values[c.key] != null ? (
          <PdfTdMoney key={c.key} flex={c.flex} amount={footer.values[c.key]} decimals={decimals[c.key]} color={footer.colors?.[c.key] ?? (footer.values[c.key] < 0 ? INK.danger : undefined)} bold />
        ) : (
          <View key={c.key} style={{ flex: c.flex, paddingHorizontal: CELL }} />
        ),
      )}
      <Text style={{ flex: columns.slice(0, labelCols).reduce((sum, c) => sum + c.flex, 0) || 1, ...onLine(LINE, 9.4), fontSize: 9.4, fontWeight: 'bold', color: INK.text, textAlign: 'right', fontFamily: FF, paddingRight: CELL, paddingLeft: CELL * (2 * Math.max(labelCols, 1) - 1) }}>{ar(lb(footer.label))}</Text>
    </View>
  ) : null;
  const last = rows.length - 1;
  const body = (
    <>
      {head}
      {rows.length === 0 ? (
        <Text style={{ fontSize: 9, color: INK.muted, textAlign: 'center', paddingVertical: 16, fontFamily: FF, borderWidth: 0.6, borderColor: INK.border, borderTopWidth: 0 }}>{ar(emptyMessage)}</Text>
      ) : (
        rows.slice(0, last).map(renderRow)
      )}
      {/* The total never stands on a page without a row above it. */}
      <View wrap={false}>
        {rows.length > 0 ? renderRow(rows[last], last) : null}
        {total}
        {closing}
      </View>
    </>
  );
  if (whole) {
    return (
      <View style={{ marginBottom: 4 }} wrap={false}>
        {opening}
        {body}
      </View>
    );
  }
  // The heading is a sibling of the table, not its first child: the engine moves a block to the next page to keep what
  // follows it only when something stands before that block among its own siblings.
  return (
    <>
      <View wrap={false} minPresenceAhead={HEAD_AND_TWO_ROWS}>
        {opening}
      </View>
      <View style={{ marginBottom: 4 }}>{body}</View>
    </>
  );
}
