import type { ReactElement } from 'react';
import { pdf } from '@react-pdf/renderer';

/** The parts of the engine's layout tree the tests read. */
type LayoutNode = { type: string; value?: string; wasSplit?: boolean; lines?: { string: string }[] | null; children?: LayoutNode[] };
type PdfInstance = { container: { document: { props: Record<string, unknown> } }; toBlob: () => Promise<Blob> };

const letters = (text: string) => text.replace(/[\s\u00A0\u200B-\u200F]/g, '');
const written = (node: LayoutNode): string => node.value ?? (node.children ?? []).map(written).join('');

/**
 * Lays a document out and reads it back as printed: the text of each page, and every text the engine left out.
 * The engine draws nothing, and says nothing, when a text does not fit the height it was given.
 */
export async function drawnText(element: ReactElement): Promise<{ pages: string[]; dropped: string[] }> {
  const instance = pdf(element as never) as unknown as PdfInstance;
  let layout: LayoutNode | undefined;
  const root = instance.container.document;
  root.props = { ...root.props, onRender: (result: { _INTERNAL__LAYOUT__DATA_: LayoutNode }) => (layout = result._INTERNAL__LAYOUT__DATA_) };
  await instance.toBlob();
  const dropped: string[] = [];
  const read = (node: LayoutNode): string[] => {
    if (node.type !== 'TEXT') return (node.children ?? []).flatMap(read);
    const drawn = (node.lines ?? []).map((line) => line.string).join(' ');
    // A paragraph that runs onto the next page holds its whole text on both, so only its presence can be checked.
    if (node.wasSplit ? !letters(drawn) : letters(drawn).length < letters(written(node)).length) dropped.push(written(node));
    // The lines hold Arabic in the order it is drawn, left to right; the source holds it in the order it is read.
    return drawn ? [written(node)] : [];
  };
  return { pages: (layout?.children ?? []).map((page) => read(page).join('\n')), dropped };
}
