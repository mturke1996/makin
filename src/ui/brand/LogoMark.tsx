import { useState } from 'react';
import { useBrand } from '../../config/BrandProvider';
import DEFAULT_BRAND from '../../config/brand.config';
import type { BrandConfig } from '../../config/brand.types';
import { cn } from '../../design-system/primitives/cn';
import { useThemeStore } from '../../stores/useThemeStore';

/** The logo file for a surface. A company's own logo without a dark version is shown as it is, never the default one. */
function logoFor(logo: BrandConfig['logo'], dark: boolean): string {
  const ownLogo = logo.src !== DEFAULT_BRAND.logo.src;
  const darkIsDefault = logo.srcDark === DEFAULT_BRAND.logo.srcDark;
  return dark && logo.srcDark && !(ownLogo && darkIsDefault) ? logo.srcDark : logo.src;
}

interface LogoMarkProps {
  size?: number;
  /** Include the brand name alongside the mark. */
  showName?: boolean;
  /** For surfaces filled with the accent color (uses the dark logo and accent-on text). */
  inverted?: boolean;
  className?: string;
}

/**
 * The mark alone, for app chrome and document headers. Reads `brand.logo`; if the image cannot load, a flat tile with
 * `brand.logo.letter` stands in. Drop this anywhere a logo is needed; never import a raw <img> elsewhere.
 * Screens with room for the full logo use `BrandLockup`.
 */
export function LogoMark({ size = 40, showName, inverted, className }: LogoMarkProps) {
  const brand = useBrand();
  const { mode } = useThemeStore();
  const [failed, setFailed] = useState(false);
  const src = logoFor(brand.logo, mode === 'dark' || !!inverted);

  const letterTile = (
    <div
      style={{ width: size, height: size, fontSize: Math.round(size * 0.48) }}
      className="flex shrink-0 select-none items-center justify-center rounded-md bg-accent font-bold text-accent-on"
      aria-hidden
    >
      {brand.logo.letter}
    </div>
  );

  return (
    <div className={cn('inline-flex items-center gap-2.5', className)}>
      {failed || !src ? (
        letterTile
      ) : (
        <img
          src={src}
          alt={showName ? '' : brand.logo.alt}
          width={size}
          height={size}
          onError={() => setFailed(true)}
          style={{ width: size, height: size, objectFit: 'contain' }}
          className="shrink-0"
        />
      )}
      {showName && (
        <span className={cn('truncate text-md font-bold leading-tight', inverted ? 'text-accent-on' : 'text-fg')}>
          {brand.name}
        </span>
      )}
    </div>
  );
}

/**
 * The full logo, mark over MAKIN BUILDING, for the screens that introduce the app: sign-in, splash, install, verification.
 * The name is part of the drawing, so a company that changed its name or logo gets its own mark and name instead.
 */
export function BrandLockup({ height = 120, className }: { height?: number; className?: string }) {
  const brand = useBrand();
  const { mode } = useThemeStore();
  const [failed, setFailed] = useState(false);
  const { lockup, lockupDark } = brand.logo;
  const src = mode === 'dark' ? lockupDark || lockup : lockup;
  const isDefault = brand.logo.src === DEFAULT_BRAND.logo.src && brand.name === DEFAULT_BRAND.name;

  if (!src || failed || !isDefault) {
    return (
      <div className={cn('flex flex-col items-center gap-3', className)}>
        <LogoMark size={Math.round(height * 0.6)} />
        <p className="text-lg font-bold text-fg">{brand.name}</p>
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={brand.logo.alt}
      height={height}
      onError={() => setFailed(true)}
      style={{ height, width: 'auto', aspectRatio: '1428 / 1471' }}
      className={cn('block', className)}
    />
  );
}
