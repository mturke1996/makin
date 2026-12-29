import { useCallback, useState } from 'react';

/**
 * حالة نافذة عابرة: تبقى قيمتها بعد الإغلاق ليكتمل أنيميشن الخروج، ويتغيّر `session`
 * عند كل فتح جديد فتبدأ النماذج من الصفر.
 */
export function useOverlay<T>() {
  const [state, setState] = useState<{ value: T | null; session: number; open: boolean }>({ value: null, session: 0, open: false });
  const show = useCallback((value: T) => setState((s) => ({ value, session: s.session + 1, open: true })), []);
  const hide = useCallback(() => setState((s) => ({ ...s, open: false })), []);
  return { ...state, show, hide };
}
