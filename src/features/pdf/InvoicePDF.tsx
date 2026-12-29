// @ts-nocheck
import React from 'react';
import { Document, View } from '@react-pdf/renderer';
import { Text } from './PdfText';
import './pdfFonts';
import { ar, arDate } from './arabicPDF';
import type { InvoiceDocument } from '../../core/finance/invoiceDocument';
import { amountInWordsEn } from '../../core/finance/amountInWordsEn';
import { formatDecimalNumber } from '../../core/utils-formatters';
import { getPdfBrand } from './pdfBrand';
import { INK, PdfClosing, PdfDocTitle, PdfInWords, PdfInfoCard, PdfNotesBox, PdfPage, PdfSeal, PdfTotalsBlock, countWord, makePdfStyles, pdfInfo } from './pdfKit';
import { PdfTable, type PdfColumn } from './PdfTable';
import { bilingualLabel, useBilingual, useLabel } from './pdfI18n';

const STATUS: Record<string, { text: string; color?: string }> = {
  paid: { text: 'مدفوعة', color: INK.success },
  partially_paid: { text: 'مدفوعة جزئياً', color: INK.warning },
  overdue: { text: 'متأخرة', color: INK.danger },
  cancelled: { text: 'ملغاة', color: INK.danger },
  draft: { text: 'مسودة', color: INK.muted },
  sent: { text: 'مرسلة' },
};

const ITEM_COLS: PdfColumn[] = [
  { key: 'n', label: '#', flex: 0.35, kind: 'num' },
  { key: 'desc', label: 'الوصف', flex: 3.2, kind: 'text' },
  { key: 'qty', label: 'الكمية', flex: 0.8, kind: 'num' },
  { key: 'price', label: 'سعر الوحدة', flex: 1.1, kind: 'money' },
  { key: 'total', label: 'الإجمالي', flex: 1.2, kind: 'money', bold: true },
];

const PAID_COLS: PdfColumn[] = [
  { key: 'date', label: 'التاريخ', flex: 1, kind: 'date' },
  { key: 'receipt', label: 'رقم الإيصال', flex: 1.4, kind: 'num' },
  { key: 'method', label: 'طريقة الدفع', flex: 2, kind: 'text' },
  { key: 'amount', label: 'المبلغ', flex: 1.2, kind: 'money', bold: true },
];

const PAYW = { one: 'دفعة واحدة', two: 'دفعتان', few: 'دفعات', many: 'دفعة' };

/** What the foot of the invoice says when it does not stand as a claim. */
const NOT_STANDING: Record<string, string> = {
  draft: 'هذه مسودة للمراجعة، ولا تُعد فاتورة حتى تصدر.',
  cancelled: 'هذه الفاتورة ملغاة، ولا يُعتمد عليها.',
};

/**
 * The invoice: what is billed, the total in figures and in words, what has been paid on it and what is left,
 * the approval with the company's seal, and a QR code that checks its number, total and date.
 */
export const InvoicePDF: React.FC<{ document: InvoiceDocument }> = ({ document: doc }) => {
  const B = getPdfBrand();
  const s = makePdfStyles(B);
  const both = useBilingual();
  const lb = useLabel();
  const status = STATUS[doc.status] ?? { text: doc.status };
  const { settlement } = doc;
  // Short notes sit beside the totals; long ones take the full width under them.
  const shortNotes = !!doc.notes && doc.notes.length <= 160 && doc.notes.split('\n').length <= 3;
  const longNotes = !!doc.notes && !shortNotes;
  const closing = doc.qr ? (
    <PdfClosing
      signers={[{ role: 'العميل' }, { role: 'اعتماد الإدارة', stamp: <PdfSeal B={B} docRef={doc.number} date={doc.issueDate} /> }]}
      qr={{ value: doc.qr, docRef: doc.number }}
      note="امسح الرمز للتحقق من رقم الفاتورة ومبلغها وتاريخها، ومطابقتها لسجلات الشركة."
    />
  ) : (
    <Text style={{ marginTop: 22, fontSize: 10, fontWeight: 'bold', color: INK.danger, textAlign: 'center' }}>{ar(NOT_STANDING[doc.status] ?? '')}</Text>
  );

  return (
    <Document {...pdfInfo(B, ['فاتورة', doc.number, doc.clientName])}>
      <PdfPage B={B} s={s} letterhead runningTitle={`فاتورة ${doc.number}  ·  ${doc.clientName}`} docRef={doc.number}>
        <PdfDocTitle
          s={s}
          titleAr="فاتورة"
          meta={[
            { label: 'رقم الفاتورة', value: doc.number },
            { label: 'تاريخ الإصدار', value: arDate(doc.issueDate) },
            { label: 'تاريخ الاستحقاق', value: arDate(doc.dueDate) },
            { label: 'الحالة', value: bilingualLabel(status.text, both), color: status.color },
          ]}
        />
        <PdfInfoCard
          s={s}
          items={[
            { label: 'إلى السيد / السادة', value: doc.clientName },
            { label: 'الهاتف', value: doc.clientPhone },
            { label: 'العنوان', value: doc.clientAddress },
            { label: 'المرحلة', value: doc.phaseName },
          ]}
        />

        <PdfTable
          columns={ITEM_COLS}
          rows={doc.items.map((item, i) => ({ n: String(i + 1), desc: item.description, qty: formatDecimalNumber(item.quantity), price: item.unitPrice, total: item.total }))}
        />
        {/* The figures at the end side under their column; the total in words, and the notes, beside them. */}
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 26, marginTop: 10 }} wrap={false}>
          <PdfTotalsBlock s={s} subtotal={doc.subtotal} taxAmount={doc.taxAmount} taxRate={doc.taxRate} total={doc.total} settlement={settlement} />
          <View style={{ flex: 1, paddingTop: 3 }}>
            <PdfInWords ruled={false} words={doc.totalWords} wordsEn={both ? amountInWordsEn(doc.total) : undefined} />
            {shortNotes ? (
              <View style={{ marginTop: 9 }}>
                <Text style={{ fontSize: 7.8, color: INK.faint, textAlign: 'right', marginBottom: 2 }}>{ar(lb('ملاحظات'))}</Text>
                <Text style={{ fontSize: 9.2, color: INK.text, textAlign: 'right', lineHeight: 1.6 }}>{ar(doc.notes)}</Text>
              </View>
            ) : null}
          </View>
        </View>

        {settlement ? (
          <PdfTable
            s={s}
            heading="المدفوع على الفاتورة"
            hint={countWord(settlement.payments.length, PAYW)}
            columns={PAID_COLS}
            rows={settlement.payments.map((p) => ({ date: arDate(p.date), receipt: p.receiptNumber || '—', method: bilingualLabel(p.method, both), amount: p.amount }))}
            closing={longNotes ? undefined : closing}
          />
        ) : null}

        {longNotes ? (
          <PdfNotesBox s={s}>
            <Text style={s.notesTxt}>{ar(doc.notes)}</Text>
          </PdfNotesBox>
        ) : null}

        {settlement && !longNotes ? null : closing}
      </PdfPage>
    </Document>
  );
};
