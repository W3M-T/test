'use client';
import Link from 'next/link';
import { useState } from 'react';
import { fmtWeekdayTime } from '@/lib/wwtb/time';
import type { Topic } from '@/lib/wwtb/types';
import { MAX_SUMMARY_RUNS, safeHref, siteName, summaryView } from '@/lib/wwtb/util';
import { Avatar } from './bits';
import { errorText, href } from './context';
import { External, Wave } from './icons';

export type CardMode = 'open' | 'locked' | 'archived';

/** What a card can do. Each throws with the database's message when it's refused. */
export interface CardActions {
  select(t: Topic): Promise<void>;
  deselect(t: Topic): Promise<void>;
  withdraw(t: Topic): Promise<void>;
  retry(t: Topic): Promise<void>;
  remove(t: Topic, reason: string): Promise<void>;
  /** Thumbs-up on or off. */
  vote(t: Topic, on: boolean): Promise<void>;
}

/** Runs an action with a busy flag and an inline error. */
function useRun() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

function Err({ error }: { error: string | null }) {
  return error ? (
    <p role="alert" className="err-inline">
      {error}
    </p>
  ) : null;
}

export function TopicLink({ link }: { link: string | null }) {
  const h = safeHref(link);
  if (!h) return null;
  return (
    <a className="lk" href={h} target="_blank" rel="noopener noreferrer nofollow">
      {siteName(h)} <External />
    </a>
  );
}

export function SummaryBox({ topic, now, onRetry }: { topic: Topic; now: Date; onRetry?: () => Promise<void> }) {
  const view = summaryView(topic, now);
  const { busy, error, run } = useRun();
  const note =
    view === 'pending' ? 'Summarizing…' : view === 'ready' && topic.summary_note === 'description_only' && topic.link ? 'link couldn’t be read' : null;
  return (
    <div className="ai" style={view === 'unavailable' ? { gap: 10 } : undefined}>
      <div className="top">
        <span className="lb">
          <Wave />
          AI summary
        </span>
        {note ? <span className="nb">{note}</span> : null}
      </div>
      {view === 'pending' ? (
        <>
          <div className="sk" />
          <div className="sk" style={{ width: '70%' }} />
        </>
      ) : view === 'ready' ? (
        <p>{topic.summary}</p>
      ) : (
        <>
          <p>Summary unavailable.</p>
          {onRetry && topic.summary_runs < MAX_SUMMARY_RUNS ? (
            <button type="button" className="btn bg sm" style={{ alignSelf: 'flex-start' }} disabled={busy} onClick={() => run(onRetry)}>
              {busy ? 'Retrying…' : 'Retry'}
            </button>
          ) : null}
          <Err error={error} />
        </>
      )}
    </div>
  );
}

function SelectButton({ topic, full, actions }: { topic: Topic; full: boolean; actions?: CardActions }) {
  const { busy, error, run } = useRun();
  const selected = topic.position !== null;
  const blocked = !selected && full;
  const style: React.CSSProperties = blocked
    ? { background: 'rgba(255,255,255,.04)', border: '1px solid rgba(255,255,255,.08)', color: 'rgba(255,255,255,.5)', opacity: 1 }
    : {};
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 'auto' }}>
      <button
        type="button"
        className={`btn bw selbtn ${selected ? 'bp' : blocked ? '' : 'bg'}`}
        style={style}
        disabled={blocked || busy || !actions}
        aria-pressed={selected}
        title={selected ? 'Click to deselect' : undefined}
        onClick={() => actions && run(() => (selected ? actions.deselect(topic) : actions.select(topic)))}
      >
        {selected ? `Selected · ${topic.position}` : blocked ? 'Five already selected' : 'Select'}
      </button>
      <Err error={error} />
    </div>
  );
}

/** Who gave the thumbs-ups, "you" first. */
export function votersLine(topic: Topic, viewerMemberId: number | null, nameOf?: (id: number) => string | undefined): string {
  const ids = topic.voter_ids ?? [];
  const names = ids.filter((id) => id !== viewerMemberId).map((id) => nameOf?.(id)).filter((n): n is string => !!n);
  if (viewerMemberId !== null && ids.includes(viewerMemberId)) names.unshift('you');
  return names.join(', ');
}

/** 👍 and the count. A button while the board is open (for people on the roster), otherwise just the count. */
function Thumbs({
  topic,
  viewerMemberId,
  canVote,
  nameOf,
  actions,
}: {
  topic: Topic;
  viewerMemberId: number | null;
  canVote: boolean;
  nameOf?: (id: number) => string | undefined;
  actions?: CardActions;
}) {
  const [optimistic, setOptimistic] = useState<{ on: boolean; count: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const voters = topic.voter_ids ?? [];
  const on = optimistic ? optimistic.on : viewerMemberId !== null && voters.includes(viewerMemberId);
  const count = optimistic ? optimistic.count : (topic.votes ?? voters.length);
  const who = optimistic ? '' : votersLine(topic, viewerMemberId, nameOf);
  const noun = count === 1 ? 'thumbs-up' : 'thumbs-ups';
  if (!canVote || !actions) {
    if (count === 0) return null;
    return (
      <div className="thumbs">
        <span className="thumb ro" aria-label={`${count} ${noun}`} title={who || undefined}>
          <span aria-hidden="true">👍</span> {count}
        </span>
        {who ? <span className="thumbs-who">{who}</span> : null}
      </div>
    );
  }
  const toggle = async () => {
    const next = !on;
    setError(null);
    setOptimistic({ on: next, count: Math.max(0, count + (next ? 1 : -1)) });
    try {
      await actions.vote(topic, next);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setOptimistic(null);
    }
  };
  return (
    <div className="thumbs-wrap">
      <div className="thumbs">
        <button
          type="button"
          className={`thumb${on ? ' on' : ''}`}
          aria-pressed={on}
          aria-label={`Thumbs-up “${topic.title}” (${count} ${noun})`}
          title={on ? 'Click to take back your thumbs-up' : 'Thumbs-up to push it up the board'}
          disabled={optimistic !== null}
          onClick={() => void toggle()}
        >
          <span aria-hidden="true">👍</span> {count}
        </button>
        {who ? <span className="thumbs-who">{who}</span> : null}
      </div>
      <Err error={error} />
    </div>
  );
}

function OwnerActions({ topic, base, actions }: { topic: Topic; base: string; actions?: CardActions }) {
  const [confirming, setConfirming] = useState(false);
  const { busy, error, run } = useRun();
  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', paddingTop: 12, borderTop: '1px solid rgba(255,255,255,.08)' }}>
      {!confirming ? (
        <>
          <Link href={href(base, `/edit/${topic.id}`)} className="btn bg sm">
            Edit
          </Link>
          <button type="button" className="btn bz sm" onClick={() => setConfirming(true)}>
            Withdraw
          </button>
        </>
      ) : (
        <>
          <button type="button" className="btn bz sm" disabled={busy} onClick={() => actions && run(() => actions.withdraw(topic))}>
            {busy ? 'Withdrawing…' : 'Confirm withdraw'}
          </button>
          <button type="button" className="btn bq sm" onClick={() => setConfirming(false)}>
            Keep
          </button>
        </>
      )}
      <Err error={error} />
    </div>
  );
}

function RemoveTopic({ topic, actions, divider }: { topic: Topic; actions?: CardActions; divider: boolean }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const { busy, error, run } = useRun();
  return (
    <div style={{ display: 'flex', flexDirection: 'column', paddingTop: divider ? 12 : 0, borderTop: divider ? '1px solid rgba(255,255,255,.08)' : undefined }}>
      {!open ? (
        <button type="button" className="btn bz sm" style={{ alignSelf: 'flex-start' }} onClick={() => setOpen(true)} aria-label={`Remove “${topic.title}”`}>
          Remove
        </button>
      ) : (
        <form
          className="row-form"
          style={{ marginTop: 0 }}
          onSubmit={(e) => {
            e.preventDefault();
            if (actions) void run(() => actions.remove(topic, reason));
          }}
        >
          <div className="fld">
            <label htmlFor={`reason-${topic.id}`}>
              Reason <span className="t3" style={{ fontWeight: 500 }}>(optional, shown in the activity log)</span>
            </label>
            <input id={`reason-${topic.id}`} className="in" maxLength={200} autoComplete="off" value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="submit" className="btn bz sm" style={{ border: '1px solid rgba(255,138,140,.4)' }} disabled={busy}>
              {busy ? 'Removing…' : 'Remove topic'}
            </button>
            <button type="button" className="btn bq sm" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
          <Err error={error} />
        </form>
      )}
    </div>
  );
}

export function TopicCard({
  topic,
  mode,
  viewerMemberId,
  isAdmin,
  full,
  now,
  tz,
  base,
  actions,
  topRank = null,
  nameOf,
}: {
  topic: Topic;
  mode: CardMode;
  viewerMemberId: number | null;
  isAdmin: boolean;
  full: boolean;
  now: Date;
  tz: string;
  base: string;
  actions?: CardActions;
  /** 1-5 while the board is open and this topic is in the top five by thumbs-ups. */
  topRank?: number | null;
  /** Roster names, for "who gave thumbs-ups". */
  nameOf?: (id: number) => string | undefined;
}) {
  const own = viewerMemberId !== null && topic.member_id === viewerMemberId;
  const selected = topic.position !== null;
  const canAct = viewerMemberId !== null;
  return (
    <article className={`tc${selected && mode !== 'open' ? ' sel' : ''}`} data-topic-id={topic.id}>
      <div className="au">
        <Avatar name={topic.member_name} hue={topic.member_hue} size={40} />
        <div className="who">
          <div className="nm">{topic.member_name}</div>
          <div className="mt">
            <time dateTime={topic.created_at}>{fmtWeekdayTime(new Date(topic.created_at), tz)}</time>
            {topic.edited_at ? (
              <span className="ed">
                {' · edited '}
                <time dateTime={topic.edited_at}>{fmtWeekdayTime(new Date(topic.edited_at), tz)}</time>
              </span>
            ) : null}
          </div>
        </div>
        {selected && mode !== 'open' ? (
          <span className="rk" aria-label={`Pick number ${topic.position}`}>
            {topic.position}
          </span>
        ) : mode === 'open' && topRank ? (
          <span className="top5" aria-label={`Number ${topRank} in the top 5 by thumbs-ups`}>
            Top 5 · {topRank}
          </span>
        ) : null}
      </div>
      <h3 className="tt">{topic.title}</h3>
      {topic.description && !(topic.title_auto && topic.description === topic.title) ? (
        <p className="ds" style={{ whiteSpace: 'pre-line' }}>
          {topic.description}
        </p>
      ) : null}
      <TopicLink link={topic.link} />
      <Thumbs topic={topic} viewerMemberId={viewerMemberId} canVote={mode === 'open' && canAct} nameOf={nameOf} actions={actions} />
      <SummaryBox topic={topic} now={now} onRetry={mode !== 'archived' && canAct && actions ? () => actions.retry(topic) : undefined} />
      {canAct && mode !== 'archived' ? (
        <Link className="lk discuss" href={href(base, `/chat?topic=${topic.id}`)}>
          Discuss in chat
        </Link>
      ) : null}
      {mode === 'open' && own ? <OwnerActions topic={topic} base={base} actions={actions} /> : null}
      {mode === 'locked' && canAct ? <SelectButton topic={topic} full={full} actions={actions} /> : null}
      {isAdmin && mode !== 'archived' && !(mode === 'open' && own) ? <RemoveTopic topic={topic} actions={actions} divider={mode === 'open'} /> : null}
    </article>
  );
}
