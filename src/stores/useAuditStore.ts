import { create } from 'zustand';
import { orderBy, limit } from 'firebase/firestore';
import { auditLogsService } from '../services/firebaseService';
import type { AuditLogEntry } from '../types';

/** How many operations are read at a time, newest first. */
export const AUDIT_PAGE = 300;

interface AuditState {
  logs: AuditLogEntry[];
  isLoading: boolean;
  /** Older operations were asked for and have not arrived yet. */
  isLoadingOlder: boolean;
  /** The database holds operations older than the ones shown. */
  hasOlder: boolean;
  /** The log could not be read at all: said as such, since an empty list would claim that nothing happened. */
  failed: boolean;
  subscribe: () => () => void;
  loadOlder: () => void;
}

/** The live listener. Asking for older operations opens a wider one, which takes over once it has answered. */
let stop: (() => void) | null = null;
let wanted = AUDIT_PAGE;

export const useAuditStore = create<AuditState>((set, get) => {
  const listen = () => {
    const size = wanted;
    const previous = stop;
    let answered = false;
    const unsubscribe = auditLogsService.subscribe(
      (data) => {
        if (!answered) previous?.();
        answered = true;
        set({ logs: data, isLoading: false, isLoadingOlder: false, failed: false, hasOlder: data.length >= size });
      },
      [orderBy('createdAt', 'desc'), limit(size)],
      (error) => {
        console.warn('[audit] subscription failed:', error?.code || error?.message);
        if (!answered && previous) {
          // The narrower listener is still live: the list stays, and older operations can be asked for again.
          stop = previous;
          wanted = size - AUDIT_PAGE;
        }
        set({ isLoading: false, isLoadingOlder: false, failed: !previous && !answered });
      },
    );
    stop = () => {
      unsubscribe();
      if (!answered) previous?.();
    };
  };

  return {
    logs: [],
    isLoading: true,
    isLoadingOlder: false,
    hasOlder: false,
    failed: false,

    subscribe: () => {
      wanted = AUDIT_PAGE;
      stop?.();
      stop = null;
      set({ isLoading: true, failed: false });
      listen();
      return () => {
        stop?.();
        stop = null;
        set({ logs: [], isLoading: true, isLoadingOlder: false, hasOlder: false });
      };
    },

    loadOlder: () => {
      if (!stop || get().isLoadingOlder || !get().hasOlder) return;
      wanted += AUDIT_PAGE;
      set({ isLoadingOlder: true });
      listen();
    },
  };
});
