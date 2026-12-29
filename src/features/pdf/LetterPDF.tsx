// @ts-nocheck
import React from 'react';
import { Document, View } from '@react-pdf/renderer';
import { Text } from './PdfText';
import './pdfFonts';
import { ar, arDate } from './arabicPDF';
import type { Letter, LetterType } from '../../types';
import { getPdfBrand } from './pdfBrand';
import { INK, PdfClosing, PdfDocTitle, PdfNotesBox, PdfPage, PdfSeal, makePdfStyles, pdfInfo } from './pdfKit';

/** Re-export for backwards compatibility with legacy callers. */
export type { Letter as LetterData, LetterType } from '../../types';

const typeLabelsAr: Record<LetterType, string> = {
  official: 'خطاب رسمي',
  offer: 'عرض سعر',
  entitlement: 'مستخلص',
};

interface Props {
  letter: Letter;
}

export const LetterPDF: React.FC<Props> = ({ letter }) => {
  const B = getPdfBrand();
  const s = makePdfStyles(B);
  const body = { fontSize: 11, color: INK.text, lineHeight: 1.95, textAlign: 'right' as const };
  const signer = { role: letter.signerTitle?.trim() || letter.signerName?.trim() || '', name: letter.signerTitle?.trim() ? letter.signerName?.trim() || undefined : undefined };
  const stamped = letter.showStamp !== false;

  return (
    <Document {...pdfInfo(B, [typeLabelsAr[letter.type], letter.refNumber, letter.subject])}>
      <PdfPage B={B} s={s} letterhead runningTitle={`${typeLabelsAr[letter.type]}  ·  ${letter.subject}`} docRef={letter.refNumber} money={false}>
        <PdfDocTitle
          s={s}
          titleAr={typeLabelsAr[letter.type]}
          meta={[{ label: 'الرقم', value: letter.refNumber }, { label: 'التاريخ', value: arDate(letter.date) }]}
        />

        <View style={{ alignItems: 'flex-end', marginBottom: 14 }} wrap={false}>
          <Text style={{ fontSize: 8, color: INK.faint, marginBottom: 3 }}>{ar('إلى السيد / السادة')}</Text>
          <Text style={{ fontSize: 12, fontWeight: 'bold', color: INK.text, textAlign: 'right' }}>{ar(letter.recipientName)}</Text>
          {[letter.recipientTitle, letter.recipientAddress].filter(Boolean).map((line) => (
            <Text key={line} style={{ fontSize: 9, color: INK.muted, textAlign: 'right', marginTop: 2 }}>{ar(line)}</Text>
          ))}
          {letter.recipientPhone ? <Text style={{ fontSize: 9, color: INK.muted, marginTop: 2 }}>{letter.recipientPhone}</Text> : null}
        </View>

        <View style={{ alignItems: 'flex-end', marginBottom: 16 }} wrap={false}>
          <Text style={{ fontSize: 12.4, fontWeight: 'bold', color: INK.text, textAlign: 'right' }}>{ar(`الموضوع: ${letter.subject}`)}</Text>
          <View style={s.sectionRule} />
        </View>

        {letter.greeting.split('\n').map((line, i) => (
          <Text key={`g${i}`} style={{ ...body, fontWeight: 'bold', marginBottom: 4 }}>{ar(line)}</Text>
        ))}

        <View style={{ marginTop: 4 }}>
          {letter.bodyParagraphs.map((para, i) => (
            <Text key={i} style={{ ...body, marginBottom: 8 }}>{ar(para)}</Text>
          ))}
        </View>

        {letter.notes ? (
          <PdfNotesBox s={s}>
            <Text style={s.notesTxt}>{ar(letter.notes)}</Text>
          </PdfNotesBox>
        ) : null}

        <View style={{ marginTop: 18 }} wrap={false}>
          {letter.closing.split('\n').map((line, i) => (
            <Text key={`c${i}`} style={i === 0 ? body : { ...body, fontWeight: 'bold' }}>{ar(line)}</Text>
          ))}
          {/* The signature stands at the end side of the page, as on a letter written by hand. */}
          {signer.role || stamped ? (
            <View style={{ width: 230, alignSelf: 'flex-start' }}>
              <PdfClosing top={10} signers={[{ ...signer, stamp: stamped ? <PdfSeal B={B} docRef={letter.refNumber} date={letter.date} /> : undefined }]} />
            </View>
          ) : null}
        </View>
      </PdfPage>
    </Document>
  );
};
