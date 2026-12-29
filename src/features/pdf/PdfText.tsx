// @ts-nocheck
import React from 'react';
import { Text as BaseText } from '@react-pdf/renderer';
import { isArabic } from './arabicPDF';

const plain = (children: React.ReactNode): string =>
  Array.isArray(children) ? children.map(plain).join('') : typeof children === 'string' || typeof children === 'number' ? String(children) : '';

/** Without its own alignment a line starts at the left of its box, as any other text does; the engine would move it right. */
const RTL = { direction: 'rtl', textAlign: 'left' } as const;

/**
 * Text for every document: a line that holds Arabic is laid out right to left, so figures, references and full stops
 * inside it fall where they are read («فاتورة MK-2026-001», «كشف · Statement»). A line with no Arabic (an amount, a
 * date, a phone) keeps its own left-to-right order. `rtl` settles it for text that is only known while rendering.
 *
 * Direction marks inside the string are not used for this: the document fonts have no glyph for them, so the engine
 * sets the line in a fallback font too, which moves it down and spaces the lines of a paragraph unevenly.
 */
export function Text({ style, children, rtl, ...rest }: any) {
  const right = rtl ?? isArabic(plain(children));
  return (
    <BaseText {...rest} style={right ? [RTL, ...(Array.isArray(style) ? style.flat() : [style])].filter(Boolean) : style}>
      {children}
    </BaseText>
  );
}
