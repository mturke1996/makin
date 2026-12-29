// @ts-nocheck
import React from 'react';
import { View } from '@react-pdf/renderer';
import { Text } from './PdfText';
import { axisTicks, type MonthlyFlow } from '../../core/finance/monthlyFlow';
import { ar } from './arabicPDF';
import { PDF_FONT_FAMILY, PDF_NUM_FONT } from './pdfFonts';
import { INK, TRACK, onLine } from './pdfKit';
import { useLabel } from './pdfI18n';

const FF = PDF_FONT_FAMILY;
const NUM = PDF_NUM_FONT;

/**
 * Collected and spent as chart colours. They keep the meaning of the green and red used for the same two figures in
 * the account, a step stronger, and were checked to stay apart for colour-blind readers and on white paper.
 */
const FLOW = { collected: '#00897B', spent: '#B8501F' } as const;

const PLOT = 104;
/** Room above the highest line for the figure on the tallest column. */
const HEADROOM = 12;
const BAR_MAX = 22;

const grouped = (n: number) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 3 }).format(n);
const monthLabel = (month: string) => `${month.slice(5)}/${month.slice(0, 4)}`;

const Key = ({ color, children }: { color: string; children: string }) => {
  const lb = useLabel();
  return (
    <View style={{ flexDirection: 'row-reverse', alignItems: 'flex-start', gap: 5 }}>
      <View style={{ width: 8, height: 8, marginTop: 2.6, borderRadius: 1.5, backgroundColor: color }} />
      <Text style={{ fontSize: 8.4, color: INK.text, fontFamily: FF, ...onLine(10, 8.4) }}>{ar(lb(children))}</Text>
    </View>
  );
};

/**
 * Collected against spent, month by month: two columns a month on one axis, the first month at the reading start.
 * Every column carries its figure when there is room (six months or fewer); a longer run labels the highest of each.
 */
export const PdfMonthlyFlow = ({ flow }: { flow: MonthlyFlow }) => {
  const { months } = flow;
  const highest = Math.max(...months.map((m) => Math.max(m.collected, m.spent)));
  const ticks = axisTicks(highest);
  const top = ticks[ticks.length - 1];
  const y = (value: number) => (Math.max(0, value) / top) * PLOT;
  const all = months.length <= 6;
  const peak = {
    collected: months.reduce((best, m) => (m.collected > best.collected ? m : best), months[0]).month,
    spent: months.reduce((best, m) => (m.spent > best.spent ? m : best), months[0]).month,
  };

  const column = (m: MonthlyFlow['months'][number], key: 'collected' | 'spent') => {
    const value = m[key];
    const text = grouped(Math.round(value));
    // A long figure grows outward from its column, so the two figures of a month never touch.
    const place = text.length <= 6 ? { left: -4, right: -4, textAlign: 'center' } : key === 'collected' ? { left: 0, right: -20, textAlign: 'left' } : { left: -20, right: 0, textAlign: 'right' };
    return (
      <View style={{ flex: 1, maxWidth: BAR_MAX, height: PLOT + HEADROOM, justifyContent: 'flex-end' }}>
        {value > 0 && (all || peak[key] === m.month) ? (
          <Text style={{ position: 'absolute', bottom: y(value) - 2, fontFamily: NUM, fontSize: 6.6, color: INK.text, ...place }}>{text}</Text>
        ) : null}
        <View style={{ height: value > 0 ? Math.max(1, y(value)) : 0, backgroundColor: FLOW[key], borderTopLeftRadius: 2, borderTopRightRadius: 2 }} />
      </View>
    );
  };

  return (
    <View wrap={false}>
      <View style={{ flexDirection: 'row-reverse', gap: 16, marginBottom: 4 }}>
        <Key color={FLOW.collected}>المحصّل</Key>
        <Key color={FLOW.spent}>المصروف</Key>
      </View>
      <View style={{ flexDirection: 'row-reverse' }}>
        <View style={{ width: 46, height: PLOT + HEADROOM }}>
          {ticks.map((tick) => (
            <Text key={tick} style={{ position: 'absolute', right: 0, left: 0, bottom: y(tick) - 6.2, textAlign: 'right', fontFamily: NUM, fontSize: 6.8, color: INK.muted }}>{grouped(tick)}</Text>
          ))}
        </View>
        <View style={{ flex: 1 }}>
          <View style={{ height: PLOT + HEADROOM }}>
            {ticks.map((tick) => (
              <View key={tick} style={{ position: 'absolute', left: 0, right: 0, bottom: y(tick), borderTopWidth: tick === 0 ? 0.8 : 0.5, borderTopColor: tick === 0 ? INK.text : INK.hair }} />
            ))}
            <View style={{ flexDirection: 'row-reverse', height: PLOT + HEADROOM }}>
              {months.map((m) => (
                <View key={m.month} style={{ flex: 1, flexDirection: 'row-reverse', justifyContent: 'center', gap: 2, paddingHorizontal: 3 }}>
                  {column(m, 'collected')}
                  {column(m, 'spent')}
                </View>
              ))}
            </View>
          </View>
          <View style={{ flexDirection: 'row-reverse', marginTop: -1 }}>
            {months.map((m) => (
              <Text key={m.month} style={{ flex: 1, textAlign: 'center', fontFamily: NUM, fontSize: 7, color: INK.muted }}>{monthLabel(m.month)}</Text>
            ))}
          </View>
        </View>
      </View>
      {flow.earlier > 0 ? <Text style={{ fontSize: 7.6, color: INK.faint, textAlign: 'right', marginTop: 2, fontFamily: FF }}>{ar('يعرض الرسم آخر سنة من الحركات، وما قبلها محسوب في ملخص الحساب.')}</Text> : null}
    </View>
  );
};

/** How much of one budget is used, as a full-width bar under the figures that say it. */
export const PdfMeter = ({ ratio, state }: { ratio: number; state: 'ok' | 'near' | 'over' }) => (
  <View style={{ height: 5, marginBottom: 6, backgroundColor: TRACK[state], flexDirection: 'row-reverse' }}>
    <View
      style={{
        width: `${Math.min(100, Math.max(0, ratio * 100))}%`,
        height: 5,
        backgroundColor: state === 'over' ? INK.danger : state === 'near' ? INK.warning : INK.success,
        ...(ratio < 1 ? { borderTopLeftRadius: 2, borderBottomLeftRadius: 2 } : {}),
      }}
    />
  </View>
);
