/**
 * Android App Links: verifies https://<site>/b/* and /u/* for the Poddn app.
 * Set ANDROID_CERT_SHA256 (comma-separated fingerprints from `eas credentials`) on Vercel.
 */
export const dynamic = 'force-static';

export function GET() {
  const pkg = process.env.ANDROID_PACKAGE ?? 'app.poddn.mobile';
  const fingerprints = (process.env.ANDROID_CERT_SHA256 ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const body = fingerprints.length
    ? [{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: pkg, sha256_cert_fingerprints: fingerprints } }]
    : [];
  return Response.json(body);
}
