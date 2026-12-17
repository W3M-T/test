'use client';
import Link from 'next/link';
import { Fragment, useCallback, useEffect, useState } from 'react';
import { fmtDay, fmtDayTime, fmtWeekdayTime, localParts, parseLocalDateTime, toLocalDateTimeInput } from '@/lib/wwtb/time';
import type { Board, EventRow, RosterRow, Week } from '@/lib/wwtb/types';
import { avatarBackground, StatusPill } from './bits';
import { Loading } from './Board';
import { useCachedState } from '@/lib/wwtb/cache';
import { cacheKey, errorText, href, useWwtb } from './context';
import { ArrowLeft } from './icons';
import { Shell } from './Shell';

type Result = { ok: true; message?: string } | { ok: false; error: string };

async function attempt(fn: () => Promise<unknown>, message?: string): Promise<Result> {
  try {
    await fn();
    return { ok: true, message };
  } catch (e) {
    return { ok: false, error: errorText(e) };
  }
}

function Notice({ result }: { result: Result | null }) {
  if (!result) return null;
  if (!result.ok)
    return (
      <div role="alert" className="nt err">
        {result.error}
      </div>
    );
  return result.message ? (
    <div role="status" className="nt ok">
      {result.message}
    </div>
  ) : null;
}

export interface RosterActions {
  update(id: number, name: string, note: string, account: string): Promise<Result>;
  add(name: string, account: string): Promise<Result>;
  setActive(id: number, active: boolean): Promise<Result>;
  /** A new one-time team code for an unlinked row. */
  createCode(id: number): Promise<{ ok: true; code: string } | { ok: false; error: string }>;
}

/** The link that carries a team code: opening it saves the code, then sign in or sign up. */
export function codeLink(code: string, origin = 'https://wwtb.poddn.com'): string {
  return `${origin}/?code=${encodeURIComponent(code)}`;
}

function CodePanel({ shown, onDone }: { shown: { name: string; code: string } | null; onDone: () => void }) {
  const [copied, setCopied] = useState<'code' | 'link' | null>(null);
  if (!shown) return null;
  const copy = async (what: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(what === 'code' ? shown.code : codeLink(shown.code, window.location.origin));
      setCopied(what);
    } catch {
      setCopied(null);
    }
  };
  return (
    <div className="nt ok" role="status" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <b style={{ fontSize: 14 }}>Team code for {shown.name}</b>
      <span data-code style={{ fontSize: 26, fontWeight: 800, letterSpacing: '.14em', fontVariantNumeric: 'tabular-nums' }}>
        {shown.code}
      </span>
      <span style={{ fontSize: 13 }}>Shown once. Send it to {shown.name}: they sign in or create a Poddn account at wwtb.poddn.com and enter it, or just open the link. It works once.</span>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="btn bq sm" style={{ padding: '0 12px' }} onClick={() => void copy('code')}>
          {copied === 'code' ? 'Copied' : 'Copy code'}
        </button>
        <button type="button" className="btn bq sm" style={{ padding: '0 12px' }} onClick={() => void copy('link')}>
          {copied === 'link' ? 'Copied' : 'Copy link'}
        </button>
        <button type="button" className="btn bg sm" style={{ padding: '0 12px' }} onClick={onDone}>
          Done
        </button>
      </div>
    </div>
  );
}

function CodeButton({ m, actions, onCode }: { m: RosterRow; actions?: RosterActions; onCode: (name: string, code: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | undefined>();
  if (m.linked || !m.active) return null;
  return (
    <button
      type="button"
      className="btn bq sm"
      style={{ padding: '0 12px' }}
      disabled={busy || !actions}
      title={err}
      onClick={async () => {
        if (!actions) return;
        if (m.code_pending && !window.confirm(`Make a new code for ${m.name}? The old one stops working.`)) return;
        setBusy(true);
        const r = await actions.createCode(m.id);
        setBusy(false);
        if (r.ok) {
          setErr(undefined);
          onCode(m.name, r.code);
        } else setErr(r.error);
      }}
    >
      {m.code_pending ? 'New code' : 'Create code'}
    </button>
  );
}

function accountLabel(m: RosterRow): string | null {
  if (!m.linked) return null;
  return m.handle ? `@${m.handle}` : (m.email ?? 'linked');
}

function EditRow({ m, actions, onDone }: { m: RosterRow; actions?: RosterActions; onDone: () => void }) {
  const [name, setName] = useState(m.name);
  const [note, setNote] = useState(m.note ?? '');
  const [account, setAccount] = useState(m.email ?? (m.handle ? `@${m.handle}` : ''));
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <tr>
      <td colSpan={4} style={{ whiteSpace: 'normal', paddingTop: 0 }}>
        <form
          className="row-form"
          style={{ maxWidth: 640 }}
          onSubmit={async (e) => {
            e.preventDefault();
            if (!actions) return;
            setBusy(true);
            const r = await actions.update(m.id, name, note, account);
            setBusy(false);
            setResult(r);
            if (r.ok) onDone();
          }}
        >
          <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))' }}>
            <div className="fld">
              <label htmlFor={`name-${m.id}`}>Name</label>
              <input id={`name-${m.id}`} className="in" value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} autoComplete="off" />
            </div>
            <div className="fld">
              <label htmlFor={`account-${m.id}`}>Poddn account (email or @username)</label>
              <input id={`account-${m.id}`} className="in" value={account} onChange={(e) => setAccount(e.target.value)} maxLength={254} autoComplete="off" placeholder="name@example.com or @username" />
            </div>
          </div>
          <div className="fld">
            <label htmlFor={`note-${m.id}`}>
              Note <span className="t3" style={{ fontWeight: 500 }}>(optional, shown under the name)</span>
            </label>
            <input id={`note-${m.id}`} className="in" value={note} onChange={(e) => setNote(e.target.value)} maxLength={120} autoComplete="off" />
          </div>
          <p className="t3" style={{ fontSize: 13 }}>
            The account must already exist on Poddn. Clearing it removes this person’s access at once; their past topics keep their name.
          </p>
          <Notice result={result} />
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="submit" className="btn bp sm" disabled={busy}>
              {busy ? 'Saving…' : 'Save'}
            </button>
            <button type="button" className="btn bg sm" onClick={onDone}>
              Cancel
            </button>
          </div>
        </form>
      </td>
    </tr>
  );
}

function AddMember({ actions }: { actions?: RosterActions }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [account, setAccount] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div style={{ padding: '14px 22px 22px', borderTop: '1px solid rgba(255,255,255,.07)' }}>
      {!open ? (
        <button type="button" className="btn bg sm" onClick={() => setOpen(true)}>
          Add a member
        </button>
      ) : (
        <form
          className="row-form"
          style={{ marginTop: 0, maxWidth: 640 }}
          onSubmit={async (e) => {
            e.preventDefault();
            if (!actions) return;
            setBusy(true);
            const r = await actions.add(name, account);
            setBusy(false);
            setResult(r);
            if (r.ok) {
              setName('');
              setAccount('');
            }
          }}
        >
          <b style={{ fontSize: 16 }}>Add a member</b>
          <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))' }}>
            <div className="fld">
              <label htmlFor="new-name">Name</label>
              <input id="new-name" className="in" value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} autoComplete="off" />
            </div>
            <div className="fld">
              <label htmlFor="new-account">
                Poddn account <span className="t3" style={{ fontWeight: 500 }}>(can be linked later)</span>
              </label>
              <input id="new-account" className="in" value={account} onChange={(e) => setAccount(e.target.value)} maxLength={254} autoComplete="off" placeholder="name@example.com or @username" />
            </div>
          </div>
          <Notice result={result} />
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="submit" className="btn bp sm" disabled={busy}>
              {busy ? 'Adding…' : 'Add member'}
            </button>
            <button type="button" className="btn bg sm" onClick={() => setOpen(false)}>
              Close
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

function ActiveToggle({ m, actions }: { m: RosterRow; actions?: RosterActions }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | undefined>();
  if (m.is_me) return null;
  return (
    <button
      type="button"
      className="btn bq sm"
      style={{ padding: '0 12px' }}
      disabled={busy || !actions}
      title={err}
      onClick={async () => {
        if (!actions) return;
        if (m.active && !window.confirm(`Deactivate ${m.name}? They lose access at once until reactivated.`)) return;
        setBusy(true);
        const r = await actions.setActive(m.id, !m.active);
        setBusy(false);
        setErr(r.ok ? undefined : r.error);
      }}
    >
      {m.active ? 'Deactivate' : 'Reactivate'}
    </button>
  );
}

export function RosterView({ roster, tz, actions }: { roster: RosterRow[]; tz: string; actions?: RosterActions }) {
  const [editing, setEditing] = useState<number | null>(null);
  const [shown, setShown] = useState<{ name: string; code: string } | null>(null);
  const day = (iso: string) => new Intl.DateTimeFormat('en-US', { timeZone: tz, month: 'short', day: 'numeric' }).format(new Date(iso));
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: 24 }}>
      <section className="gl" style={{ flex: '999 1 720px', minWidth: 0, overflow: 'hidden' }} aria-labelledby="roster-h">
        <div style={{ padding: '22px 22px 10px', display: 'flex', flexDirection: 'column', gap: 4 }}>
          <h2 id="roster-h" style={{ fontSize: 22, fontWeight: 800, letterSpacing: '-.02em' }}>
            Roster
          </h2>
          <p className="t2" style={{ fontSize: 14 }}>
            Each row is linked to a Poddn account. Give someone a team code and their account links itself when they use it.
          </p>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table className="tb">
            <thead>
              <tr>
                <th>Name</th>
                <th>Poddn account</th>
                <th>Access</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {roster.map((m) => {
                const muted = !m.active || !m.linked;
                const sub = [m.is_admin ? 'Admin · moderator' : 'Member', m.note, m.is_me ? 'you' : null].filter(Boolean).join(' · ');
                const acct = accountLabel(m);
                return (
                  <Fragment key={m.id}>
                    <tr data-member={m.name}>
                      <td style={{ whiteSpace: 'normal' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                          <span className="av" style={{ width: 36, height: 36, fontSize: 14, background: avatarBackground(m.hue, muted) }} aria-hidden="true">
                            {m.name.charAt(0).toUpperCase()}
                          </span>
                          <div style={{ display: 'flex', flexDirection: 'column' }}>
                            <span style={{ fontWeight: 700 }}>{m.name}</span>
                            <span className="t3" style={{ fontSize: 13, whiteSpace: 'nowrap' }}>
                              {sub}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td>{acct ? <span>{acct}</span> : <span className="ph">[account needed]</span>}</td>
                      <td>
                        {!m.active ? (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }} className="t3">
                            <span className="dot" style={{ background: 'rgba(255,255,255,.4)' }} />
                            Deactivated
                          </span>
                        ) : m.linked ? (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                            <span className="dot" style={{ background: '#3ddc97' }} />
                            Active{m.linked_at ? ` · ${day(m.linked_at)}` : ''}
                          </span>
                        ) : (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                            <span className="dot" style={{ background: '#ffc145' }} />
                            {m.code_pending ? `Code sent${m.code_created_at ? ` · ${day(m.code_created_at)}` : ''} · not used yet` : 'Not linked · can’t sign in'}
                          </span>
                        )}
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                          <button type="button" className="btn bg sm" style={{ padding: '0 16px' }} onClick={() => setEditing(editing === m.id ? null : m.id)} aria-expanded={editing === m.id}>
                            {m.linked ? 'Edit' : 'Link account'}
                          </button>
                          <CodeButton m={m} actions={actions} onCode={(name, code) => setShown({ name, code })} />
                          <ActiveToggle m={m} actions={actions} />
                        </div>
                      </td>
                    </tr>
                    {editing === m.id ? <EditRow m={m} actions={actions} onDone={() => setEditing(null)} /> : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        <AddMember actions={actions} />
      </section>
      <aside className="gl" style={{ flex: '1 1 260px', minWidth: 0, padding: 22, display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span className="eb">Access</span>
          <h2 style={{ fontSize: 22, fontWeight: 800, letterSpacing: '-.02em' }}>Team codes</h2>
        </div>
        <CodePanel key={shown?.code ?? "none"} shown={shown} onDone={() => setShown(null)} />
        <p className="t2" style={{ fontSize: 14 }}>
          Create a code for each person and send it to them. They sign in, or create a Poddn account, at wwtb.poddn.com and enter the code, and their account is linked to their row. Each code works once; a new code replaces the old one.
        </p>
        <p className="t2" style={{ fontSize: 14 }}>
          You can also link an account yourself by email or username with Link account. Unlinking or deactivating removes access on their next click.
        </p>
      </aside>
    </div>
  );
}

export interface WeekActions {
  moveShow(date: string, time: string): Promise<Result>;
  reopen(untilLocal: string): Promise<Result>;
  close(): Promise<Result>;
}

export function WeekCard({ week, now, actions }: { week: Week; now: Date; actions?: WeekActions }) {
  const tz = week.tz;
  const [panel, setPanel] = useState<'move' | 'reopen' | 'close' | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const show = localParts(new Date(week.show_at), tz);
  const [date, setDate] = useState(week.show_date);
  const [time, setTime] = useState(`${String(show.hour).padStart(2, '0')}:${String(show.minute).padStart(2, '0')}`);
  const [until, setUntil] = useState(toLocalDateTimeInput(new Date(Math.max(now.getTime() + 24 * 3600_000, new Date(week.locks_at).getTime())), tz));
  const archived = week.status === 'archived';
  const run = async (fn: () => Promise<Result>) => {
    setBusy(true);
    const r = await fn();
    setBusy(false);
    setResult(r);
    if (r.ok) setPanel(null);
  };
  const toggle = (p: 'move' | 'reopen' | 'close') => () => {
    setResult(null);
    setPanel(panel === p ? null : p);
  };
  return (
    <section className="gl" style={{ flex: '1 1 440px', minWidth: 0, padding: 22, display: 'flex', flexDirection: 'column', gap: 18 }} aria-labelledby="week-h">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <h2 id="week-h" style={{ fontSize: 22, fontWeight: 800, letterSpacing: '-.02em' }}>
          This week
        </h2>
        <StatusPill status={week.status} />
      </div>
      <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '10px 20px', fontSize: 14.5 }}>
        <dt className="t3" style={{ fontWeight: 600 }}>
          {week.status === 'open' ? 'Locks at' : 'Locked at'}
        </dt>
        <dd style={{ margin: 0, fontWeight: 700 }}>{fmtDayTime(new Date(new Date(week.locks_at).getTime() - 60_000), tz)}</dd>
        <dt className="t3" style={{ fontWeight: 600 }}>
          Show
        </dt>
        <dd style={{ margin: 0, fontWeight: 700 }}>{fmtDayTime(new Date(week.show_at), tz)}</dd>
        <dt className="t3" style={{ fontWeight: 600 }}>
          Next board opens
        </dt>
        <dd style={{ margin: 0, fontWeight: 700 }}>{fmtDayTime(new Date(week.rollover_at), tz)}</dd>
      </dl>
      {!panel ? <Notice result={result} /> : null}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="btn bg sm" style={{ padding: '0 14px' }} disabled={archived} onClick={toggle('move')} aria-expanded={panel === 'move'}>
          Move show date
        </button>
        <button type="button" className="btn bg sm" style={{ padding: '0 14px' }} disabled={archived} onClick={toggle('reopen')} aria-expanded={panel === 'reopen'}>
          Reopen submissions
        </button>
        <button type="button" className="btn bg sm" style={{ padding: '0 14px' }} disabled={!!week.closed_at} onClick={toggle('close')} aria-expanded={panel === 'close'}>
          Close week now
        </button>
      </div>
      {panel === 'move' ? (
        <form className="row-form" style={{ marginTop: 0 }} onSubmit={(e) => { e.preventDefault(); if (actions) void run(() => actions.moveShow(date, time)); }}>
          <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))' }}>
            <div className="fld">
              <label htmlFor="move-date">Show date</label>
              <input id="move-date" type="date" className="in" value={date} onChange={(e) => setDate(e.target.value)} required />
            </div>
            <div className="fld">
              <label htmlFor="move-time">Show time (CT)</label>
              <input id="move-time" type="time" className="in" value={time} onChange={(e) => setTime(e.target.value)} required />
            </div>
          </div>
          <p className="t3" style={{ fontSize: 13 }}>Submissions lock at 12:00 AM two days before the show, and the next board opens at 12:00 AM the day after.</p>
          <Notice result={result} />
          <button type="submit" className="btn bp sm" style={{ alignSelf: 'flex-start' }} disabled={busy}>
            {busy ? 'Saving…' : 'Move show'}
          </button>
        </form>
      ) : null}
      {panel === 'reopen' ? (
        <form className="row-form" style={{ marginTop: 0 }} onSubmit={(e) => { e.preventDefault(); if (actions) void run(() => actions.reopen(until)); }}>
          <div className="fld">
            <label htmlFor="reopen-until">Accept topics until (CT)</label>
            <input id="reopen-until" type="datetime-local" className="in" value={until} onChange={(e) => setUntil(e.target.value)} required />
          </div>
          <p className="t3" style={{ fontSize: 13 }}>Selecting pauses while submissions are open again. Logged in the activity.</p>
          <Notice result={result} />
          <button type="submit" className="btn bp sm" style={{ alignSelf: 'flex-start' }} disabled={busy}>
            {busy ? 'Saving…' : 'Reopen'}
          </button>
        </form>
      ) : null}
      {panel === 'close' ? (
        <form className="row-form" style={{ marginTop: 0 }} onSubmit={(e) => { e.preventDefault(); if (actions) void run(() => actions.close()); }}>
          <p className="t2" style={{ fontSize: 14 }}>
            Closing archives this week now, with its current picks, and opens the next board. Use it for a holiday or a skipped show.
          </p>
          <Notice result={result} />
          <button type="submit" className="btn bz sm" style={{ alignSelf: 'flex-start', border: '1px solid rgba(255,138,140,.4)' }} disabled={busy}>
            {busy ? 'Closing…' : 'Close this week'}
          </button>
        </form>
      ) : null}
      <p className="t3" style={{ fontSize: 13 }}>
        To remove a topic, use Remove on its card on the Board.
      </p>
    </section>
  );
}

export function ActivityTable({ events, tz, now, full }: { events: EventRow[]; tz: string; now: Date; full?: boolean }) {
  const weekAgo = now.getTime() - 6 * 86_400_000;
  return (
    <div style={{ overflowX: 'auto' }}>
      <table className="tb">
        <thead>
          <tr>
            <th>When</th>
            <th>Who</th>
            <th>What</th>
          </tr>
        </thead>
        <tbody>
          {events.map((e) => {
            const at = new Date(e.at);
            const when = full || at.getTime() < weekAgo ? `${fmtDay(at, tz)} ${fmtWeekdayTime(at, tz).split(' ').slice(1).join(' ')}` : fmtWeekdayTime(at, tz);
            return (
              <tr key={e.id}>
                <td className="t3" style={{ whiteSpace: 'nowrap', fontSize: 13.5, fontWeight: 600 }}>
                  <time dateTime={e.at}>{when}</time>
                </td>
                <td style={{ fontWeight: 700 }}>{e.who}</td>
                <td className="t2" style={{ whiteSpace: 'normal' }}>
                  {e.detail}
                </td>
              </tr>
            );
          })}
          {events.length === 0 ? (
            <tr>
              <td colSpan={3} className="t3">
                Nothing yet.
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}

export function AdminView({
  roster,
  board,
  events,
  base,
  rosterActions,
  weekActions,
}: {
  roster: RosterRow[];
  board: Board;
  events: EventRow[];
  base: string;
  rosterActions?: RosterActions;
  weekActions?: WeekActions;
}) {
  const now = new Date(board.now);
  return (
    <div className="wrap" style={{ padding: '36px 32px 56px', display: 'flex', flexDirection: 'column', gap: 24 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <span className="eb">Team access</span>
        <h1 className="h1 xl">Admin</h1>
      </div>
      <RosterView roster={roster} tz={board.week.tz} actions={rosterActions} />
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: 24 }}>
        <WeekCard key={`${board.week.id}-${board.week.show_at}-${board.week.locks_at}`} week={board.week} now={now} actions={weekActions} />
        <section className="gl" style={{ flex: '1 1 480px', minWidth: 0, overflow: 'hidden' }} aria-labelledby="activity-h">
          <div style={{ padding: '22px 22px 10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
            <h2 id="activity-h" style={{ fontSize: 22, fontWeight: 800, letterSpacing: '-.02em' }}>
              Activity
            </h2>
            <Link href={href(base, '/admin/activity')} className="btn bq sm">
              View all
            </Link>
          </div>
          <ActivityTable events={events} tz={board.week.tz} now={now} />
        </section>
      </div>
    </div>
  );
}

function NotAdmin({ base }: { base: string }) {
  return (
    <div className="narrow" style={{ padding: '40px 20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
      <h1 className="h1">Admin only</h1>
      <p className="ds">Only the admin can open this page.</p>
      <Link href={href(base, '/board')} className="btn bp" style={{ alignSelf: 'flex-start' }}>
        Back to the board
      </Link>
    </div>
  );
}

export function AdminScreen() {
  const { api, me, base, signOut } = useWwtb();
  const [data, setData] = useCachedState<{ roster: RosterRow[]; board: Board; events: EventRow[] } | null>(cacheKey(me, 'admin'), null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const [roster, board, events] = await Promise.all([api.roster(), api.board(), api.events(8, 0)]);
      setData({ roster, board, events: events.rows });
      setError(null);
    } catch (e) {
      setError(errorText(e));
    }
  }, [api, setData]);
  useEffect(() => {
    // Loading data from the API once on mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (me.isAdmin) void load();
  }, [load, me.isAdmin]);
  const after = (fn: () => Promise<unknown>, message?: string) => attempt(fn, message).then(async (r) => {
    if (r.ok) await load();
    return r;
  });
  const tz = data?.board.week.tz ?? 'America/Chicago';
  const rosterActions: RosterActions = {
    update: (id, name, note, account) => after(() => api.updateMember(id, name, note, account), 'Saved.'),
    add: (name, account) => after(() => api.addMember(name, account), `Added ${name.trim()}.`),
    setActive: (id, active) => after(() => api.setActive(id, active)),
    createCode: async (id) => {
      try {
        const code = await api.createCode(id);
        await load();
        return { ok: true, code };
      } catch (e) {
        return { ok: false, error: errorText(e) };
      }
    },
  };
  const weekActions: WeekActions | undefined = data
    ? {
        moveShow: (date, time) => after(() => api.moveShow(data.board.week.id, date, time), 'Show moved.'),
        reopen: (untilLocal) => {
          const until = parseLocalDateTime(untilLocal, tz);
          if (!until) return Promise.resolve({ ok: false, error: 'Pick a date and time.' } as Result);
          return after(() => api.reopen(data.board.week.id, until.toISOString()), 'Submissions reopened.');
        },
        close: () => after(() => api.closeWeek(data.board.week.id), 'Week closed. The next board is open.'),
      }
    : undefined;
  return (
    <Shell base={base} name={me.name} hue={me.hue} email={me.email} isAdmin={me.isAdmin} active="admin" wide onSignOut={signOut}>
      {!me.isAdmin ? (
        <NotAdmin base={base} />
      ) : data ? (
        <AdminView roster={data.roster} board={data.board} events={data.events} base={base} rosterActions={rosterActions} weekActions={weekActions} />
      ) : (
        <Loading error={error} onRetry={load} />
      )}
    </Shell>
  );
}

const PAGE = 50;

export function ActivityScreen() {
  const { api, me, base, signOut } = useWwtb();
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ total: number; rows: EventRow[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setData(await api.events(PAGE, (page - 1) * PAGE));
      setError(null);
    } catch (e) {
      setError(errorText(e));
    }
  }, [api, page]);
  useEffect(() => {
    // Loading data from the API whenever the page changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (me.isAdmin) void load();
  }, [load, me.isAdmin]);
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE));
  return (
    <Shell base={base} name={me.name} hue={me.hue} email={me.email} isAdmin={me.isAdmin} active="admin" wide onSignOut={signOut}>
      {!me.isAdmin ? (
        <NotAdmin base={base} />
      ) : (
        <div className="wrap" style={{ padding: '24px 32px 56px', display: 'flex', flexDirection: 'column', gap: 20, maxWidth: 960 }}>
          <Link href={href(base, '/admin')} className="btn" style={{ alignSelf: 'flex-start', height: 44, padding: '0 8px', gap: 6, color: 'rgba(255,255,255,.76)' }}>
            <ArrowLeft />
            Admin
          </Link>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <span className="eb">Audit log</span>
            <h1 className="h1 xl">Activity</h1>
            <p className="ds">Every topic added, edited, withdrawn or removed, every select, deselect and reorder, and every roster and week change.</p>
          </div>
          {data ? (
            <section className="gl" style={{ overflow: 'hidden' }}>
              <ActivityTable events={data.rows} tz="America/Chicago" now={new Date()} full />
              <div className="pager">
                <span className="t3" style={{ fontSize: 13.5 }}>
                  Page {page} of {pages} · {data.total} events
                </span>
                <div style={{ display: 'flex', gap: 8 }}>
                  {page > 1 ? (
                    <button type="button" className="btn bg sm" onClick={() => setPage(page - 1)}>
                      Newer
                    </button>
                  ) : null}
                  {page < pages ? (
                    <button type="button" className="btn bg sm" onClick={() => setPage(page + 1)}>
                      Older
                    </button>
                  ) : null}
                </div>
              </div>
            </section>
          ) : (
            <Loading error={error} onRetry={load} />
          )}
        </div>
      )}
    </Shell>
  );
}
