'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { fmtCutoff } from '@/lib/wwtb/time';
import type { Board, Topic } from '@/lib/wwtb/types';
import { DESCRIPTION_MAX, linkError, MAX_TOPICS_PER_PERSON } from '@/lib/wwtb/util';
import { Loading } from './Board';
import { errorText, href, useWwtb } from './context';
import { ArrowLeft } from './icons';
import { Shell } from './Shell';

const DRAFT_KEY = 'wwtb-topic-draft';

export interface TopicFormProps {
  mode: 'new' | 'edit';
  base: string;
  cutoffText: string;
  heading: string;
  subline: string;
  notice?: string | null;
  initial?: { description: string; link: string };
  /** Saves; throws with the database's message when refused. */
  onSave?: (v: { description: string; link: string }) => Promise<void>;
}

/**
 * Add / edit a topic: some context, a link, or both. Nobody types a title: the heading is made from
 * the context or link, then replaced by a short AI headline. A refused save keeps everything typed;
 * a new topic's draft survives a reload.
 */
export function TopicForm({ mode, base, cutoffText, heading, subline, notice, initial, onSave }: TopicFormProps) {
  const [description, setDescription] = useState(initial?.description ?? '');
  const [link, setLink] = useState(initial?.link ?? '');
  const [error, setError] = useState<string | null>(null);
  const [linkErr, setLinkErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (mode !== 'new') return;
    try {
      const d = JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? 'null') as { title?: string; description?: string; link?: string } | null;
      if (d) {
        // Restoring from sessionStorage (an external store) once after mount. An older draft's
        // title joins the context so nothing typed is lost.
        const ctx = [d.title, d.description].filter((x) => x && x.trim()).join('\n');
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setDescription(ctx.slice(0, DESCRIPTION_MAX));
        setLink(d.link ?? '');
      }
    } catch {
      // storage blocked
    }
  }, [mode]);
  useEffect(() => {
    if (mode !== 'new') return;
    try {
      if (description || link) sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ description, link }));
      else sessionStorage.removeItem(DRAFT_KEY);
    } catch {
      // storage blocked
    }
  }, [mode, description, link]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const le = linkError(link);
    setLinkErr(le);
    if (le || !onSave) return;
    if (!description.trim() && !link.trim()) {
      setError('Add some context or a link.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSave({ description, link });
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  return (
    <div className="narrow" style={{ display: 'flex', flexDirection: 'column', gap: 18, padding: '8px 16px 32px' }}>
      <Link href={href(base, '/board')} className="btn" style={{ alignSelf: 'flex-start', height: 44, padding: '0 8px', gap: 6, color: 'rgba(255,255,255,.76)' }}>
        <ArrowLeft />
        Board
      </Link>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '0 4px' }}>
        <h1 className="h1">{heading}</h1>
        <p className="ds">{subline}</p>
      </div>
      {notice ? (
        <div className="nt" role="status">
          {notice}
        </div>
      ) : null}
      <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        {error ? (
          <div role="alert" className="nt err">
            {error}
          </div>
        ) : null}
        <div className="gl" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="fld">
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 }}>
              <label htmlFor="desc">
                Context <span className="t3" style={{ fontWeight: 500 }}>(optional)</span>
              </label>
              <span className="t3" style={{ fontSize: 12, fontWeight: 600 }} aria-live="polite">
                {description.length} / {DESCRIPTION_MAX}
              </span>
            </div>
            <textarea
              id="desc"
              name="description"
              className="in ta"
              rows={5}
              maxLength={DESCRIPTION_MAX}
              placeholder="What’s the story, and why should we talk about it?"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div className="fld">
            <label htmlFor="link">
              Link <span className="t3" style={{ fontWeight: 500 }}>(optional)</span>
            </label>
            <input
              id="link"
              name="link"
              className="in"
              type="text"
              inputMode="url"
              autoComplete="off"
              placeholder="https://"
              maxLength={2000}
              value={link}
              onChange={(e) => setLink(e.target.value)}
              aria-invalid={linkErr ? true : undefined}
              aria-describedby="link-help"
            />
            {linkErr ? <span className="fe">{linkErr}</span> : null}
            <span id="link-help" className="t3" style={{ fontSize: 13 }}>
              One link. It shows as the site name, and the AI summary reads the page. Add context, a link, or both.
            </span>
          </div>
        </div>
        <div className="nt" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <b style={{ fontSize: 14 }}>What happens next</b>
          <span>
            {mode === 'new'
              ? `AI writes a short headline and summary from your context and link. You can edit or withdraw until ${cutoffText}.`
              : `Saving writes a new headline and summary and marks the topic as edited. You can edit or withdraw until ${cutoffText}.`}
          </span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <button type="submit" className="btn bp bl bw" disabled={busy || !onSave}>
            {busy ? 'Saving…' : mode === 'new' ? 'Add topic' : 'Save changes'}
          </button>
          <Link
            href={href(base, '/board')}
            className="btn bg bl bw"
            onClick={() => {
              if (mode === 'new') {
                try {
                  sessionStorage.removeItem(DRAFT_KEY);
                } catch {
                  // storage blocked
                }
              }
            }}
          >
            Cancel
          </Link>
        </div>
      </form>
    </div>
  );
}

function useBoard() {
  const { api } = useWwtb();
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setBoard(await api.board());
      setError(null);
    } catch (e) {
      setError(errorText(e));
    }
  }, [api]);
  useEffect(() => {
    // Loading data from the API once on mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);
  return { board, error, load };
}

export function NewTopicScreen() {
  const { api, me, base, signOut } = useWwtb();
  const router = useRouter();
  const { board, error, load } = useBoard();
  const shell = (children: React.ReactNode) => (
    <Shell base={base} name={me.name} hue={me.hue} email={me.email} isAdmin={me.isAdmin} active="board" onSignOut={signOut}>
      {children}
    </Shell>
  );
  if (!board) return shell(<Loading error={error} onRetry={load} />);
  const tz = board.week.tz;
  const cutoff = fmtCutoff(new Date(board.week.locks_at), tz);
  const used = board.topics.filter((t) => t.member_id === me.memberId).length;
  const open = board.week.status === 'open';
  // The week this form was opened for. If it locks or rolls over before saving, the save is refused.
  const weekId = board.week.id;
  return shell(
    <TopicForm
      mode="new"
      base={base}
      cutoffText={cutoff}
      heading="Add a topic"
      subline={open ? `Closes ${cutoff} · ${used} of ${MAX_TOPICS_PER_PERSON} used` : `Submissions closed ${cutoff}.`}
      notice={
        me.memberId === null
          ? 'Link your account to your roster row in Admin to add topics.'
          : !open
            ? 'Submissions are closed for this week.'
            : used >= MAX_TOPICS_PER_PERSON
              ? `You've added ${MAX_TOPICS_PER_PERSON} topics this week. Withdraw one to add another.`
              : null
      }
      onSave={async (v) => {
        await api.addTopic(weekId, '', v.description, v.link);
        router.push(`${href(base, '/board')}?added=1`);
      }}
    />,
  );
}

export function EditTopicScreen({ topicId }: { topicId: number }) {
  const { api, me, base, signOut } = useWwtb();
  const router = useRouter();
  const { board, error, load } = useBoard();
  const shell = (children: React.ReactNode) => (
    <Shell base={base} name={me.name} hue={me.hue} email={me.email} isAdmin={me.isAdmin} active="board" onSignOut={signOut}>
      {children}
    </Shell>
  );
  if (!board) return shell(<Loading error={error} onRetry={load} />);
  const topic: Topic | undefined = board.topics.find((t) => t.id === topicId && t.member_id === me.memberId);
  if (!topic) {
    return shell(
      <div className="narrow" style={{ padding: '40px 20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
        <h1 className="h1">Topic not found</h1>
        <p className="ds">You can only edit your own topics on this week’s board.</p>
        <Link href={href(base, '/board')} className="btn bp" style={{ alignSelf: 'flex-start' }}>
          Back to the board
        </Link>
      </div>,
    );
  }
  const cutoff = fmtCutoff(new Date(board.week.locks_at), board.week.tz);
  const open = board.week.status === 'open';
  return shell(
    <TopicForm
      mode="edit"
      base={base}
      cutoffText={cutoff}
      heading="Edit topic"
      subline={open ? `Closes ${cutoff}` : `Submissions closed ${cutoff}.`}
      notice={open ? null : 'Submissions are closed, so this topic can no longer be edited.'}
      initial={{
        // A typed title from before becomes the context's first line, so the heading carries over.
        description: (topic.title_auto || !topic.title ? topic.description : [topic.title, topic.description].filter(Boolean).join('\n')).slice(0, DESCRIPTION_MAX),
        link: topic.link ?? '',
      }}
      onSave={async (v) => {
        await api.editTopic(topic.id, '', v.description, v.link);
        router.push(href(base, '/board'));
      }}
    />,
  );
}
