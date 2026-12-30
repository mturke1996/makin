import { useEffect, type RefObject } from 'react';

/**
 * Brings the open page's row into view inside a scrolling navigation. The groups are taller than most screens, so without
 * this a person on «سجل التدقيق» sees a list with nothing marked. Only the list itself moves, and only when the row is
 * out of sight or cut by an edge.
 */
export function useActiveInView(list: RefObject<HTMLElement>, activePath: string | null | undefined, ready: unknown) {
  useEffect(() => {
    const box = list.current;
    const row = box?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!box || !row || box.clientHeight === 0) return;
    const boxRect = box.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    const margin = 32;
    if (rowRect.top >= boxRect.top + margin && rowRect.bottom <= boxRect.bottom - margin) return;
    box.scrollTop += rowRect.top - boxRect.top - (box.clientHeight - rowRect.height) / 2;
  }, [list, activePath, ready]);
}
