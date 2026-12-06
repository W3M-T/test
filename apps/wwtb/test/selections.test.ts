// Acceptance check 6: simultaneous selects of a fifth and a sixth leave exactly five, plus ordering
// and audit. Runs on PGlite always, and on a real Postgres 16 server too when one is installed
// (CI installs it), where the transactions really run in parallel on separate connections.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../lib/db/index.ts';
import { MSG } from '../lib/config.ts';
import { submitTopic, listTopics } from '../lib/topics.ts';
import { deselectTopic, moveSelection, selectTopic } from '../lib/selections.ts';
import { getCurrentWeek } from '../lib/weeks.ts';
import { listEvents } from '../lib/audit.ts';
import { ct, freshDb, makeMember, TZ } from './helpers.ts';
import { startRealPostgres, type RealPg } from './real-pg.ts';

const OPEN = ct('2026-12-09', '10:00:00');
const LOCKED = ct('2026-12-13', '12:00:00');

async function setup(db: Db, topicCount: number) {
  const people = [];
  for (const name of ['Jonathan', 'Jason', 'Jayce', 'Darris']) people.push(await makeMember(db, name));
  const week = await getCurrentWeek(db, OPEN, TZ);
  const topicIds: number[] = [];
  for (let i = 0; i < topicCount; i++) {
    const p = people[i % people.length]!;
    const r = await submitTopic(db, { memberId: p.id, weekId: week.id, now: OPEN, topic: { title: `Topic ${i + 1}`, description: 'd', link: '' } });
    if (!r.ok) throw new Error(r.error);
    topicIds.push(r.topicId);
  }
  return { people, week, topicIds };
}

async function picks(db: Db, weekId: number) {
  return (await db.query<{ topic_id: number; position: number }>('select topic_id, position from selections where week_id = $1 order by position', [weekId])).rows;
}

function suite(name: string, open: () => Promise<Db>) {
  describe(name, () => {
    it('two people selecting the fifth and sixth at once leave exactly five', async () => {
      const db = await open();
      const { people, week, topicIds } = await setup(db, 8);
      for (let i = 0; i < 4; i++) {
        expect((await selectTopic(db, { memberId: people[0]!.id, weekId: week.id, topicId: topicIds[i]!, now: LOCKED })).ok).toBe(true);
      }
      const results = await Promise.all([
        selectTopic(db, { memberId: people[1]!.id, weekId: week.id, topicId: topicIds[4]!, now: LOCKED }),
        selectTopic(db, { memberId: people[2]!.id, weekId: week.id, topicId: topicIds[5]!, now: LOCKED }),
      ]);
      expect(results.filter((r) => r.ok)).toHaveLength(1);
      expect(results.find((r) => !r.ok)).toEqual({ ok: false, error: MSG.fiveSelected });
      const rows = await picks(db, week.id);
      expect(rows.map((r) => r.position)).toEqual([1, 2, 3, 4, 5]);
      await db.close();
    });

    it('a burst of eight simultaneous selects from an empty board leaves exactly five, numbered 1-5', async () => {
      const db = await open();
      const { people, week, topicIds } = await setup(db, 8);
      const results = await Promise.all(
        topicIds.map((id, i) => selectTopic(db, { memberId: people[i % 4]!.id, weekId: week.id, topicId: id, now: LOCKED })),
      );
      expect(results.filter((r) => r.ok)).toHaveLength(5);
      expect(results.filter((r) => !r.ok).every((r) => !r.ok && r.error === MSG.fiveSelected)).toBe(true);
      expect((await picks(db, week.id)).map((r) => r.position)).toEqual([1, 2, 3, 4, 5]);
      await db.close();
    });
  });
}

suite('selection cap on PGlite', freshDb);

let real: RealPg | null = null;
beforeAll(async () => {
  real = await startRealPostgres();
}, 60_000);
afterAll(async () => {
  await real?.stop();
});

describe('selection cap on a real Postgres server (skipped when none is installed)', () => {
  it('runs the concurrency cases with parallel connections', async (ctx) => {
    if (!real) ctx.skip();
    for (let round = 0; round < 3; round++) {
      const db = await real!.freshDb();
      const { people, week, topicIds } = await setup(db, 8);
      for (let i = 0; i < 4; i++) await selectTopic(db, { memberId: people[0]!.id, weekId: week.id, topicId: topicIds[i]!, now: LOCKED });
      const results = await Promise.all(
        topicIds.slice(4).map((id, i) => selectTopic(db, { memberId: people[i]!.id, weekId: week.id, topicId: id, now: LOCKED })),
      );
      expect(results.filter((r) => r.ok)).toHaveLength(1);
      expect((await picks(db, week.id)).map((r) => r.position)).toEqual([1, 2, 3, 4, 5]);
      await db.close();
    }
  }, 60_000);
});

describe('selecting rules', () => {
  it('select only once locked, reorder with up/down, deselect renumbers, all audited', async () => {
    const db = await freshDb();
    const { people, week, topicIds } = await setup(db, 4);
    const me = people[1]!.id;
    expect(await selectTopic(db, { memberId: me, weekId: week.id, topicId: topicIds[0]!, now: OPEN })).toEqual({ ok: false, error: MSG.notSelecting });

    for (const id of topicIds.slice(0, 3)) await selectTopic(db, { memberId: me, weekId: week.id, topicId: id, now: LOCKED });
    expect((await picks(db, week.id)).map((r) => r.topic_id)).toEqual(topicIds.slice(0, 3));

    await moveSelection(db, { memberId: me, weekId: week.id, topicId: topicIds[2]!, direction: 'up', now: LOCKED });
    expect((await picks(db, week.id)).map((r) => r.topic_id)).toEqual([topicIds[0], topicIds[2], topicIds[1]]);
    // Moving the first up is a no-op.
    await moveSelection(db, { memberId: me, weekId: week.id, topicId: topicIds[0]!, direction: 'up', now: LOCKED });
    expect((await picks(db, week.id)).map((r) => r.topic_id)).toEqual([topicIds[0], topicIds[2], topicIds[1]]);

    await deselectTopic(db, { memberId: me, weekId: week.id, topicId: topicIds[0]!, now: LOCKED });
    expect(await picks(db, week.id)).toEqual([
      { topic_id: topicIds[2], position: 1 },
      { topic_id: topicIds[1], position: 2 },
    ]);
    const topics = await listTopics(db, week.id);
    expect(topics.find((t) => t.id === topicIds[2])?.position).toBe(1);

    const kinds = (await listEvents(db, 50)).map((e) => e.kind);
    expect(kinds.filter((k) => k === 'selected')).toHaveLength(3);
    expect(kinds).toContain('reordered');
    expect(kinds).toContain('deselected');

    // Read-only once archived (after the show).
    const after = ct('2026-12-14', '17:30:00');
    expect((await selectTopic(db, { memberId: me, weekId: week.id, topicId: topicIds[3]!, now: after })).ok).toBe(false);
    await db.close();
  });
});
