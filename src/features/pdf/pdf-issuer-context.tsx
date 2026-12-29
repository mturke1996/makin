import React, { createContext, useContext } from 'react';

const PdfIssuerContext = createContext<string | undefined>(undefined);

/** Names the person who issues the document, once for the whole tree; every statement signs with it. */
export function PdfIssuerProvider({ name, children }: { name?: string; children: React.ReactNode }) {
  return <PdfIssuerContext.Provider value={name}>{children}</PdfIssuerContext.Provider>;
}

export function usePdfIssuer(): string | undefined {
  return useContext(PdfIssuerContext);
}
