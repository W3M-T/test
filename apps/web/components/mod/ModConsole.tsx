'use client';
/**
 * Moderator console: reports queue (urgent first, SLA timers), held-for-review blurbs,
 * audit log and a per-user drawer. Dense on purpose — this is a work tool.
 * Keyboard: 1/2/3 tabs · j/k move · d dismiss · r remove · a approve · w warn · s suspend · u user · Esc close.
 */
import {
  getTopic, MODERATION_SLA_HOURS, profileLinks, REPORT_REASONS, formatDuration, type ModAction, type ModLogEntry, type ModQueueItem,
  type ModTargetType,
} from '@poddn/core';
import type { User } from '@supabase/supabase-js';
import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SignInPanel } from '@/components/SignInPanel';
import { browserSupabase } from '@/lib/client-data';
import { ACTION_LABELS, ACTIONS_FOR, HELD_ACTIONS, PUNITIVE, slaLabel, SUSPEND_DAYS, USER_ACTIONS, validateModAction } from '@/lib/mod/actions';
import { createModApi, demoModApi, type ModApi } from '@/lib/mod/client';
import type { HeldItem, ModUserDetail } from '@/lib/mod/types';

type Tab = 'reports' | 'held' | 'log';
type Selected = { kind: 'report'; item: ModQueueItem } | { kind: 'held'; item: HeldItem } | null;

const reasonLabel = (id: string) => REPORT_REASONS.find((r) => r.id === id)?.label ?? id;
const ago = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h}h ago` : `${Math.round(h / 24)}d ago`;
};

// ------------------------------------------------------------------ entry: auth + role gate
export function ModConsole({ demo }: { demo: boolean }) {
  const sb = demo ? null : browserSupabase();
  const [phase, setPhase] = useState<'auth' | 'checking' | 'denied' | 'ready' | 'error'>(demo ? 'ready' : 'auth');
  const [user, setUser] = useState<User | null>(null);
  const [error, setError] = useState<string | null>(null);
  const api = useMemo<ModApi | null>(() => (demo ? demoModApi() : sb ? createModApi(sb) : null), [demo, sb]);

  const onSignedIn = useCallback((u: User) => {
    setUser(u);
    setPhase('checking');
    api!.amIModerator()
      .then((ok) => setPhase(ok ? 'ready' : 'denied'))
      .catch((e: Error) => { setError(e.message); setPhase('error'); });
  }, [api]);

  if (phase === 'ready' && api) return <ConsoleView api={api} who={demo ? 'demo moderator' : user?.email ?? 'moderator'} demo={demo} onSignOut={sb ? () => sb.auth.signOut().then(() => location.reload()) : undefined} />;

  return (
    <main className="center-wrap">
      <div className="glass form-card">
        <span className="eyebrow">Moderation</span>
        <h1>Poddn moderator console</h1>
        {phase === 'auth' && sb && <SignInPanel sb={sb} onSignedIn={onSignedIn} intro="Log in with your staff account. Only accounts with the moderator role can use this console." />}
        {phase === 'auth' && !sb && <div className="notice err">Supabase isn’t configured for this deployment.</div>}
        {phase === 'checking' && <p className="muted">Checking your role…</p>}
        {phase === 'denied' && (
          <>
            <div className="notice">You’re signed in as <b>{user?.email}</b>, but this account isn’t a moderator. If you should have access, ask an admin to grant the moderator role.</div>
            <button className="btn btn-glass" onClick={() => sb?.auth.signOut().then(() => location.reload())}>Sign out</button>
          </>
        )}
        {phase === 'error' && <div className="notice err" role="alert">{error}</div>}
      </div>
    </main>
  );
}

// ------------------------------------------------------------------ console
function ConsoleView({ api, who, demo, onSignOut }: { api: ModApi; who: string; demo: boolean; onSignOut?: () => void }) {
  const [tab, setTab] = useState<Tab>('reports');
  const [queue, setQueue] = useState<ModQueueItem[]>([]);
  const [held, setHeld] = useState<HeldItem[]>([]);
  const [log, setLog] = useState<ModLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [drawer, setDrawer] = useState<string | null>(null);
  const [flash, setFlash] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const actRef = useRef<((a: ModAction) => void) | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [q, h, l] = await Promise.all([api.queue(), api.held(), api.log()]);
      setQueue([...q].sort((a, b) => Number(b.urgent) - Number(a.urgent) || +new Date(a.first_reported_at) - +new Date(b.first_reported_at)));
      setHeld(h);
      setLog(l);
    } catch (e) {
      setFlash({ kind: 'err', text: (e as Error).message });
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => { void load(); }, [load]);

  const list = tab === 'reports' ? queue : tab === 'held' ? held : [];
  const index = Math.min(selectedIndex, Math.max(0, list.length - 1));
  const selected: Selected = tab === 'reports' && queue[index] ? { kind: 'report', item: queue[index]! }
    : tab === 'held' && held[index] ? { kind: 'held', item: held[index]! } : null;

  const done = async (text: string) => {
    setFlash({ kind: 'ok', text });
    await load();
  };

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === '1') setTab('reports');
      else if (k === '2') setTab('held');
      else if (k === '3') setTab('log');
      else if (k === 'j') setSelectedIndex((i) => Math.min(i + 1, Math.max(0, list.length - 1)));
      else if (k === 'k') setSelectedIndex((i) => Math.max(0, i - 1));
      else if (k === 'escape') setDrawer(null);
      else if (k === 'u' && selected) setDrawer(selected.item.author?.id ?? null);
      else {
        const map: Record<string, ModAction> = { d: 'dismiss', r: 'remove', a: 'approve', w: 'warn', s: 'suspend' };
        if (map[k] && actRef.current) actRef.current(map[k]!);
        else return;
      }
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [list.length, selected]);

  const urgent = queue.filter((q) => q.urgent).length;
  const overdue = queue.filter((q) => slaLabel(q.first_reported_at, MODERATION_SLA_HOURS).overdue).length;

  return (
    <div className="mod">
      <header className="mod-top">
        <div className="mod-title">
          <b>Poddn moderation</b>
          {demo && <span className="mod-demo">DEMO FIXTURES — not real users or reports</span>}
        </div>
        <nav className="mod-tabs" role="tablist" aria-label="Queues">
          <button role="tab" aria-selected={tab === 'reports'} className={tab === 'reports' ? 'on' : ''} onClick={() => { setTab('reports'); setSelectedIndex(0); }}>
            Reports <span className="mod-count">{queue.length}</span>{urgent > 0 && <span className="mod-count urgent">{urgent}<span className="mod-long"> urgent</span></span>}
          </button>
          <button role="tab" aria-selected={tab === 'held'} className={tab === 'held' ? 'on' : ''} onClick={() => { setTab('held'); setSelectedIndex(0); }}>
            Held<span className="mod-long"> for review</span> <span className="mod-count">{held.length}</span>
          </button>
          <button role="tab" aria-selected={tab === 'log'} className={tab === 'log' ? 'on' : ''} onClick={() => setTab('log')}>Log</button>
        </nav>
        <div className="mod-who">
          {overdue > 0 && <span className="mod-count urgent">{overdue} past SLA</span>}
          <span className="faint">{who}</span>
          <button className="btn btn-glass btn-sm" onClick={() => void load()} disabled={loading}>{loading ? 'Loading…' : 'Refresh'}</button>
          {onSignOut && <button className="btn btn-glass btn-sm" onClick={onSignOut}>Sign out</button>}
        </div>
      </header>

      {flash && (
        <div className={`notice ${flash.kind} mod-flash`} role="status" onAnimationEnd={() => undefined}>
          {flash.text}
          <button className="mod-x" onClick={() => setFlash(null)} aria-label="Dismiss">×</button>
        </div>
      )}

      {tab === 'log' ? (
        <LogTable log={log} onUser={(id) => setDrawer(id)} />
      ) : (
        <div className="mod-body">
          <aside className="mod-list" aria-label={tab === 'reports' ? 'Reports' : 'Held pods'}>
            {list.length === 0 && !loading && (
              <div className="mod-empty">{tab === 'reports' ? 'Queue clear. Nice.' : 'Nothing waiting for review.'}</div>
            )}
            {tab === 'reports' && queue.map((q, i) => <QueueRow key={`${q.target_type}:${q.target_id}`} item={q} active={i === index} onClick={() => setSelectedIndex(i)} />)}
            {tab === 'held' && held.map((h, i) => <HeldRow key={h.id} item={h} active={i === index} onClick={() => setSelectedIndex(i)} />)}
          </aside>
          <section className="mod-detail">
            {selected ? (
              <Detail key={selected.kind === 'report' ? `${selected.item.target_type}:${selected.item.target_id}` : selected.item.id}
                selected={selected} api={api} onUser={(id) => setDrawer(id)} onDone={done}
                onError={(text) => setFlash({ kind: 'err', text })} actRef={actRef} />
            ) : (
              <div className="mod-empty">Select an item. Shortcuts: <kbd>j</kbd>/<kbd>k</kbd> move, <kbd>d</kbd> dismiss, <kbd>r</kbd> remove, <kbd>a</kbd> approve, <kbd>w</kbd> warn, <kbd>s</kbd> suspend, <kbd>u</kbd> user.</div>
            )}
          </section>
        </div>
      )}

      {drawer && <UserDrawer api={api} profileId={drawer} onClose={() => setDrawer(null)} onDone={done} onError={(text) => setFlash({ kind: 'err', text })} />}
    </div>
  );
}

// ------------------------------------------------------------------ list rows
function Sla({ at }: { at: string }) {
  const s = slaLabel(at, MODERATION_SLA_HOURS);
  return (
    <span className={`mod-sla${s.overdue ? ' overdue' : s.ratio > 0.75 ? ' soon' : ''}`} title={`SLA ${MODERATION_SLA_HOURS}h from first report`}>
      <i style={{ width: `${Math.round(s.ratio * 100)}%` }} />
      {s.text}
    </span>
  );
}

function QueueRow({ item, active, onClick }: { item: ModQueueItem; active: boolean; onClick: () => void }) {
  const t = item.target as Record<string, unknown>;
  const preview = String(t.title ?? t.body ?? t.bio ?? t.display_name ?? '');
  return (
    <button className={`mod-row${active ? ' on' : ''}${item.urgent ? ' urgent' : ''}`} onClick={onClick} aria-current={active}>
      <span className="mod-row-top">
        <span className={`mod-type ${item.target_type}`}>{item.target_type}</span>
        {item.urgent && <span className="mod-badge urgent">Urgent</span>}
        {t.is_anonymous === true && <span className="mod-badge anon">Anonymous</span>}
        <span className="mod-reports">{item.report_count} report{item.report_count === 1 ? '' : 's'}</span>
      </span>
      <span className="mod-preview">{preview || '(no text)'}</span>
      <span className="mod-row-bottom">
        <span className="faint">{item.reasons.map(reasonLabel).join(' · ')}</span>
        <Sla at={item.first_reported_at} />
      </span>
    </button>
  );
}

function HeldRow({ item, active, onClick }: { item: HeldItem; active: boolean; onClick: () => void }) {
  return (
    <button className={`mod-row${active ? ' on' : ''}`} onClick={onClick} aria-current={active}>
      <span className="mod-row-top">
        <span className="mod-type blurb">held</span>
        {item.is_anonymous && <span className="mod-badge anon">Anonymous</span>}
        <span className="mod-reports">{ago(item.created_at)}</span>
      </span>
      <span className="mod-preview">{item.title ?? item.transcript ?? '(untitled)'}</span>
      <span className="mod-row-bottom"><span className="faint">{item.held_reason ?? 'Awaiting review'}</span></span>
    </button>
  );
}

// ------------------------------------------------------------------ detail + actions
function Detail({
  selected, api, onUser, onDone, onError, actRef,
}: {
  selected: NonNullable<Selected>;
  api: ModApi;
  onUser: (id: string) => void;
  onDone: (text: string) => Promise<void>;
  onError: (text: string) => void;
  actRef: RefObject<((a: ModAction) => void) | null>;
}) {
  const isReport = selected.kind === 'report';
  const targetType: ModTargetType = isReport ? selected.item.target_type : 'blurb';
  const targetId = isReport ? selected.item.target_id : selected.item.id;
  const t: Record<string, unknown> = isReport ? (selected.item.target as Record<string, unknown>) : (selected.item as unknown as Record<string, unknown>);
  const author = selected.item.author;
  // Restore only makes sense for content that is currently removed / hidden.
  const restorable = t.status === 'removed' || (typeof t.hidden_at === 'string' && t.hidden_at !== '');
  const actions = (isReport ? ACTIONS_FOR[targetType] : HELD_ACTIONS).filter((a) => a !== 'restore' || restorable);
  const anonymous = t.is_anonymous === true;
  const hasAudio = targetType === 'blurb' && (isReport ? t.has_audio !== false : true);
  const audioBlurbId = targetType === 'blurb' ? targetId : typeof t.blurb_id === 'string' ? t.blurb_id : null;

  return (
    <article className="mod-card">
      <div className="mod-card-head">
        <span className={`mod-type ${targetType}`}>{isReport ? targetType : 'held pod'}</span>
        {anonymous && <span className="mod-badge anon" title="The public sees “Anonymous”. You see the real account.">Anonymous to the public</span>}
        {typeof t.status === 'string' && <span className="mod-badge">{t.status}</span>}
        {typeof t.topic === 'string' && <span className="mod-badge">{getTopic(t.topic)?.name ?? t.topic}</span>}
        {typeof t.duration_ms === 'number' && <span className="faint">{formatDuration(t.duration_ms)}</span>}
        {isReport && <Sla at={selected.item.first_reported_at} />}
      </div>

      {typeof t.title === 'string' && <h2 className="mod-h">“{t.title}”</h2>}
      {typeof t.handle === 'string' && targetType === 'profile' && <h2 className="mod-h">@{t.handle}</h2>}
      {typeof t.body === 'string' && <blockquote className="mod-quote">{t.body}</blockquote>}
      {typeof t.blurb_title === 'string' && <p className="faint" style={{ margin: 0 }}>On: “{t.blurb_title}”</p>}
      {typeof t.bio === 'string' && <p className="mod-text"><span className="faint">Bio: </span>{t.bio}</p>}
      {targetType === 'profile' && <ModLinks profile={t} />}
      {typeof t.caption === 'string' && t.caption && <p className="mod-text"><span className="faint">Caption: </span>{t.caption}</p>}
      {hasAudio && audioBlurbId && <ModAudio api={api} blurbId={audioBlurbId} demoUrl={!isReport ? selected.item.demo_audio_url ?? null : null} />}
      {typeof t.transcript === 'string' && (
        <details className="mod-transcript" open>
          <summary>Transcript</summary>
          <p>{t.transcript}</p>
        </details>
      )}
      {!isReport && selected.item.moderation && (
        <details className="mod-transcript" open>
          <summary>Automated moderation{selected.item.held_reason ? ` — ${selected.item.held_reason}` : ''}</summary>
          <pre>{JSON.stringify(selected.item.moderation, null, 2)}</pre>
        </details>
      )}

      {isReport && (
        <div className="mod-section">
          <h3>Reports ({selected.item.report_count})</h3>
          <div className="mod-chips">{selected.item.reasons.map((r) => <span key={r} className="mod-badge">{reasonLabel(r)}</span>)}</div>
          {selected.item.details.length > 0 && (
            <ul className="mod-details">{selected.item.details.map((d, i) => <li key={i}>“{d}”</li>)}</ul>
          )}
          <p className="faint" style={{ margin: 0, fontSize: 13 }}>First reported {ago(selected.item.first_reported_at)}</p>
        </div>
      )}

      {author && (
        <div className="mod-section mod-author">
          <div>
            <b>@{author.handle}</b>
            <div className="mod-chips" style={{ marginTop: 6 }}>
              <span className="mod-badge">{author.strikes} strike{author.strikes === 1 ? '' : 's'}</span>
              {author.suspended_until && <span className="mod-badge warn">Suspended until {new Date(author.suspended_until).toLocaleDateString()}</span>}
              {author.banned && <span className="mod-badge urgent">Banned</span>}
            </div>
          </div>
          <button className="btn btn-glass btn-sm" onClick={() => onUser(author.id)}>Open user (u)</button>
        </div>
      )}

      <ActionPanel actions={actions} targetType={targetType} targetId={targetId} api={api} onDone={onDone} onError={onError} actRef={actRef} />
    </article>
  );
}

function ActionPanel({
  actions, targetType, targetId, api, onDone, onError, actRef,
}: {
  actions: readonly ModAction[];
  targetType: ModTargetType;
  targetId: string;
  api: ModApi;
  onDone: (text: string) => Promise<void>;
  onError: (text: string) => void;
  actRef?: RefObject<((a: ModAction) => void) | null>;
}) {
  const [reason, setReason] = useState('');
  const [days, setDays] = useState<number>(7);
  const [busy, setBusy] = useState<ModAction | null>(null);
  const [confirmBan, setConfirmBan] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const reasonRef = useRef<HTMLTextAreaElement>(null);

  const run = useCallback(async (action: ModAction) => {
    if (!actions.includes(action)) return;
    const input = { action, targetType, targetId, reason, days };
    const problem = validateModAction(input);
    if (problem) {
      setHint(problem);
      reasonRef.current?.focus();
      return;
    }
    if (action === 'ban' && !confirmBan) {
      setConfirmBan(true);
      setHint('Press Ban again to confirm. Bans are permanent and hide all of this account’s content.');
      return;
    }
    setBusy(action);
    setHint(null);
    try {
      await api.act(input);
      setReason('');
      setConfirmBan(false);
      await onDone(`${ACTION_LABELS[action]} — done.`);
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }, [actions, targetType, targetId, reason, days, confirmBan, api, onDone, onError]);

  useEffect(() => {
    if (!actRef) return;
    actRef.current = (a) => void run(a);
    return () => { actRef.current = null; };
  }, [actRef, run]);

  const needsReason = actions.some((a) => PUNITIVE.includes(a));
  return (
    <div className="mod-actions">
      {needsReason && (
        <textarea
          ref={reasonRef}
          className="input mod-reason"
          placeholder="Reason (required for remove / warn / suspend / ban — the user sees a summary)"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={2}
          maxLength={500}
          aria-label="Reason"
        />
      )}
      <div className="mod-buttons">
        {actions.map((a) => (
          <span key={a} className="mod-btn-wrap">
            {a === 'suspend' && (
              <select className="mod-days" value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Suspension length">
                {SUSPEND_DAYS.map((d) => <option key={d} value={d}>{d} day{d === 1 ? '' : 's'}</option>)}
              </select>
            )}
            <button
              className={`btn btn-sm ${a === 'ban' || a === 'remove' ? 'mod-danger' : a === 'approve' || a === 'restore' || a === 'unsuspend' ? 'btn-primary' : 'btn-glass'}${a === 'ban' && confirmBan ? ' confirm' : ''}`}
              disabled={busy !== null}
              onClick={() => void run(a)}
            >
              {busy === a ? '…' : a === 'ban' && confirmBan ? 'Confirm ban' : ACTION_LABELS[a]}
            </button>
          </span>
        ))}
      </div>
      {hint && <div className="notice err" role="alert">{hint}</div>}
    </div>
  );
}

function ModAudio({ api, blurbId, demoUrl }: { api: ModApi; blurbId: string; demoUrl: string | null }) {
  const [url, setUrl] = useState<string | null>(demoUrl);
  const [state, setState] = useState<'idle' | 'loading' | 'none' | 'error'>(demoUrl ? 'idle' : 'loading');
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (demoUrl) return;
    let cancelled = false;
    api.audioUrl(blurbId)
      .then((u) => { if (!cancelled) { setUrl(u); setState(u ? 'idle' : 'none'); } })
      .catch((e: Error) => { if (!cancelled) { setErr(e.message); setState('error'); } });
    return () => { cancelled = true; };
  }, [api, blurbId, demoUrl]);
  if (state === 'loading') return <p className="faint" style={{ margin: 0 }}>Loading audio…</p>;
  if (state === 'none') return <p className="faint" style={{ margin: 0 }}>No audio stored.</p>;
  if (state === 'error') return <div className="notice err">{err}</div>;
  return <audio className="mod-audio" controls preload="none" src={url ?? undefined} />;
}

// ------------------------------------------------------------------ log + user drawer
function LogTable({ log, onUser }: { log: ModLogEntry[]; onUser: (id: string) => void }) {
  return (
    <div className="mod-log">
      <table>
        <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Target</th><th>Reason</th></tr></thead>
        <tbody>
          {log.length === 0 && <tr><td colSpan={5} className="faint">No actions yet.</td></tr>}
          {log.map((e) => (
            <tr key={e.id}>
              <td>{ago(e.created_at)}</td>
              <td>{e.moderator ? `@${e.moderator.handle}` : <span className="mod-badge">automated</span>}</td>
              <td><span className={`mod-badge${e.action === 'ban' || e.action === 'auto_remove' ? ' urgent' : ''}`}>{e.action}</span></td>
              <td>
                {e.target_type === 'profile'
                  ? <button className="mod-link" onClick={() => onUser(e.target_id)}>profile {e.target_id.slice(0, 8)}</button>
                  : <span className="faint">{e.target_type} {e.target_id.slice(0, 8)}</span>}
              </td>
              <td>{e.reason ?? <span className="faint">—</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function UserDrawer({
  api, profileId, onClose, onDone, onError,
}: {
  api: ModApi;
  profileId: string;
  onClose: () => void;
  onDone: (text: string) => Promise<void>;
  onError: (text: string) => void;
}) {
  const [detail, setDetail] = useState<ModUserDetail | null | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    setDetail(undefined);
    api.user(profileId).then((d) => { if (!cancelled) setDetail(d); }).catch((e: Error) => { if (!cancelled) { setDetail(null); onError(e.message); } });
    return () => { cancelled = true; };
  }, [api, profileId, onError]);

  return (
    <div className="mod-drawer-wrap" onClick={onClose}>
      <aside className="glass mod-drawer" role="dialog" aria-label="User" onClick={(e) => e.stopPropagation()}>
        <button className="mod-x" onClick={onClose} aria-label="Close">×</button>
        {detail === undefined && <p className="muted">Loading…</p>}
        {detail === null && <p className="muted">User not found.</p>}
        {detail && (
          <>
            <h2 className="mod-h" style={{ marginBottom: 0 }}>@{detail.profile.handle}</h2>
            <div className="faint">Joined {new Date(detail.profile.created_at).toLocaleDateString()}{detail.role && detail.role !== 'user' ? ` · ${detail.role}` : ''}</div>
            {detail.profile.bio && <p className="mod-text">{detail.profile.bio}</p>}
            <ModLinks profile={detail.profile} />
            <div className="mod-chips">
              <span className="mod-badge">{detail.strikes ?? 0} strike{(detail.strikes ?? 0) === 1 ? '' : 's'}</span>
              {detail.suspended_until && <span className="mod-badge warn">Suspended until {new Date(detail.suspended_until).toLocaleDateString()}</span>}
              {detail.banned_at && <span className="mod-badge urgent">Banned</span>}
              {typeof detail.profile.follower_count === 'number' && <span className="mod-badge">{detail.profile.follower_count} followers</span>}
            </div>
            <ActionPanel actions={USER_ACTIONS.filter((a) => a !== 'unsuspend' || !!detail.suspended_until || !!detail.banned_at)} targetType="profile" targetId={detail.profile.id} api={api} onDone={async (t) => { await onDone(t); onClose(); }} onError={onError} />
            {!!detail.blurbs?.length && (
              <div className="mod-section">
                <h3>Recent pods</h3>
                <ul className="mod-mini">{detail.blurbs.map((b) => <li key={b.id}>{b.is_anonymous && <span className="mod-badge anon">anon</span>} {b.title ?? '(untitled)'} <span className="faint">· {b.status} · {ago(b.created_at)}</span></li>)}</ul>
              </div>
            )}
            {!!detail.comments?.length && (
              <div className="mod-section">
                <h3>Recent comments</h3>
                <ul className="mod-mini">{detail.comments.map((c) => <li key={c.id}>“{c.body}” <span className="faint">{c.hidden_at ? '· hidden' : ''} · {ago(c.created_at)}</span></li>)}</ul>
              </div>
            )}
            {!!detail.reports?.length && (
              <div className="mod-section">
                <h3>Reports against them</h3>
                <ul className="mod-mini">{detail.reports.map((r) => <li key={r.id}>{reasonLabel(r.reason)} <span className="faint">· {r.target_type} · {r.status ?? ''} · {ago(r.created_at)}</span></li>)}</ul>
              </div>
            )}
            {!!detail.actions?.length && (
              <div className="mod-section">
                <h3>History</h3>
                <ul className="mod-mini">{detail.actions.map((a) => <li key={a.id}><span className="mod-badge">{a.action}</span> {a.reason ?? ''} <span className="faint">· {a.moderator ? `@${a.moderator.handle}` : 'automated'} · {ago(a.created_at)}</span></li>)}</ul>
              </div>
            )}
          </>
        )}
      </aside>
    </div>
  );
}

/**
 * The website and socials on a profile, spelled out in full so a moderator sees exactly where
 * each one goes. "Clear profile" removes them along with the bio and photo.
 */
function ModLinks({ profile }: { profile: { website?: unknown; socials?: unknown } }) {
  const links = profileLinks(profile);
  if (links.length === 0) return null;
  return (
    <ul className="mod-links">
      {links.map((l) => (
        <li key={l.key}>
          <span className="faint">{l.name}: </span>
          <a href={l.url} target="_blank" rel="nofollow ugc noopener noreferrer">{l.url}</a>
        </li>
      ))}
    </ul>
  );
}
