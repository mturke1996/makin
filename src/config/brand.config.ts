import type { BrandConfig } from './brand.types';

/**
 * ============================================================================
 *  DEFAULT BRAND — MAKIN BUILDING, colours of the logo sheet: obsidian, gold, slate
 * ============================================================================
 *  Obsidian primary on cool neutrals; gold belongs to the logo and a few brand rules.
 *  Logo files are generated from scripts/brand/logo.json.
 *  Firebase: supplied through VITE_FIREBASE_* env vars (see .env.example).
 * ============================================================================
 */

export const DEFAULT_BRAND: BrandConfig = {
  name: 'MAKIN',
  fullName: 'MAKIN للمقاولات والإنشاءات',
  tagline: 'مقاولات • إنشاءات • إدارة مشاريع',
  locale: 'ar-LY',
  direction: 'rtl',
  defaultMode: 'light',

  logo: {
    src: '/brand/logo.svg',
    srcDark: '/brand/logo-dark.svg',
    lockup: '/brand/lockup.svg',
    lockupDark: '/brand/lockup-dark.svg',
    wordmarkDark: '/brand/wordmark-dark.svg',
    alt: 'شعار MAKIN',
    letter: 'M',
  },

  // ═════ Obsidian + gold (the logo's own colours) ═════
  palette: {
    primary: '#13151A',   // obsidian — buttons, nav, focus
    secondary: '#C6964A', // gold — the logo and brand rules
    success: '#0D9488',   // teal-600
    warning: '#D97706',   // amber-600
    danger: '#B91C1C',    // red-700 (matches “action” copy on peach)
    info: '#0369A1',      // sky-800
  },

  typography: {
    // Text is Cairo (Arabic + Latin). Amounts are Makin Figures: Montserrat's digits, the sans nearest the logo's
    // lettering, cut to even widths and to Cairo's height (scripts/brand/build-figures-font.py). Both are self-hosted.
    sansStack: "'Cairo Variable', system-ui, -apple-system, 'Segoe UI', Tahoma, sans-serif",
    numericStack: "'Makin Figures', 'Cairo Variable', system-ui, sans-serif",
    /** Editable in الإعدادات → العلامة التجارية */
    arabicStack: "'Cairo Variable', system-ui, -apple-system, 'Segoe UI', Tahoma, sans-serif",
  },

  contact: {
    phone: '091 211 8388',
    phoneSecondary: '092 211 8388',
    email: '',
    website: '',
    address: '',
    social: {},
  },

  /**
   * Firebase — intentionally empty. The real project's credentials come from
   * `VITE_FIREBASE_*` env vars (see `.env.example`) and always win over this default.
   */
  firebase: {
    apiKey: 'REPLACE_ME',
    authDomain: '',
    projectId: '',
    storageBucket: '',
    messagingSenderId: '',
    appId: '',
    measurementId: '',
  },

  features: {
    showTagline: true,
    showSocial: false,
    enableDarkMode: true,
  },
};

export default DEFAULT_BRAND;
