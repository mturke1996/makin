import type { BrandOverride } from './brand.types';

/** The colours the app shipped with before the MAKIN BUILDING logo (October 2026). */
const FORMER_PALETTE: Record<string, string> = { primary: '#1f2633', secondary: '#c9972b' };

/**
 * A device that once touched the branding screen has the values of that day saved, and a saved value wins over the app's
 * own. Where the saved value is only the former default, it is dropped, so the device gets the new identity; anything the
 * company chose itself (another colour, an uploaded logo, its own fonts) stays.
 */
export function dropFormerDefaults(override: BrandOverride | undefined): BrandOverride {
  const next: BrandOverride = { ...(override ?? {}) };
  if (next.palette) {
    next.palette = Object.fromEntries(
      Object.entries(next.palette).filter(([key, value]) => FORMER_PALETTE[key] !== String(value).toLowerCase()),
    );
  }
  if (next.logo?.src === '/brand/logo.svg') {
    const { src: _src, srcDark: _srcDark, ...logo } = next.logo;
    next.logo = logo;
  }
  return next;
}
