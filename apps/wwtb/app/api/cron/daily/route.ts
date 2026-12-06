import { after } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { getDb } from '@/lib/db/index.ts';
import { now } from '@/lib/clock.ts';
import { runSummary, topicsNeedingRetry } from '@/lib/summary/run.ts';
import { providerFromEnv } from '@/lib/summary/provider.ts';

/**
 * Daily (vercel.json): touches the database so the free tier stays awake, and retries failed or
 * stuck summaries. Nothing depends on it for correctness. Vercel sends `Authorization: Bearer
 * <CRON_SECRET>`; anything else gets a 401.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET ?? '';
  const got = request.headers.get('authorization') ?? '';
  const want = `Bearer ${secret}`;
  if (!secret || got.length !== want.length || !timingSafeEqual(Buffer.from(got), Buffer.from(want))) {
    return new Response('Unauthorized', { status: 401, headers: { 'cache-control': 'no-store' } });
  }
  const db = await getDb();
  await db.query('select 1');
  const ids = await topicsNeedingRetry(db, now());
  for (const id of ids) {
    await db.query(
      `update topics set summary_status = 'pending', summary_version = summary_version + 1, summary_requested_at = $2 where id = $1`,
      [id, now()],
    );
  }
  after(async () => {
    for (const id of ids) {
      try {
        await runSummary(db, id, { provider: providerFromEnv(), now });
      } catch {
        // counted as a failed run; tried again tomorrow
      }
    }
  });
  return Response.json({ ok: true, retrying: ids.length }, { headers: { 'cache-control': 'no-store' } });
}
