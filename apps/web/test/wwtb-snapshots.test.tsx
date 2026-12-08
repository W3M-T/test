// Writes the WWTB screens, rendered from fixtures with the real stylesheets, to static HTML files
// for a visual check against docs/wwtb/design (run with WWTB_SNAPSHOT_DIR set; skipped otherwise).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it } from 'vitest';
import { AdminView } from '@/components/wwtb/Admin';
import { BoardView } from '@/components/wwtb/Board';
import { SignInCard } from '@/components/wwtb/Gate';
import { GradientDefs } from '@/components/wwtb/icons';
import { PastListView, RundownView } from '@/components/wwtb/Rundown';
import { Shell } from '@/components/wwtb/Shell';
import { TopicForm } from '@/components/wwtb/TopicForm';
import { picksOf } from '@/lib/wwtb/util';
import { boardFixture, eventsFixture, pastWeeksFixture, rosterFixture } from './wwtb-fixtures';

const dir = process.env.WWTB_SNAPSHOT_DIR;
const css = [path.join(__dirname, '../app/globals.css'), path.join(__dirname, '../app/wwtb/wwtb.css')].map((f) => readFileSync(f, 'utf8')).join('\n');

function page(name: string, el: ReactElement) {
  const html = `<!doctype html><html lang="en" style="--font-sans:'Plus Jakarta Sans';--bg:#050505;--text-2:rgba(255,255,255,.76);--text-3:rgba(255,255,255,.58);--glass:rgba(255,255,255,.06);--glass-border:rgba(255,255,255,.13);--grad:linear-gradient(100deg,#11e8f9,#0094f2);--on-accent:#00131f">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<style>${css}</style></head><body>${renderToStaticMarkup(<><GradientDefs />{el}</>)}</body></html>`;
  writeFileSync(path.join(dir!, `${name}.html`), html);
}

const noop = async () => {};
const actions = { select: noop, deselect: noop, withdraw: noop, retry: noop, remove: noop, vote: noop };
const rosterActions = { update: async () => ({ ok: true as const }), add: async () => ({ ok: true as const }), setActive: async () => ({ ok: true as const }), createCode: async () => ({ ok: true as const, code: 'ABCD-EFGH' }) };

const shell = (b: ReturnType<typeof boardFixture>, active: 'board' | 'rundown' | 'past' | 'admin', el: ReactElement, wide = false) => (
  <Shell base="" name={b.me.name} hue={b.me.hue} isAdmin={b.me.is_admin} active={active} wide={wide}>
    {el}
  </Shell>
);

describe.skipIf(!dir)('WWTB snapshots', () => {
  it('writes HTML', () => {
    mkdirSync(dir!, { recursive: true });
    page('signin', <SignInCard sb={null} onSignedIn={() => {}} />);
    const open = boardFixture('open');
    open.topics = open.topics.map((t, i) => ({ ...t, votes: [1, 3, 0, 2][i] ?? 0, voter_ids: [[2], [1, 2, 4], [], [3, 4]][i] ?? [] }));
    page('board-open', shell(open, 'board', <BoardView board={open} base="" filter={{ kind: 'all' }} actions={actions} />, true));
    const locked = boardFixture('locked');
    page('board-locked', shell(locked, 'board', <BoardView board={locked} base="" filter={{ kind: 'all' }} actions={actions} />, true));
    page('add-topic', shell(open, 'board', <TopicForm mode="new" base="" cutoffText="Friday 11:59 PM" heading="Add a topic" subline="Closes Friday 11:59 PM · 1 of 20 used" initial={{ title: 'Is the group chat replacing the dinner party?', description: 'Friends now plan, argue and gossip in group chats. Does anything real get lost when the table disappears?', link: '' }} onSave={async () => {}} />));
    const full = { ...locked, topics: locked.topics.map((t, i) => ({ ...t, position: [3, null, 4, 5, 1, null, 2][i] ?? null })) };
    page('rundown', shell(full, 'rundown', <div className="narrow" style={{ maxWidth: 760 }}><RundownView week={full.week} picks={picksOf(full.topics)} now={new Date(full.now)} changeHref="/" onMove={async () => {}} /></div>));
    page('past', shell(open, 'past', <PastListView weeks={pastWeeksFixture()} base="" />));
    page('admin', shell(locked, 'admin', <AdminView roster={rosterFixture()} board={locked} events={eventsFixture()} base="" rosterActions={rosterActions} />, true));
  });
});
