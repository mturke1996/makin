import { describe, expect, it } from 'vitest';
import { dropFormerDefaults } from './legacyBrand';
import { darkLift } from '../design-system/theme/applyBrand';

describe('dropFormerDefaults: a device with saved branding gets the new identity', () => {
  it('drops the former colours and logo, in any letter case', () => {
    expect(
      dropFormerDefaults({
        name: 'MAKIN',
        palette: { primary: '#1F2633', secondary: '#c9972b' },
        logo: { src: '/brand/logo.svg', srcDark: '/brand/logo.svg', letter: 'M' },
      }),
    ).toEqual({ name: 'MAKIN', palette: {}, logo: { letter: 'M' } });
  });

  it('keeps what the company chose itself', () => {
    const own = { palette: { primary: '#0F766E', secondary: '#C9972B' }, logo: { src: 'data:image/png;base64,AAAA' } };
    expect(dropFormerDefaults(own)).toEqual({ palette: { primary: '#0F766E' }, logo: { src: 'data:image/png;base64,AAAA' } });
  });

  it('survives an empty or missing value and does not change its input', () => {
    expect(dropFormerDefaults(undefined)).toEqual({});
    const saved = { palette: { primary: '#1F2633' } };
    dropFormerDefaults(saved);
    expect(saved).toEqual({ palette: { primary: '#1F2633' } });
  });
});

describe('darkLift: the brand colour in dark mode', () => {
  it('takes a near-black or grey brand to near white, and keeps the hue of a coloured one', () => {
    expect(darkLift('#13151A')).toBe('10%');
    expect(darkLift('#777777')).toBe('10%');
    expect(darkLift('#0F766E')).toBe('38%');
    expect(darkLift('#1D4ED8')).toBe('38%');
  });
});
