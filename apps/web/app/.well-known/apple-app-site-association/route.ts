/**
 * iOS universal links: lets https://<site>/b/<id>, /u/<handle>, /@<handle>, /listen and /link
 * open the Poddn app (the same paths as the Android intent filters in apps/mobile/app.config.ts).
 * APPLE_TEAM_ID defaults to Poddn's team (the same default as apps/mobile/app.config.ts and
 * eas.json); set it (and IOS_BUNDLE_ID if you changed it) on Vercel to override.
 */
export const dynamic = 'force-static';

const DEFAULT_APPLE_TEAM_ID = '7ARWF4RSX3';

/** Apple team ids are 10 upper-case letters / digits. */
const TEAM_ID_RE = /^[A-Z0-9]{10}$/;

export function GET() {
  const team = (process.env.APPLE_TEAM_ID ?? '').trim() || DEFAULT_APPLE_TEAM_ID;
  const bundle = (process.env.IOS_BUNDLE_ID ?? '').trim() || 'app.poddn.mobile';
  if (!TEAM_ID_RE.test(team)) {
    // Never publish a broken appID ("undefined.app…"): no app claims the links until it's fixed.
    console.error(`[aasa] APPLE_TEAM_ID "${team}" is not a 10-character Apple team id; universal links are off.`);
  }
  const body = TEAM_ID_RE.test(team)
    ? {
        applinks: {
          details: [{
            appIDs: [`${team}.${bundle}`],
            components: [
              { '/': '/b/*' }, { '/': '/u/*' }, { '/': '/@*' },
              { '/': '/listen' }, { '/': '/listen/*' }, { '/': '/link' }, { '/': '/link/*' },
            ],
          }],
        },
      }
    : { applinks: { details: [] } };
  return Response.json(body, { headers: { 'content-type': 'application/json' } });
}
