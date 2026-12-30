/** The browser and kind of device, in words a manager can place («Safari على هاتف iPhone»). Nothing that identifies it. */
export function describeDevice(userAgent: string, touchPoints = 0): string | undefined {
  if (!userAgent) return undefined;
  // An iPad asks for desktop pages and calls itself a Mac; a Mac has no touch screen.
  const iPad = /iPad/.test(userAgent) || (/Macintosh/.test(userAgent) && touchPoints > 1);
  const device = iPad
    ? 'جهاز iPad'
    : /iPhone/.test(userAgent)
      ? 'هاتف iPhone'
      : /Android/.test(userAgent)
        ? /Mobile/.test(userAgent) ? 'هاتف Android' : 'تابلت Android'
        : /Windows/.test(userAgent)
          ? 'كمبيوتر Windows'
          : /Macintosh/.test(userAgent)
            ? 'كمبيوتر Mac'
            : /Linux|CrOS/.test(userAgent) ? 'كمبيوتر Linux' : undefined;
  const browser = /Edg(A|iOS)?\//.test(userAgent)
    ? 'Edge'
    : /SamsungBrowser/.test(userAgent)
      ? 'Samsung Internet'
      : /OPR\//.test(userAgent)
        ? 'Opera'
        : /Firefox|FxiOS/.test(userAgent)
          ? 'Firefox'
          : /Chrome|CriOS/.test(userAgent)
            ? 'Chrome'
            : /Safari/.test(userAgent) ? 'Safari' : undefined;
  return [browser, device].filter(Boolean).join(' على ') || undefined;
}
