/**
 * Builds MAKIN's brand PDFs (logo sheet + visual identity guide).
 * The logo is drawn from scripts/brand/logo.json through generate-brand-assets.cjs, which also writes the letterhead
 * of the in-app PDFs.
 * Chromium shapes the Arabic, so no manual reshaping is needed.
 *   PHOSPHOR_DIR=/path/to/@phosphor-icons/core/assets/regular node scripts/generate-brand-pdfs.cjs
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'brand');
const FONTS = path.join(ROOT, 'public', 'fonts');
const PH = process.env.PHOSPHOR_DIR;

const { LIGHT, DARK, MONO, OBSIDIAN, GOLD, SLATE, files, tile: tileSvg, square, letterheadSvg } = require('./generate-brand-assets.cjs');
const C = { ink: OBSIDIAN, ink2: '#23262E', white: '#FFFFFF', gold: GOLD, slate: SLATE, canvas: '#F5F6F8', line: '#D6D9DF', muted: '#4B505B' };

/** An SVG of the logo at a size on the page (any CSS length). */
const at = (svg, width, height = 'auto') => `<div style="width:${width};height:${height};flex:none">${svg.replace('<svg ', '<svg style="display:block;width:100%;height:100%" ')}</div>`;
const FULL = { light: files['brand/MAKIN-Logo.svg'], dark: files['brand/MAKIN-Logo-Dark.svg'], mono: files['brand/MAKIN-Logo-Mono.svg'] };
const WHITE_ONLY = { ink: '#FFFFFF', accent: '#FFFFFF', services: '#FFFFFF' };
const mark = (colours, size) => at(square(colours), size, size);
const tile = (size) => at(tileSvg(0.72, 0.22), size, size);

/** Fonts go into the page as data: a page made with setContent may not open file:// addresses. */
const font = (file) => `data:font/ttf;base64,${fs.readFileSync(path.join(FONTS, file)).toString('base64')}`;
const css = `
@font-face{font-family:Figures;font-weight:400;src:url(${font('MakinFigures-Regular.ttf')})}
@font-face{font-family:Figures;font-weight:600 700;src:url(${font('MakinFigures-Bold.ttf')})}
@font-face{font-family:Cairo;font-weight:400;src:url(${font('Cairo-Regular.ttf')})}
@font-face{font-family:Cairo;font-weight:600 700;src:url(${font('Cairo-Bold.ttf')})}
@page{size:A4;margin:0}
*{box-sizing:border-box;margin:0}
body{font-family:Cairo,sans-serif;color:${C.ink};direction:rtl}
.page{width:210mm;height:297mm;page-break-after:always;position:relative;overflow:hidden;padding:18mm 16mm;background:${C.canvas}}
.page:last-child{page-break-after:auto}
.foot{position:absolute;inset-inline:16mm;bottom:10mm;display:flex;justify-content:space-between;font-size:9px;color:${C.muted};direction:ltr}
h1{font-size:30px;font-weight:700;margin-bottom:4px}
h2{font-size:14px;font-weight:700;color:${C.ink};margin-bottom:8px}
.fig{font-family:Figures,Cairo,sans-serif}
.frac{font-size:.74em;font-weight:400;opacity:.82}
p.lead{font-size:13.5px;color:${C.muted};line-height:1.9;max-width:150mm;margin-bottom:10mm}
td.mono{display:table-cell;vertical-align:middle}
.card{border:1px solid ${C.line};border-radius:12px;background:#fff;display:flex;align-items:center;justify-content:center}
.grid{display:grid;gap:5mm}
.label{font-size:10px;color:${C.muted};margin-top:6px;text-align:center}
.sw{border-radius:12px;overflow:hidden;border:1px solid ${C.line};background:#fff}
.sw .c{height:34mm;display:flex;align-items:flex-end;padding:10px}
.sw .m{padding:10px 12px;font-size:11px;line-height:1.7}
.sw b{font-size:13px}
.mono{font-family:Figures,Cairo,sans-serif;direction:ltr;display:inline-block;font-size:10.5px;color:${C.muted}}
`;

const doc = (body) => `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><style>${css}</style></head><body>${body}</body></html>`;
const foot = (n) => `<div class="foot"><span>MAKIN BUILDING</span><span class="fig">${n}</span></div>`;
const cell = (inner, label, height, bg = '#fff') => `<div><div class="card" style="height:${height};background:${bg};${bg === '#fff' ? '' : `border-color:${bg}`}">${inner}</div><div class="label">${label}</div></div>`;

// ───────── Logo sheet ─────────
const logoSheet = doc(`
<div class="page" style="padding:0;background:${C.ink};display:flex;align-items:center;justify-content:center">
  ${at(FULL.dark, '108mm')}
</div>
<div class="page">
  <h1>الشعار</h1>
  <p class="lead">حرف M مبني من أبراج متدرجة، وواجهة ذهبية ترتفع فوقه. تحته الاسم MAKIN ثم BUILDING بين خطين ذهبيين، ثم سطر النشاط.</p>
  <div class="grid" style="grid-template-columns:1fr 1fr">
    ${cell(at(FULL.light, '62mm'), 'الشعار الكامل على خلفية فاتحة', '92mm')}
    ${cell(at(FULL.dark, '62mm'), 'الشعار الكامل على خلفية داكنة', '92mm', C.ink)}
    ${cell(at(letterheadSvg(LIGHT), '70mm'), 'أفقي: ترويسة المستندات واللافتات العريضة', '52mm')}
    ${cell(at(letterheadSvg(DARK), '70mm'), 'أفقي على خلفية داكنة', '52mm', C.ink)}
  </div>
  <p class="lead" style="margin-top:8mm;font-size:12px">سطر النشاط يُحذف إذا كان عرض الشعار أقل من 40 مم، لأنه لا يُقرأ بعدها.</p>
  ${foot(2)}
</div>
<div class="page">
  <h1>الرمز والنسخ</h1>
  <p class="lead">الرمز وحده لأيقونة التطبيق وصورة الحساب والختم. النسخة بلون واحد للحفر والأختام والطباعة بحبر واحد.</p>
  <div class="grid" style="grid-template-columns:repeat(3,1fr)">
    ${cell(tile('30mm'), 'أيقونة التطبيق', '50mm')}
    ${cell(mark(LIGHT, '34mm'), 'الرمز على الفاتح', '50mm')}
    ${cell(mark(DARK, '34mm'), 'الرمز على الداكن', '50mm', C.ink)}
    ${cell(mark(MONO, '34mm'), 'أسود واحد', '50mm')}
    ${cell(mark(WHITE_ONLY, '34mm'), 'أبيض واحد', '50mm', '#000000')}
    ${cell(`${tile('12mm')}<span style="width:14px"></span>${tile('8mm')}<span style="width:14px"></span>${tile('5mm')}`, 'أصغر حجم: 5 مم أو 16 بكسل', '50mm')}
  </div>
  <h2 style="margin-top:12mm">المساحة حول الشعار</h2>
  <div class="card" style="height:78mm;flex-direction:column">
    <div style="padding:8mm;border:1px dashed ${C.gold}">${at(letterheadSvg(LIGHT), '84mm')}</div>
    <div class="label" style="margin-top:12px">اترك حول الشعار فراغاً لا يقل عن عُشر عرضه، ولا تضع فيه نصاً أو صورة.</div>
  </div>
  ${foot(3)}
</div>`);

// ───────── Identity guide ─────────
const sw = (name, ar, hex, extra, fg = '#fff') =>
  `<div class="sw"><div class="c" style="background:${hex};color:${fg}"><b>${ar}</b></div><div class="m"><b style="direction:ltr;display:block;text-align:right">${name}</b><span class="mono">${hex}</span><div style="color:${C.muted};font-size:10px">${extra}</div></div></div>`;

const icons = ['house-line', 'users-three', 'receipt', 'hand-coins', 'wallet', 'hard-hat', 'buildings', 'file-text', 'chart-line-up', 'shield-check', 'handshake', 'clipboard-text']
  .map((n) => {
    const f = PH && path.join(PH, `${n}.svg`);
    if (!f || !fs.existsSync(f)) return '';
    const svg = fs.readFileSync(f, 'utf8').replace('<svg', `<svg width="30" height="30" fill="${C.ink}"`);
    return `<div style="text-align:center">${svg}<div class="mono" style="display:block;margin-top:6px;font-size:9px">${n}</div></div>`;
  })
  .join('');

const guide = doc(`
<div class="page" style="padding:0;background:${C.ink};color:#fff">
  <div style="position:absolute;top:26mm;inset-inline-start:18mm">${at(FULL.dark, '64mm')}</div>
  <div style="position:absolute;bottom:34mm;inset-inline:18mm">
    <div style="font-size:46px;font-weight:700;line-height:1.3">دليل الهوية البصرية</div>
    <div style="font-size:15px;color:#b6bcc8;margin-top:8px">شركة ماكين للمقاولات والإنشاءات، الإصدار 2، ديسمبر 2026</div>
  </div>
  <div style="position:absolute;bottom:0;inset-inline:0;height:6mm;background:${C.gold}"></div>
</div>

<div class="page">
  <h1>الشخصية</h1>
  <p class="lead">ماكين شركة بناء، والهوية تقول ذلك بأقل العناصر: أسود سبجي للكتلة، ذهبي للواجهة وحدها، ورمادي بارد لكل ما حولهما.</p>
  <div class="grid" style="grid-template-columns:repeat(3,1fr)">
    ${[['متين', 'كتل صلبة وزوايا قائمة في الرمز، وهيكل واضح في الشاشات والمستندات.'], ['دقيق', 'المبالغ أوضح ما في الصفحة: أرقام متساوية العرض تصطف في الأعمدة.'], ['هادئ', 'الذهبي للشعار وخطين في المستند. لا أزرار ذهبية ولا نصوص ذهبية.']]
      .map(([t, d]) => `<div class="card" style="padding:14px;flex-direction:column;align-items:flex-start;justify-content:flex-start;gap:6px;min-height:40mm"><b style="font-size:17px">${t}</b><span style="font-size:12px;color:${C.muted};line-height:1.8">${d}</span></div>`).join('')}
  </div>
  <h2 style="margin-top:12mm">الشعار</h2>
  <div class="grid" style="grid-template-columns:1fr 1fr">
    ${cell(at(FULL.light, '58mm'), 'على خلفية فاتحة', '86mm')}
    ${cell(at(FULL.dark, '58mm'), 'على خلفية داكنة', '86mm', C.ink)}
  </div>
  <p class="lead" style="margin-top:8mm;font-size:12px">لا تمدد الشعار ولا تغيّر ألوانه ولا تضف إليه ظلاً أو تدرجاً. فوق الصور استخدم النسخة الأوضح، الفاتحة أو الداكنة.</p>
  ${foot(2)}
</div>

<div class="page">
  <h1>الألوان</h1>
  <p class="lead">ثلاثة ألوان من الشعار نفسه، ورماديات باردة حولها. ألوان المال للمعنى فقط: أخضر للمقبوض، أحمر للمصروف أو المستحق، كهرماني للتنبيه، ومعها دائماً إشارة أو نص.</p>
  <div class="grid" style="grid-template-columns:repeat(3,1fr)">
    ${sw('Obsidian', 'سبجي', C.ink, 'الأزرار والعناوين والنصوص')}
    ${sw('Gold', 'ذهبي', C.gold, 'واجهة الشعار وخط الترويسة', C.ink)}
    ${sw('Slate', 'أردوازي', C.slate, 'النص الهادئ وسطر النشاط')}
  </div>
  <h2 style="margin-top:8mm">الرماديات</h2>
  <div class="grid" style="grid-template-columns:repeat(4,1fr)">
    ${sw('Canvas', 'خلفية', C.canvas, 'خلفية الصفحة', C.ink)}
    ${sw('Line', 'فاصل', C.line, 'حدود رفيعة', C.ink)}
    ${sw('Muted', 'نص ثانوي', C.muted, 'تسميات وملاحظات')}
    ${sw('Ink 2', 'حبر ثانٍ', C.ink2, 'أسطح مرتفعة في الوضع الداكن')}
  </div>
  <h2 style="margin-top:8mm">ألوان المال والحالة</h2>
  <div class="grid" style="grid-template-columns:repeat(4,1fr)">
    ${sw('Success', 'مقبوض', '#0F766E', 'دفعات واردة، رصيد موجب')}
    ${sw('Danger', 'مصروف', '#B91C1C', 'مصروفات، مستحقات، عجز')}
    ${sw('Warning', 'تنبيه', '#B45309', 'بانتظار الإجراء')}
    ${sw('Info', 'معلومة', '#0369A1', 'ملاحظات وإرشادات')}
  </div>
  ${foot(3)}
</div>

<div class="page">
  <h1>الخطوط</h1>
  <p class="lead">النص كله بخط <b>Cairo</b>، عربياً ولاتينياً. المبالغ بأرقام <b>Makin Figures</b>، وهي أرقام Montserrat الأقرب إلى حروف الشعار، بعرض واحد لكل رقم.</p>
  <div class="card" style="flex-direction:column;align-items:flex-start;justify-content:center;padding:12mm;gap:4px;height:84mm">
    <div style="font-size:40px;font-weight:700;line-height:1.4">أساس متين</div>
    <div class="fig" style="font-size:58px;font-weight:700;line-height:1.3;direction:ltr">128,450<span class="frac">.750</span></div>
    <div class="fig" style="font-size:20px;color:${C.muted};direction:ltr">0123456789 + − % × / ( )</div>
  </div>
  <div style="margin-top:8mm" class="card">
    <table style="width:100%;border-collapse:collapse;font-size:12px">
      ${[['عنوان الصفحة', '24px', '700', 'تقرير المشروع'], ['عنوان القسم', '18px', '700', 'المصروفات والمدفوعات'], ['نص أساسي', '14px', '400', 'يعرض هذا الجدول حركة الحساب لكل عميل.'], ['تسمية', '12px', '600', 'الرصيد بعد الديون'], ['مبلغ رئيسي', '24px', '600', '<span class="fig">48,250<span class="frac">.500</span></span> <span style="font-size:.66em;font-weight:500;opacity:.7">د.ل</span>']]
        .map((r) => `<tr style="border-bottom:1px solid ${C.line}"><td style="padding:10px 14px;color:${C.muted};width:28%">${r[0]}</td><td style="padding:10px;direction:ltr;text-align:right;width:22%;white-space:nowrap" class="mono">${r[1]} / ${r[2]}</td><td style="padding:10px 14px;font-size:${r[1]};font-weight:${r[2]};line-height:1.3">${r[3]}</td></tr>`).join('')}
    </table>
  </div>
  <h2 style="margin-top:8mm">قواعد</h2>
  <p class="lead" style="font-size:12px;margin:0">الدراهم أصغر وأخف من الدنانير، لأن ثلاثة أرقام بعد الفاصلة تُقرأ آلافاً إذا تساوى حجمها. لا تباعد بين حروف العربية. أصغر نص 12px، وحقول الإدخال 16px على الهاتف.</p>
  ${foot(4)}
</div>

<div class="page">
  <h1>الأيقونات</h1>
  <p class="lead">أيقونات Phosphor بوزن Regular، بسمك خط واحد ولون النص. أيقونة لكل معنى، وفي الأزرار بجانب نص دائماً ما لم يكن لها وصف بديل.</p>
  <div class="card" style="padding:12mm;display:grid;grid-template-columns:repeat(6,1fr);gap:10mm 4mm">${icons || '<span class="label">—</span>'}</div>
  <h2 style="margin-top:10mm">الأزرار والحالات</h2>
  <div class="card" style="padding:12mm;gap:8mm;flex-wrap:wrap">
    <div style="background:${C.ink};color:#fff;padding:10px 22px;border-radius:10px;font-weight:600;font-size:14px">حفظ</div>
    <div style="border:1px solid ${C.line};background:#fff;padding:10px 22px;border-radius:10px;font-weight:600;font-size:14px">إلغاء</div>
    <div style="background:#FBEBDD;color:#7a4209;padding:6px 14px;border-radius:999px;font-weight:600;font-size:12px">قيد التنفيذ</div>
    <div style="background:#E3F3F1;color:#0b6b62;padding:6px 14px;border-radius:999px;font-weight:600;font-size:12px">مدفوع</div>
    <div style="background:#F7E2E2;color:#8f1717;padding:6px 14px;border-radius:999px;font-weight:600;font-size:12px">متأخر</div>
  </div>
  <p class="lead" style="margin-top:6mm;font-size:12px">حواف الأزرار والحقول 8-10px، البطاقات 12-16px، الأوراق السفلية 24px. الفصل بخطوط رفيعة لا ظلال، والظل للنوافذ العائمة فقط.</p>
  ${foot(5)}
</div>

<div class="page">
  <h1>التطبيقات</h1>
  <p class="lead">الأوراق الرسمية، بطاقة العمل، وأيقونة التطبيق على الهاتف.</p>
  <div class="grid" style="grid-template-columns:1.25fr 1fr;align-items:start">
    <div class="card" style="height:150mm;flex-direction:column;align-items:stretch;justify-content:flex-start;padding:10mm;box-shadow:0 8px 24px -12px rgba(0,0,0,.25)">
      <div style="display:flex;justify-content:space-between;align-items:center;padding-bottom:8px;border-bottom:2px solid ${C.gold}">
        ${at(letterheadSvg(LIGHT), '42mm')}<div class="fig" style="text-align:left;font-size:9px;color:${C.muted};direction:ltr">091 211 8388<br>092 211 8388</div>
      </div>
      <div style="font-size:10px;color:${C.muted};margin-top:12px">التاريخ: 29/12/2026 &nbsp;&nbsp; الرقم: MK-0001</div>
      <div style="margin-top:14px;font-weight:700;font-size:13px">إلى السادة / ............................</div>
      <div style="margin-top:10px;display:grid;gap:7px">${[100, 96, 99, 90, 97, 60].map((w) => `<div style="height:6px;border-radius:3px;background:${C.line};width:${w}%"></div>`).join('')}</div>
      <div style="margin-top:auto;display:flex;justify-content:space-between;font-size:9px;color:${C.muted};border-top:1px solid ${C.line};padding-top:8px"><span>ماكين للمقاولات والإنشاءات</span><span>العنوان</span></div>
    </div>
    <div style="display:grid;gap:5mm">
      <div class="card" style="height:46mm;background:${C.ink};border-color:${C.ink};flex-direction:column;gap:6px">${at(files['public/brand/lockup-dark.svg'], '34mm')}</div>
      <div class="card" style="height:46mm;flex-direction:column;align-items:flex-start;padding:10mm;gap:2px"><b style="font-size:14px">الاسم الكامل</b><span style="font-size:11px;color:${C.muted}">مدير المشاريع</span><span class="mono" style="margin-top:8px">091 211 8388</span></div>
      <div class="card" style="height:46mm;background:#DFE2E8;gap:14px">${tile('24mm')}${tile('16mm')}</div>
    </div>
  </div>
  ${foot(6)}
</div>`);

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const pdf = async (html, file) => {
    await page.setContent(html, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);
    await page.pdf({ path: path.join(OUT, file), format: 'A4', printBackground: true, preferCSSPageSize: true });
    console.log('wrote brand/' + file);
  };
  await pdf(logoSheet, 'MAKIN-Logo.pdf');
  await pdf(guide, 'MAKIN-Brand-Identity.pdf');

  await browser.close();
})();
