/**
 * Writes every MAKIN logo and icon file from one drawing, scripts/brand/logo.json:
 *   public/brand   the mark (light, dark), the full logo (light, dark), the one-line logo for the navigation, browser tab and phone icons, PDF letterhead
 *   public/pwa     installed-app icons
 *   brand          the logo to hand to a printer or a designer: SVG and transparent PNG, in colour, for dark and in one ink
 *
 * Run: node scripts/generate-brand-assets.cjs   (needs playwright + chromium)
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const L = require('./brand/logo.json');

const OBSIDIAN = '#13151A';
const GOLD = '#C6964A';
const SLATE = '#383C45';
const WHITE = '#FFFFFF';
const LIGHT = { ink: OBSIDIAN, accent: GOLD, services: SLATE };
const DARK = { ink: WHITE, accent: GOLD, services: WHITE };
const MONO = { ink: '#000000', accent: '#000000', services: '#000000' };

/** Boxes of the parts in the drawing's own coordinates. */
const MARK = { x: 530, y: 247, w: 988, h: 977 };
const FULL = { x: 310, y: 247, w: 1428, h: 1554 };
const NO_SERVICES = { ...FULL, h: 1471 };

const path_ = (d, fill) => `<path fill="${fill}" d="${d}"/>`;
const mark = (c) => path_(L.mark.ink, c.ink) + path_(L.mark.accent, c.accent);
// The bars of the two Gs are separate paths: joined to the letters, their overlap could cut a hole.
const word = (c) => path_(L.word.ink, c.ink) + path_(L.word.accent, c.accent) + path_(L.building, c.accent) + path_(L.buildingBars, c.accent);
const services = (c) => path_(L.services, c.services) + path_(L.servicesBars, c.services);

const svg = (box, body, label = 'MAKIN') =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.x} ${box.y} ${box.w} ${box.h}" role="img" aria-label="${label}">${body}</svg>\n`;

/** The mark alone, centred in a square. */
const square = (c) => svg({ x: 524, y: 235.5, w: 1000, h: 1000 }, mark(c));
/** The mark on an obsidian square. `share` is how much of the side it fills, `radius` rounds the corners (0 to 0.5). */
const tile = (share, radius) => {
  const side = MARK.w / share;
  const box = { x: MARK.x + MARK.w / 2 - side / 2, y: MARK.y + MARK.h / 2 - side / 2, w: side, h: side };
  return svg(box, `<rect x="${box.x}" y="${box.y}" width="${side}" height="${side}" rx="${side * radius}" fill="${OBSIDIAN}"/>${mark(DARK)}`);
};
/** One flat colour, for places where the system paints the icon itself (Android status bar and themed icons). */
const flat = (share, color) => {
  const side = MARK.w / share;
  return svg({ x: MARK.x + MARK.w / 2 - side / 2, y: MARK.y + MARK.h / 2 - side / 2, w: side, h: side }, mark({ ink: color, accent: color }));
};

/** Letterhead: the mark, then MAKIN BUILDING standing between the shoulder (y 582) and the foot (y 1224) of the mark. */
const WORD = { x: 310, y: 1339, w: 1428, h: 379 };
const letterhead = (c) => {
  const k = (1224 - 582) / WORD.h;
  const gap = 168;
  const left = MARK.x + MARK.w + gap;
  return {
    box: { x: MARK.x, y: MARK.y, w: MARK.w + gap + WORD.w * k, h: MARK.h },
    body: `${mark(c)}<g transform="translate(${left - WORD.x * k} ${582 - WORD.y * k}) scale(${k})">${word(c)}</g>`,
  };
};
const letterheadSvg = (c) => { const { box, body } = letterhead(c); return svg(box, body); };

const files = {
  'public/brand/logo.svg': square(LIGHT),
  'public/brand/logo-dark.svg': square(DARK),
  'public/brand/lockup.svg': svg(NO_SERVICES, mark(LIGHT) + word(LIGHT), 'MAKIN BUILDING'),
  'public/brand/lockup-dark.svg': svg(NO_SERVICES, mark(DARK) + word(DARK), 'MAKIN BUILDING'),
  'public/brand/wordmark-dark.svg': letterheadSvg(DARK),
  'public/brand/favicon.svg': tile(0.8, 0.2),
  'public/brand/apple-touch-icon.svg': tile(0.66, 0),
  'brand/MAKIN-Logo.svg': svg(FULL, mark(LIGHT) + word(LIGHT) + services(LIGHT), 'MAKIN BUILDING'),
  'brand/MAKIN-Logo-Dark.svg': svg(FULL, mark(DARK) + word(DARK) + services(DARK), 'MAKIN BUILDING'),
  'brand/MAKIN-Logo-Mono.svg': svg(FULL, mark(MONO) + word(MONO) + services(MONO), 'MAKIN BUILDING'),
  'brand/MAKIN-Logo-Horizontal.svg': letterheadSvg(LIGHT),
};

/** [file, drawing, width, height]; transparent wherever the drawing is. */
const lh = letterhead(LIGHT).box;
const images = [
  ['public/brand/logo-pdf.png', letterheadSvg(LIGHT), 1600, Math.round((1600 * lh.h) / lh.w)],
  ['public/pwa/icon-192.png', tile(0.72, 0.22), 192, 192],
  ['public/pwa/icon-512.png', tile(0.72, 0.22), 512, 512],
  // Android cuts these to its own shape: the mark stays inside the middle 80%.
  ['public/pwa/maskable-192.png', tile(0.56, 0), 192, 192],
  ['public/pwa/maskable-512.png', tile(0.56, 0), 512, 512],
  ['public/pwa/monochrome-192.png', flat(0.56, '#FFFFFF'), 192, 192],
  ['public/pwa/apple-touch-icon-180.png', tile(0.66, 0), 180, 180],
  ['public/pwa/favicon-48.png', tile(0.8, 0.2), 48, 48],
  ['public/pwa/badge-96.png', flat(0.86, '#FFFFFF'), 96, 96],
  ['public/pwa/shortcut-96.png', tile(0.72, 0.22), 96, 96],
  ['brand/MAKIN-Logo.png', files['brand/MAKIN-Logo.svg'], 2142, 2331],
  ['brand/MAKIN-Logo-Dark.png', files['brand/MAKIN-Logo-Dark.svg'], 2142, 2331],
];

module.exports = { LIGHT, DARK, MONO, OBSIDIAN, GOLD, SLATE, files, tile, square, letterheadSvg };

if (require.main === module) {
  (async () => {
    for (const [file, content] of Object.entries(files)) {
      fs.writeFileSync(path.join(ROOT, file), content);
      console.log('wrote', file);
    }
    const browser = await chromium.launch();
    const page = await browser.newPage();
    for (const [file, drawing, width, height] of images) {
      await page.setViewportSize({ width, height });
      await page.setContent(`<style>body{margin:0;background:transparent}svg{display:block;width:${width}px;height:${height}px}</style>${drawing}`);
      await page.screenshot({ path: path.join(ROOT, file), omitBackground: true });
      console.log('wrote', file);
    }
    await browser.close();
  })();
}
