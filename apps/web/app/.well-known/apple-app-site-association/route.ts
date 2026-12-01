/**
 * iOS universal links: lets https://<site>/b/<id> and /u/<handle> open the Poddn app.
 * Set APPLE_TEAM_ID (and IOS_BUNDLE_ID if you changed it) on Vercel.
 */
export const dynamic = 'force-static';

export function GET() {
  const team = process.env.APPLE_TEAM_ID;
  const bundle = process.env.IOS_BUNDLE_ID ?? 'app.poddn.mobile';
  const body = team
    ? { applinks: { details: [{ appIDs: [`${team}.${bundle}`], components: [{ '/': '/b/*' }, { '/': '/u/*' }, { '/': '/@*' }] }] } }
    : { applinks: { details: [] } };
  return Response.json(body, { headers: { 'content-type': 'application/json' } });
}
