import { vi } from 'vitest';
import type { AlexaEnvelope } from '@/lib/alexa/types';
import { demoStore, type DeviceStore } from '@/lib/store';

export const SITE = 'https://poddn.test';
export const LINKED_ALEXA_USER = 'amzn1.ask.account.LINKED';
export const USER_ID = '11111111-1111-4111-8111-111111111111';

/** Demo data + writable spies, like a configured Supabase backend. */
export function fakeStore(overrides: Partial<DeviceStore> = {}) {
  const base = demoStore();
  const store = {
    ...base,
    writable: true,
    resolveToken: vi.fn(async (hash: string) => (hash ? USER_ID : null)),
    resolveDeviceRef: vi.fn(async (_kind: string, ref: string) => (ref === LINKED_ALEXA_USER ? USER_ID : null)),
    setLike: vi.fn(async () => {}),
    setSave: vi.fn(async () => {}),
    setFollow: vi.fn(async () => {}),
    addComment: vi.fn(async (_u: string, blurbId: string, body: string) => ({
      id: 'c1', blurb_id: blurbId, body, source: 'alexa' as const, created_at: new Date().toISOString(),
      author: { id: USER_ID, handle: 'me', display_name: 'Me', avatar_url: null, is_verified: false },
    })),
    recordListen: vi.fn(async () => {}),
    recordShare: vi.fn(async () => {}),
    startLink: vi.fn(async () => ({ link_id: '22222222-2222-4222-8222-222222222222', code: '482915', expires_at: new Date(Date.now() + 600_000).toISOString() })),
    pollLink: vi.fn(async () => ({ status: 'linked', user: { id: USER_ID, handle: 'me', display_name: 'Me', avatar_url: null } })),
    promptRecord: vi.fn(async (_u: string, replyTo: string | null) => ({ app_devices: 1, browsers: 0, reply_to: replyTo, queued: true })),
    ...overrides,
  };
  return store as DeviceStore & typeof store;
}

export function envelope(request: Partial<AlexaEnvelope['request']> & { type: string }, opts: { user?: string; token?: string; offset?: number } = {}): AlexaEnvelope {
  return {
    version: '1.0',
    context: {
      System: { application: { applicationId: 'amzn1.ask.skill.test' }, user: { userId: opts.user ?? 'amzn1.ask.account.ANON' } },
      AudioPlayer: opts.token ? { token: opts.token, offsetInMilliseconds: opts.offset ?? 0, playerActivity: 'PLAYING' } : undefined,
    },
    request: { requestId: 'req-1', timestamp: new Date().toISOString(), locale: 'en-US', ...request },
  };
}

export const intent = (name: string, slots: Record<string, { value?: string; id?: string }> = {}) => ({
  type: 'IntentRequest',
  intent: {
    name,
    slots: Object.fromEntries(Object.entries(slots).map(([k, v]) => [k, {
      name: k,
      value: v.value,
      resolutions: v.id ? { resolutionsPerAuthority: [{ status: { code: 'ER_SUCCESS_MATCH' }, values: [{ value: { name: v.value ?? v.id, id: v.id } }] }] } : undefined,
    }])),
  },
});
