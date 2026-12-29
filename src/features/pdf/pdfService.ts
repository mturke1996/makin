/**
 * PDF Service — @react-pdf/renderer + Tajawal Arabic font
 */
import React from 'react';
import { pdf } from '@react-pdf/renderer';
import toast from 'react-hot-toast';
import { ensurePdfFontsLoaded } from './pdfFonts';
import { preparePdfTree } from './prepare-pdf-tree';

export type PdfShareOptions = {
  title?: string;
  /** نص المشاركة فقط — بدون أي رابط للنظام */
  text?: string;
};

export const generatePdfBlob = async (component: React.ReactElement): Promise<Blob> => {
  await ensurePdfFontsLoaded();
  const wrapped = await preparePdfTree(component);
  const asPdf = pdf();
  asPdf.updateContainer(wrapped);
  const blob = await asPdf.toBlob();
  return blob;
};

const pdfBaseName = (filename: string) => filename.replace(/\.pdf$/i, '');

const normalizeShareOptions = (options?: string | PdfShareOptions): PdfShareOptions => {
  if (typeof options === 'string') return { title: options, text: options };
  return options ?? {};
};

const isShareAbort = (error: unknown) =>
  typeof error === 'object' &&
  error !== null &&
  'name' in error &&
  (error as { name?: string }).name === 'AbortError';

/** تنزيل مباشر — بدون فتح تبويب (لا يشارك رابط الصفحة) */
const savePdfBlob = (blob: Blob, filename: string) => {
  const name = `${pdfBaseName(filename)}.pdf`;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
};

export const downloadPdf = async (
  component: React.ReactElement,
  filename: string
): Promise<void> => {
  const toastId = toast.loading('جاري إنشاء ملف PDF...');
  try {
    const blob = await generatePdfBlob(component);

    // A browser that cannot show a PDF (most Android phones) would download the tab's address, under a random name.
    // It gets the file itself, with the name of the document.
    if (navigator.pdfViewerEnabled === false) {
      savePdfBlob(blob, filename);
      toast.success('تم تنزيل ملف PDF', { id: toastId });
      return;
    }

    // Elsewhere it opens in a new tab, to be read, saved or printed from there.
    const url = URL.createObjectURL(blob);
    const tab = window.open(url, '_blank');
    if (!tab) savePdfBlob(blob, filename); // The browser blocked the tab.
    setTimeout(() => URL.revokeObjectURL(url), 120_000);

    toast.success(tab ? 'تم فتح PDF' : 'تم تنزيل ملف PDF', { id: toastId });
  } catch (error: any) {
    console.error('PDF generation error:', error);
    toast.error('فشل في إنشاء PDF — تحقق من الخطوط والصور', { id: toastId });
    throw error;
  }
};

export const sharePdf = async (
  component: React.ReactElement,
  filename: string,
  options?: string | PdfShareOptions
): Promise<void> => {
  const toastId = toast.loading('جاري تحضير الملف للمشاركة...');
  try {
    const opts = normalizeShareOptions(options);
    const baseName = pdfBaseName(filename);
    const title = opts.title || baseName;
    const text = opts.text || title;

    const blob = await generatePdfBlob(component);
    const file = new File([blob], `${baseName}.pdf`, { type: 'application/pdf' });

    if (navigator.share && navigator.canShare?.({ files: [file] })) {
      // ملف + وصف فقط — لا نمرّر url حتى لا يُشارك رابط النظام
      await navigator.share({ files: [file], title, text });
      toast.success('تمت المشاركة', { id: toastId });
      return;
    }

    savePdfBlob(blob, filename);
    toast.success('تم تنزيل الملف — شاركه من تطبيق الملفات أو واتساب', { id: toastId });
  } catch (error: any) {
    if (isShareAbort(error)) {
      toast.dismiss(toastId);
      return;
    }
    console.error('Share PDF error:', error);
    toast.error('فشل في المشاركة', { id: toastId });
    throw error;
  }
};
