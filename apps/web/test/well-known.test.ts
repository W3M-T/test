import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET as aasa } from '@/app/.well-known/apple-app-site-association/route';

afterEach(() => vi.unstubAllEnvs());

describe('apple-app-site-association', () => {
  it('claims share, profile, listener and pairing links for the app', async () => {
    vi.stubEnv('APPLE_TEAM_ID', 'ABCDE12345');
    vi.stubEnv('IOS_BUNDLE_ID', '');
    const body = await aasa().json();
    const detail = body.applinks.details[0];
    expect(detail.appIDs).toEqual(['ABCDE12345.app.poddn.mobile']);
    const paths = detail.components.map((c: { '/': string }) => c['/']);
    expect(paths).toEqual(['/b/*', '/u/*', '/@*', '/listen', '/listen/*', '/link', '/link/*']);
  });

  it('defaults to Poddn’s team id when APPLE_TEAM_ID is unset or blank', async () => {
    vi.stubEnv('APPLE_TEAM_ID', '  ');
    const body = await aasa().json();
    expect(body.applinks.details[0].appIDs).toEqual(['7ARWF4RSX3.app.poddn.mobile']);
    expect(JSON.stringify(body)).not.toContain('undefined');
  });

  it('publishes no appID at all for a malformed team id', async () => {
    const silent = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubEnv('APPLE_TEAM_ID', 'undefined');
    expect(await aasa().json()).toEqual({ applinks: { details: [] } });
    silent.mockRestore();
  });
});
