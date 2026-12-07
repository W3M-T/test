'use client';
/**
 * The conversation under a pod: voice replies and text comments, in two tabs. Used in the listener's
 * panel (ConversationPanel) and inline on the pod page. Design: docs/design/web-conversation.md.
 */
import { formatDuration, nameOf, type BlurbCard, type Comment } from '@poddn/core';
import type { User } from '@supabase/supabase-js';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { PasswordSignIn } from '@/components/auth/PasswordSignIn';
import { useOwnsPod } from '@/components/DeletePod';
import { PlayIcon } from '@/components/Icons';
import { Avatar } from '@/components/Visuals';
import { loginHref, signupHref } from '@/lib/auth';
import { track } from '@/lib/analytics';
import {
  addComment, browserSupabase, clientIsDemo, commentHidden, deleteComment, fetchComments, fetchMyPendingReplies, fetchReplies, recordListen,
} from '@/lib/client-data';
import {
  canDeleteComment, conversationHref, parseTab, draftKey, friendlyCommentError, mergeById, nextInConversation, shownCount, sortReplies, totalDuration,
  type ConversationTab,
} from '@/lib/conversation';
import { dropReply, trackReply, usePendingReplies } from '@/lib/pending-replies';
import type { BlockTarget } from '@/lib/safety';
import { usePlayback } from '@/lib/use-playback';
import { useViewerId } from '@/lib/use-viewer';
import { CommentComposer } from './CommentComposer';
import { ReplyDock, type ReplyDockHandle } from './ReplyDock';
import { CommentRow, PendingReplyRow, ReplyRow, type LocalComment } from './Rows';

const REPLIES_PAGE = 30;
const COMMENTS_PAGE = 50;
/** Moderation screens a comment within seconds; check yours once after this. */
const HIDDEN_CHECK_MS = 8_000;

/** get_replies also returns your own replies that aren't live yet; those show as pending rows instead. */
const isLive = (r: BlurbCard) => !r.status || r.status === 'ready';

export type VoiceAction = 'record' | 'stop' | 'post' | 'cancel';
export interface ConversationController {
  /** Ask before closing: false keeps it open (a recording was stopped, or a take wasn't thrown away). */
  closeGuard: () => boolean;
  /** Hands-free commands while the panel is open; false if there was nothing to do. */
  voice: (action: VoiceAction) => boolean;
  /** What a spoken "yes"/"done" would mean right now. */
  voiceContext: () => { recording: boolean; reviewing: boolean };
}

interface Me { id: string; handle: string; display_name: string; avatar_url: string | null; is_verified: boolean; onboarded: boolean }

function readDraft(podId: string): string {
  try { return sessionStorage.getItem(draftKey(podId)) ?? ''; } catch { return ''; }
}
function writeDraft(podId: string, body: string) {
  try {
    if (body) sessionStorage.setItem(draftKey(podId), body);
    else sessionStorage.removeItem(draftKey(podId));
  } catch { /* private mode: the draft just isn't kept */ }
}

export function Conversation({
  pod, initialTab, autoRecord = null, initialReplies, initialComments, variant, onCounts, onToast, onTake, controllerRef,
}: {
  pod: BlurbCard;
  initialTab: ConversationTab;
  /** Opened with R or "reply": start recording straight away ('voice': also stop after a pause). */
  autoRecord?: 'voice' | 'key' | null;
  /** Server-rendered lists (pod page), shown before the browser's own fetch lands. */
  initialReplies?: BlurbCard[];
  initialComments?: Comment[];
  variant: 'panel' | 'inline';
  onCounts?: (counts: { replies: number; comments: number }) => void;
  onToast?: (message: string) => void;
  onTake?: (handsFree: boolean) => void;
  controllerRef?: MutableRefObject<ConversationController | null>;
}) {
  const sb = clientIsDemo ? null : browserSupabase();
  const viewer = useViewerId();
  const ownsPod = useOwnsPod(pod.id, pod.viewer.is_author);
  const [me, setMe] = useState<Me | null>(null);
  const [tab, setTab] = useState<ConversationTab>(initialTab);
  const [note, setNote] = useState<string | null>(null);
  const [announce, setAnnounce] = useState('');
  const toast = useCallback((m: string) => { if (onToast) onToast(m); else setNote(m); }, [onToast]);
  // On the pod page, #comments / #replies (old links) pick the tab.
  useEffect(() => {
    if (variant !== 'inline') return;
    const fromHash = parseTab(window.location.hash);
    if (fromHash) setTab(fromHash);
  }, [variant]);
  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(null), 5000); return () => clearTimeout(t); }, [note]);

  // ---------------------------------------------------------------- who's here
  useEffect(() => {
    if (!sb || !viewer) { setMe(null); return; }
    let live = true;
    void sb.from('profiles').select('id, handle, display_name, avatar_url, is_verified, onboarded_at').eq('id', viewer).maybeSingle()
      .then(({ data }) => {
        if (!live) return;
        const p = data as (Omit<Me, 'onboarded'> & { onboarded_at: string | null }) | null;
        setMe(p ? { id: p.id, handle: p.handle, display_name: p.display_name, avatar_url: p.avatar_url, is_verified: p.is_verified, onboarded: !!p.onboarded_at } : null);
      });
    return () => { live = false; };
  }, [sb, viewer]);

  // ---------------------------------------------------------------- voice replies
  const [replies, setReplies] = useState<BlurbCard[] | null>(initialReplies ? sortReplies(initialReplies) : null);
  const [repliesDone, setRepliesDone] = useState(false);
  const [repliesError, setRepliesError] = useState(false);
  const [moreReplies, setMoreReplies] = useState(false);

  const loadReplies = useCallback(async () => {
    setRepliesError(false);
    try {
      const list = await fetchReplies(pod.id, null, REPLIES_PAGE);
      setReplies(sortReplies(list.filter(isLive)));
      setRepliesDone(list.length < REPLIES_PAGE);
    } catch {
      setRepliesError(true);
      setReplies((cur) => cur ?? []);
    }
  }, [pod.id]);
  // Again when someone signs in: blocks and their own anonymous replies depend on who's asking.
  useEffect(() => { void loadReplies(); }, [loadReplies, viewer]);

  const loadMoreReplies = async () => {
    const last = replies?.[replies.length - 1];
    if (!last) return;
    setMoreReplies(true);
    try {
      const more = await fetchReplies(pod.id, last.created_at, REPLIES_PAGE);
      setReplies((cur) => sortReplies(mergeById(cur ?? [], more.filter(isLive))));
      setRepliesDone(more.length < REPLIES_PAGE);
    } catch { toast('Couldn’t load more replies.'); }
    setMoreReplies(false);
  };

  // Your own replies that aren't live yet: the ones posted here, plus any found still processing.
  const allPending = usePendingReplies();
  const pending = useMemo(() => allPending.filter((r) => r.podId === pod.id && r.status !== 'ready'), [allPending, pod.id]);
  useEffect(() => {
    if (!viewer) return;
    let live = true;
    void fetchMyPendingReplies(pod.id).then((rows) => {
      if (!live) return;
      for (const r of rows) {
        trackReply({ id: r.id, podId: pod.id, url: null, durationMs: r.duration_ms, createdAt: r.created_at, isAnonymous: r.is_anonymous, status: r.status, error: r.processing_error });
      }
    });
    return () => { live = false; };
  }, [pod.id, viewer]);
  // A reply went live: into the list it goes, in its place.
  useEffect(() => {
    for (const r of allPending) {
      if (r.podId !== pod.id || r.status !== 'ready') continue;
      if (r.card) setReplies((cur) => sortReplies(mergeById(cur ?? [], [r.card!])));
      dropReply(r.id);
    }
  }, [allPending, pod.id]);

  // ---------------------------------------------------------------- comments
  const [comments, setComments] = useState<LocalComment[] | null>(initialComments ?? null);
  const [commentsDone, setCommentsDone] = useState(false);
  const [commentsError, setCommentsError] = useState(false);
  const [moreComments, setMoreComments] = useState(false);
  const [commentDelta, setCommentDelta] = useState(0);
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [gate, setGate] = useState<null | 'voice' | 'comments'>(null);
  const sendAfterSignIn = useRef(false);

  useEffect(() => { setBody(readDraft(pod.id)); }, [pod.id]);
  const changeBody = (v: string) => { setBody(v); writeDraft(pod.id, v); };

  const loadComments = useCallback(async () => {
    setCommentsError(false);
    try {
      const list = await fetchComments(pod.id, null, COMMENTS_PAGE);
      // Keep anything still sending or failed (it isn't on the server yet).
      setComments((cur) => [...(cur ?? []).filter((c) => c.local), ...list]);
      setCommentsDone(list.length < COMMENTS_PAGE);
    } catch {
      setCommentsError(true);
      setComments((cur) => cur ?? []);
    }
  }, [pod.id]);
  useEffect(() => { void loadComments(); }, [loadComments, viewer]);

  const loadMoreComments = async () => {
    const last = comments?.filter((c) => !c.local).at(-1);
    if (!last) return;
    setMoreComments(true);
    try {
      const more = await fetchComments(pod.id, last.created_at, COMMENTS_PAGE);
      setComments((cur) => mergeById(cur ?? [], more));
      setCommentsDone(more.length < COMMENTS_PAGE);
    } catch { toast('Couldn’t load more comments.'); }
    setMoreComments(false);
  };

  const sendComment = useCallback(async (text: string, replaceId?: string, signedIn?: User) => {
    const clean = text.trim();
    const uid = signedIn?.id ?? viewer;
    if (!clean || sending) return;
    if (!uid) {
      if (clientIsDemo) { toast('Demo deployment: replies and comments are switched off.'); return; }
      sendAfterSignIn.current = true;
      setGate('comments');
      return;
    }
    if (me && !me.onboarded) { toast('Finish setting up your account to join in.'); return; }
    const tempId = replaceId ?? `local-${crypto.randomUUID()}`;
    const temp: LocalComment = {
      id: tempId, blurb_id: pod.id, body: clean, source: 'app', created_at: new Date().toISOString(), local: 'sending',
      author: { id: uid, handle: me?.handle ?? '', display_name: me?.display_name ?? '', avatar_url: me?.avatar_url ?? null, is_verified: !!me?.is_verified },
    };
    setComments((cur) => [temp, ...(cur ?? []).filter((c) => c.id !== tempId)]);
    if (!replaceId) { setBody(''); writeDraft(pod.id, ''); }
    setSending(true);
    const res = await addComment(pod.id, clean);
    setSending(false);
    if (!res.ok) {
      if (res.reason === 'signin') { sendAfterSignIn.current = true; setGate('comments'); }
      setComments((cur) => (cur ?? []).map((c) => (c.id === tempId ? { ...c, local: 'failed' } : c)));
      toast(friendlyCommentError(res.message));
      return;
    }
    setComments((cur) => (cur ?? []).map((c) => (c.id === tempId ? res.data : c)));
    setCommentDelta((d) => d + 1);
    track(sb, 'comment');
    setAnnounce('Comment posted');
    // Comments are screened right after posting; if yours was hidden, say so here.
    const id = res.data.id;
    setTimeout(() => {
      void commentHidden(id).then((hidden) => {
        if (hidden) setComments((cur) => (cur ?? []).map((c) => (c.id === id ? { ...c, hidden: true } : c)));
      });
    }, HIDDEN_CHECK_MS);
  }, [viewer, me, pod.id, sending, sb, toast]);

  const removeComment = async (c: LocalComment): Promise<boolean> => {
    const res = await deleteComment(c.id);
    if (!res.ok) { toast(res.message); return false; }
    setComments((cur) => (cur ?? []).filter((x) => x.id !== c.id));
    setCommentDelta((d) => d - 1);
    toast('Comment deleted.');
    return true;
  };

  const onSignedIn = (user: User) => {
    setGate(null);
    // The comment that was waiting for a log-in goes now (the text is still in the box).
    if (sendAfterSignIn.current) {
      sendAfterSignIn.current = false;
      void sendComment(body, undefined, user);
    }
  };

  // ---------------------------------------------------------------- blocks and deletes
  const onBlocked = useCallback((t: BlockTarget) => {
    if (t.kind === 'profile') {
      setReplies((cur) => (cur ?? []).filter((r) => r.is_anonymous || r.author.id !== t.profileId));
      setComments((cur) => (cur ?? []).filter((c) => c.author.id !== t.profileId));
    } else {
      setReplies((cur) => (cur ?? []).filter((r) => r.id !== t.blurbId));
    }
  }, []);

  // ---------------------------------------------------------------- playing replies
  const [current, setCurrent] = useState<string | null>(null);
  const currentRef = useRef<string | null>(null);
  currentRef.current = current;
  const repliesRef = useRef(replies);
  repliesRef.current = replies;
  const simulatedRef = useRef(false);
  const playback = usePlayback({
    onEnded: () => {
      const id = currentRef.current;
      const list = repliesRef.current ?? [];
      const done = list.find((r) => r.id === id);
      // The demo's silent stand-in isn't a listen.
      if (done && !simulatedRef.current) void recordListen(done.id, done.duration_ms, true);
      const next = id ? nextInConversation(list, id) : null;
      if (next) start(next.id, next.audio_url, next.duration_ms);
      else setCurrent(null);
    },
  });
  const pb = playback.state;
  simulatedRef.current = pb.simulated;
  const start = (id: string, src: string | null, durationMs: number) => {
    const prev = list().find((r) => r.id === currentRef.current);
    if (prev && !pb.simulated && pb.timeMs > 1000) void recordListen(prev.id, pb.timeMs, false);
    setCurrent(id);
    playback.load(src, durationMs, true);
  };
  const list = () => repliesRef.current ?? [];
  const toggleRow = (id: string, src: string | null, durationMs: number) => {
    if (current === id) playback.toggle();
    else start(id, src, durationMs);
  };

  // ---------------------------------------------------------------- recording
  const dock = useRef<ReplyDockHandle | null>(null);
  const autoStarted = useRef(false);
  const canPost = !!viewer && !!me?.onboarded && !clientIsDemo;
  useEffect(() => {
    if (!autoRecord || autoStarted.current || !canPost || tab !== 'voice') return;
    autoStarted.current = true;
    // Let the panel mount (and the speech recogniser let go of the mic) first.
    const t = setTimeout(() => dock.current?.record(autoRecord === 'voice'), 150);
    return () => clearTimeout(t);
  }, [autoRecord, canPost, tab]);

  if (controllerRef) {
    controllerRef.current = {
      closeGuard: () => {
        const busy = dock.current?.busy() ?? null;
        if (busy === 'recording') { dock.current?.stop(); return false; }
        if (busy === 'take') {
          if (!window.confirm('Discard your reply?')) return false;
          dock.current?.discard();
        }
        return true;
      },
      voice: (action) => {
        if (action === 'record') {
          setTab('voice');
          if (!canPost) { toast(viewer ? 'Finish setting up your account to join in.' : 'Log in to reply with your voice.'); return true; }
          setTimeout(() => dock.current?.record(true), 0);
          return true;
        }
        const busy = dock.current?.busy() ?? null;
        if (action === 'stop' && busy === 'recording') { dock.current?.stop(); return true; }
        if (action === 'post' && busy === 'take') { dock.current?.post(); return true; }
        if (action === 'cancel' && busy) { dock.current?.discard(); setAnnounce('Discarded'); return true; }
        return false;
      },
      voiceContext: () => {
        const busy = dock.current?.busy() ?? null;
        return { recording: busy === 'recording', reviewing: busy === 'take' };
      },
    };
  }

  // ---------------------------------------------------------------- counts
  const replyCount = repliesDone && replies ? replies.length : Math.max(pod.reply_count, replies?.length ?? 0);
  const liveComments = (comments ?? []).filter((c) => !c.local);
  const commentCount = shownCount(Math.max(0, pod.comment_count + commentDelta), liveComments.length, commentsDone && comments !== null);
  useEffect(() => { onCounts?.({ replies: replyCount, comments: commentCount }); }, [onCounts, replyCount, commentCount]);

  // ---------------------------------------------------------------- tabs
  const tabs: { id: ConversationTab; label: string; count: number }[] = [
    { id: 'voice', label: 'Voice', count: replyCount },
    { id: 'comments', label: 'Comments', count: commentCount },
  ];
  const onTabKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const next = tab === 'voice' ? 'comments' : 'voice';
    setTab(next);
    document.getElementById(`convo-tab-${next}`)?.focus();
  };

  const anonymous = pod.is_anonymous && !pod.viewer.is_author;
  const next = conversationHref(pod.id, tab);
  const signIn = sb && (
    <div className="convo-signin">
      <PasswordSignIn sb={sb} onSignedIn={onSignedIn} next={next} allowSignup google finishSetup
        intro={gate === 'comments' ? 'Log in to post your comment. We’ll keep what you wrote.' : 'Log in to reply with your voice.'} />
      <button type="button" className="btn btn-glass btn-sm" onClick={() => { setGate(null); sendAfterSignIn.current = false; }}>Not now</button>
    </div>
  );

  const voiceDock = () => {
    if (clientIsDemo) return <div className="convo-dock"><p className="muted convo-dock-note">Demo deployment: replies and comments are switched off.</p></div>;
    if (viewer === undefined) return <div className="convo-dock"><p className="muted convo-dock-note">One moment…</p></div>;
    if (!viewer) {
      return (
        <div className="convo-dock">
          <p className="muted convo-dock-note">Log in to reply with your voice.</p>
          <div className="convo-dock-row">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setGate('voice')}>Log in</button>
            <Link className="btn btn-glass btn-sm" href={signupHref(conversationHref(pod.id, 'voice'))}>Join free</Link>
          </div>
        </div>
      );
    }
    if (!me) return <div className="convo-dock"><p className="muted convo-dock-note">One moment…</p></div>;
    if (!me.onboarded) {
      return (
        <div className="convo-dock">
          <p className="muted convo-dock-note">Finish setting up your account to join in.</p>
          <Link className="btn btn-primary btn-sm" href={loginHref(conversationHref(pod.id, 'voice'))}>Finish setting up</Link>
        </div>
      );
    }
    return (
      <ReplyDock ref={dock} pod={pod} uid={me.id} onTake={onTake} onAnnounce={setAnnounce}
        onPosted={(m) => toast(m)} onWriteInstead={() => setTab('comments')} />
    );
  };

  const readyReplies = replies ?? [];
  return (
    <div className={`convo convo-${variant}`}>
      {variant === 'panel' && (
        <header className="convo-head">
          <Avatar name={pod.author.handle} seed={pod.author.handle} size={34} anonymous={anonymous} src={pod.author.avatar_url} />
          <div className="convo-head-text">
            <span className="faint">{anonymous ? 'Replying to an anonymous pod' : `Replying to @${pod.author.handle}`}</span>
            <b>{pod.title ?? pod.transcript?.split(/\s+/).slice(0, 10).join(' ') ?? nameOf(pod.author, anonymous)}</b>
          </div>
        </header>
      )}
      <div className="convo-tabs" role="tablist" aria-label="Conversation" onKeyDown={onTabKey}>
        {tabs.map((t) => (
          <button key={t.id} id={`convo-tab-${t.id}`} type="button" role="tab" aria-selected={tab === t.id} aria-controls={`convo-panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}
            aria-label={`${t.id === 'voice' ? 'Voice replies' : 'Comments'}, ${t.count}`}>
            {t.label} · {t.count}
          </button>
        ))}
      </div>

      <div className="convo-list" id={`convo-panel-${tab}`} role="tabpanel" aria-labelledby={`convo-tab-${tab}`}>
        {gate ? signIn : tab === 'voice' ? (
          <>
            {readyReplies.length >= 2 && (
              <button type="button" className="btn btn-glass btn-sm convo-playall" onClick={() => start(readyReplies[0]!.id, readyReplies[0]!.audio_url, readyReplies[0]!.duration_ms)}>
                <PlayIcon size={16} /> Play conversation · {formatDuration(totalDuration(readyReplies))}
              </button>
            )}
            <ul className="convo-rows">
              {pending.map((r) => (
                <PendingReplyRow key={r.id} reply={r} playing={current === r.id && pb.playing}
                  onToggle={() => r.url && toggleRow(r.id, r.url, r.durationMs)}
                  onRetry={() => { dropReply(r.id); if (r.status === 'failed') dock.current?.record(false); }} />
              ))}
              {readyReplies.map((r) => (
                <ReplyRow key={r.id} reply={r} active={current === r.id} playing={current === r.id && pb.playing} timeMs={current === r.id ? pb.timeMs : 0}
                  onToggle={() => toggleRow(r.id, r.audio_url, r.duration_ms)} onToast={toast} onBlocked={onBlocked}
                  onDeleted={() => setReplies((cur) => (cur ?? []).filter((x) => x.id !== r.id))} />
              ))}
            </ul>
            {replies === null && <p className="muted convo-empty">Loading replies…</p>}
            {repliesError && (
              <p className="muted convo-empty">Couldn’t load the conversation. <button type="button" className="link-btn" onClick={() => void loadReplies()}>Try again</button></p>
            )}
            {replies !== null && !repliesError && readyReplies.length === 0 && pending.length === 0 && (
              <div className="convo-empty"><b>No voice replies yet.</b><span className="muted">Be the first to talk back.</span></div>
            )}
            {replies !== null && !repliesDone && readyReplies.length >= REPLIES_PAGE && (
              <button type="button" className="btn btn-glass btn-sm convo-more" disabled={moreReplies} onClick={() => void loadMoreReplies()}>
                {moreReplies ? 'Loading…' : 'Load more replies'}
              </button>
            )}
          </>
        ) : (
          <>
            <ul className="convo-rows">
              {(comments ?? []).map((c) => (
                <CommentRow key={c.id} comment={c} viewerId={viewer} canDelete={canDeleteComment(c, viewer, ownsPod)}
                  onDelete={() => removeComment(c)} onRetry={() => void sendComment(c.body, c.id)}
                  onDiscard={() => setComments((cur) => (cur ?? []).filter((x) => x.id !== c.id))}
                  onToast={toast} onBlocked={onBlocked} />
              ))}
            </ul>
            {comments === null && <p className="muted convo-empty">Loading comments…</p>}
            {commentsError && (
              <p className="muted convo-empty">Couldn’t load the conversation. <button type="button" className="link-btn" onClick={() => void loadComments()}>Try again</button></p>
            )}
            {comments !== null && !commentsError && comments.length === 0 && (
              <div className="convo-empty">
                <b>No comments yet.</b>
                <span className="muted">Voice replies are where the real conversation happens, but a quick note works too.</span>
              </div>
            )}
            {comments !== null && !commentsDone && liveComments.length >= COMMENTS_PAGE && (
              <button type="button" className="btn btn-glass btn-sm convo-more" disabled={moreComments} onClick={() => void loadMoreComments()}>
                {moreComments ? 'Loading…' : 'Show more comments'}
              </button>
            )}
          </>
        )}
      </div>

      {!gate && (tab === 'voice' ? voiceDock() : (
        clientIsDemo
          ? <div className="convo-dock"><p className="muted convo-dock-note">Demo deployment: replies and comments are switched off.</p></div>
          : <CommentComposer value={body} onChange={changeBody} onSend={() => void sendComment(body)} sending={sending}
              onVoice={() => setTab('voice')} autoFocus={variant === 'panel' && initialTab === 'comments'}
              note={ownsPod && pod.is_anonymous ? 'Comments show your @username.' : null} />
      ))}
      {note && <p className="convo-toast" role="status">{note}</p>}
      <p className="sr-only" aria-live="polite">{announce}</p>
    </div>
  );
}
