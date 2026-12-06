import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { APP_OPEN_EVERY_MS, APP_OPEN_KEY, track, trackAppOpen } from '@/lib/analytics';

function fakeSb({ session = true, rpc }: { session?: boolean; rpc?: (...a: unknown[]) => unknown } = {}) {
  const calls: unknown[][] = [];
  const sb = {
    rpc: vi.fn((...a: unknown[]) => { calls.push(a); return rpc ? rpc(...a) : Promise.resolve({ data: null, error: null }); }),
    auth: { getSession: vi.fn(async () => ({ data: { session: session ? { user: { id: 'u1' } } : null } })) },
  } as unknown as SupabaseClient;
  return { sb, calls };
}

function memStore(init: Record<string, string> = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
}

describe('web analytics', () => {
  it('track sends a whitelisted event to track_event, tagged as web', () => {
    const { sb, calls } = fakeSb();
    track(sb, 'record_start');
    expect(calls).toEqual([['track_event', { p_name: 'record_start', p_props: { platform: 'web' } }]]);
  });

  it('track never throws into the UI: no client, a rejected call, or a throwing client', async () => {
    expect(() => track(null, 'app_open')).not.toThrow();
    const rejecting = fakeSb({ rpc: () => Promise.reject(new Error('offline')) });
    expect(() => track(rejecting.sb, 'app_open')).not.toThrow();
    const throwing = fakeSb({ rpc: () => { throw new Error('boom'); } });
    expect(() => track(throwing.sb, 'app_open')).not.toThrow();
    await new Promise((r) => setTimeout(r, 0)); // no unhandled rejection surfaces
  });

  it('app_open: sends once, then not again within 30 minutes, then again after', async () => {
    const { sb, calls } = fakeSb();
    const store = memStore();
    const t0 = 1_800_000_000_000;
    expect(await trackAppOpen(sb, store, t0)).toBe(true);
    expect(store.m.get(APP_OPEN_KEY)).toBe(String(t0));
    expect(await trackAppOpen(sb, store, t0 + APP_OPEN_EVERY_MS - 1)).toBe(false);
    expect(await trackAppOpen(sb, store, t0 + APP_OPEN_EVERY_MS)).toBe(true);
    expect(calls.map((c) => (c[1] as { p_name: string }).p_name)).toEqual(['app_open', 'app_open']);
  });

  it('app_open: signed-out visitors send nothing and start no throttle', async () => {
    const { sb, calls } = fakeSb({ session: false });
    const store = memStore();
    expect(await trackAppOpen(sb, store, 1_800_000_000_000)).toBe(false);
    expect(calls).toEqual([]);
    expect(store.m.size).toBe(0);
  });

  it('app_open: a timestamp from the future (clock change) does not block forever', async () => {
    const { sb } = fakeSb();
    const now = 1_800_000_000_000;
    expect(await trackAppOpen(sb, memStore({ [APP_OPEN_KEY]: String(now + 86_400_000) }), now)).toBe(true);
    expect(await trackAppOpen(sb, memStore({ [APP_OPEN_KEY]: 'garbage' }), now)).toBe(true);
  });
});
