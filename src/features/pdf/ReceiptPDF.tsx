// @ts-nocheck
import React from 'react';
import { Document, View } from '@react-pdf/renderer';
import { Text } from './PdfText';
import './pdfFonts';
import type { ReceiptData } from '../../core/finance/receipt';
import { ar, arDate } from './arabicPDF';
import { getPdfBrand } from './pdfBrand';
import { PDF_FONT_FAMILY } from './pdfFonts';
import { INK, PdfClosing, PdfDocTitle, PdfInWords, PdfInfoCard, PdfPage, PdfSeal, PdfStatement, PdfSummaryStrip, makePdfStyles, pdfInfo } from './pdfKit';
import { bilingualLabel, useBilingual } from './pdfI18n';
import { amountInWordsEn } from '../../core/finance/amountInWordsEn';

const FF = PDF_FONT_FAMILY;

/**
 * The receipt for a payment: who paid, how much (in figures and in words), for what, what is left on the
 * invoice, two signatures and a QR code that carries the number, amount and date for checking.
 */
export const ReceiptPDF: React.FC<{ receipt: ReceiptData }> = ({ receipt }) => {
  const B = getPdfBrand();
  const s = makePdfStyles(B);
  const { invoice } = receipt;
  const both = useBilingual();
  return (
    <Document {...pdfInfo(B, ['إيصال استلام', receipt.number, receipt.clientName])}>
      <PdfPage B={B} s={s} letterhead runningTitle={`إيصال استلام ${receipt.number}  ·  ${receipt.clientName}`} docRef={receipt.number}>
        <PdfDocTitle
          s={s}
          titleAr="إيصال استلام"
          meta={[
            { label: 'رقم الإيصال', value: receipt.number },
            { label: 'تاريخ الاستلام', value: arDate(receipt.date) },
          ]}
        />

        <PdfInfoCard
          s={s}
          items={[
            { label: 'استلمنا من السيد / السادة', value: receipt.clientName },
            { label: 'الهاتف', value: receipt.clientPhone },
            { label: 'طريقة الدفع', value: bilingualLabel(receipt.method, both) },
            { label: 'المرحلة', value: receipt.phaseName },
            { label: 'عن', value: invoice ? `فاتورة ${invoice.number}` : receipt.notes ? undefined : bilingualLabel('دفعة على الحساب', both) },
          ]}
        />

        <PdfSummaryStrip s={s} cells={[{ label: 'المبلغ المستلم', value: receipt.amount, color: INK.success }]} />

        <PdfInWords words={receipt.amountWords} wordsEn={both ? amountInWordsEn(receipt.amount) : undefined} />

        {receipt.notes ? (
          <View style={{ marginTop: 9 }} wrap={false}>
            <Text style={{ fontSize: 7.8, color: INK.faint, textAlign: 'right', marginBottom: 3, fontFamily: FF }}>{ar(bilingualLabel('ملاحظات', both))}</Text>
            <Text style={{ fontSize: 9.6, color: INK.text, textAlign: 'right', lineHeight: 1.7, fontFamily: FF }}>{ar(receipt.notes)}</Text>
          </View>
        ) : null}

        {invoice ? (
          <View style={{ marginTop: 10 }}>
            <PdfStatement
              lines={[
                { label: `إجمالي الفاتورة ${invoice.number}`, amount: invoice.total },
                { label: 'المسدد قبل هذه الدفعة', sign: '−', amount: Math.max(0, invoice.paidThrough - receipt.amount) },
                { label: 'هذه الدفعة', sign: '−', amount: receipt.amount, color: INK.success },
              ]}
              net={{ label: invoice.remaining > 0 ? 'المتبقي على الفاتورة' : 'الفاتورة مسددة بالكامل', amount: invoice.remaining, color: invoice.remaining > 0 ? INK.danger : INK.success }}
            />
          </View>
        ) : null}

        <PdfClosing
          signers={[{ role: 'المستلم', name: receipt.receivedBy }, { role: 'اعتماد الإدارة', stamp: <PdfSeal B={B} docRef={receipt.number} date={receipt.date} /> }]}
          qr={{ value: receipt.qr, docRef: receipt.number }}
          note="امسح الرمز للتحقق من الإيصال: سلامة الرقم والمبلغ والتاريخ، ومطابقتها لسجلات الشركة."
        />
      </PdfPage>
    </Document>
  );
};
