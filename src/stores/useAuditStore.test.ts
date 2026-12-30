import { beforeEach, describe, expect, it, vi } from 'vitest';

type Listener = { data: (rows: unknown[]) => void; error: (e: unknown) => void; stop: ReturnType<typeof vi.fn>; limit: number };
const h = vi.hoisted(() => ({ listeners: [] as Listener[] }));
vi.mock('firebase/firestore', () => ({ orderBy: () => 'order', limit: (n: number) => n }));
vi.mock('../services/firebaseService', () => ({
  auditLogsService: {
    subscribe: (data: Listener['data'], constraints: unknown[], error: Listener['error']) => {
      const stop = vi.fn();
      h.listeners.push({ data, error, stop, limit: constraints[1] as number });
      return stop;
    },
  },
}));
import { AUDIT_PAGE, useAuditStore } from './useAuditStore';

const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ id: String(i) }));
const state = () => useAuditStore.getState();

describe('audit store', () => {
  let leave: () => void;
  beforeEach(() => {
    leave?.();
    h.listeners.length = 0;
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    leave = state().subscribe();
  });

  it('offers older operations only when the page came back full', () => {
    h.listeners[0].data(rows(12));
    expect(state()).toMatchObject({ isLoading: false, hasOlder: false });
    state().loadOlder();
    expect(h.listeners).toHaveLength(1);
  });

  it('keeps the list live and on screen until the wider one has answered', () => {
    h.listeners[0].data(rows(AUDIT_PAGE));
    state().loadOlder();
    state().loadOlder(); // a double tap asks once
    expect(h.listeners.map((l) => l.limit)).toEqual([AUDIT_PAGE, AUDIT_PAGE * 2]);
    expect(h.listeners[0].stop).not.toHaveBeenCalled();
    expect(state()).toMatchObject({ isLoadingOlder: true, isLoading: false });
    expect(state().logs).toHaveLength(AUDIT_PAGE);
    h.listeners[1].data(rows(AUDIT_PAGE + 40));
    expect(h.listeners[0].stop).toHaveBeenCalled();
    expect(state()).toMatchObject({ isLoadingOlder: false, hasOlder: false });
    leave();
    expect(h.listeners[1].stop).toHaveBeenCalled();
  });

  it('keeps what is shown when the older ones fail, and can ask again', () => {
    h.listeners[0].data(rows(AUDIT_PAGE));
    state().loadOlder();
    h.listeners[1].error({ code: 'unavailable' });
    expect(state()).toMatchObject({ failed: false, isLoadingOlder: false, hasOlder: true });
    expect(state().logs).toHaveLength(AUDIT_PAGE);
    state().loadOlder();
    expect(h.listeners[2].limit).toBe(AUDIT_PAGE * 2);
  });

  it('says so when the log cannot be read at all', () => {
    h.listeners[0].error({ code: 'permission-denied' });
    expect(state()).toMatchObject({ isLoading: false, failed: true });
  });
});
