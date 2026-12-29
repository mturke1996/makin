import type { ReactElement } from 'react';
import { useAuthStore, UNNAMED_USER } from '../../stores/useAuthStore';
import { fetchBrandPdfAssets } from './fetch-brand-assets';
import { PdfIssuerProvider } from './pdf-issuer-context';
import { PdfLogoProvider } from './pdf-logo-context';

/** The signed-in person's own name; an account without one leaves the line blank to be written by hand. */
function issuerName(): string | undefined {
  const name = useAuthStore.getState().user?.displayName?.trim();
  return name && name !== UNNAMED_USER ? name : undefined;
}

/** Fetch brand assets then wrap PDF tree so Image components get data URIs, and statements know who issues them. */
export async function preparePdfTree(element: ReactElement): Promise<ReactElement> {
  const { logoDataUri, markDataUri } = await fetchBrandPdfAssets();
  return (
    <PdfLogoProvider uri={logoDataUri} markUri={markDataUri}>
      <PdfIssuerProvider name={issuerName()}>{element}</PdfIssuerProvider>
    </PdfLogoProvider>
  );
}
