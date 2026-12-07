'use client';
/**
 * The bottom of the Voice tab: record a reply (up to a minute), listen back, post. Posting goes
 * through the same path as a new pod (upload, then create_blurb with the parent), and the reply
 * then shows as "processing" in the list until it's live.
 */
import { REPLY_MAX_MS, type BlurbCard } from '@poddn/core';
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { fixStreamDuration } from '@/components/record/Recorder';
import { MicIcon } from '@/components/Icons';
import { anonNote, loadAnonStatus, type AnonStatus } from '@/lib/anonymous';
import { track } from '@/lib/analytics';
import { browserSupabase } from '@/lib/client-data';
import { clock, publishPod, type PodClient } from '@/lib/recording';
import { trackReply } from '@/lib/pending-replies';
import { earcon, earconThen } from '@/lib/sound';
import { focusOnPlay } from '@/lib/use-playback';
import { canRecord, useRecorder } from '@/lib/use-recorder';

/** Quiet this long ends a hands-free reply by itself. */
const SILENCE_STOP_MS = 2_000;

export interface ReplyDockHandle {
  /** Start recording (after the earcon). `handsFree`: also stop by itself after a pause. */
  record: (handsFree: boolean) => void;
  stop: () => void;
  post: () => void;
  discard: () => void;
  /** Whether closing would lose something: recording (stops it) or an unposted take. */
  busy: () => 'recording' | 'take' | null;
}

export const ReplyDock = forwardRef<ReplyDockHandle, {
  pod: BlurbCard;
  uid: string;
  /** Called once a take is ready to review (hands-free: the listener asks "send or cancel?"). */
  onTake?: (handsFree: boolean) => void;
  onPosted: (message: string) => void;
  onWriteInstead: () => void;
  onAnnounce: (message: string) => void;
}>(function ReplyDock({ pod, uid, onTake, onPosted, onWriteInstead, onAnnounce }, ref) {
  const sb = browserSupabase();
  const handsFreeTake = useRef(false);
  const recorder = useRecorder({
    maxMs: REPLY_MAX_MS,
    onTake: (t) => {
      earcon('rec-stop');
      onAnnounce(`Recording stopped, ${Math.round(t.durationMs / 1000)} seconds. Press Post reply to send it.`);
      onTake?.(handsFreeTake.current);
    },
  });
  const { state, take, elapsed, level } = recorder;
  const [posting, setPosting] = useState(false);
  const [postError, setPostError] = useState<string | null>(null);
  const [anon, setAnon] = useState(false);
  const [anonStatus, setAnonStatus] = useState<AnonStatus | null | undefined>(undefined);
  const [blocked, setBlocked] = useState(false);
  const postRef = useRef<HTMLButtonElement | null>(null);
  const supported = typeof window === 'undefined' || canRecord();
  const error = postError ?? recorder.error;

  // Anonymous replies draw on the same daily allowance as anonymous pods.
  useEffect(() => {
    if (!take || !sb) return;
    let live = true;
    setAnonStatus(undefined);
    void loadAnonStatus(sb).then((s) => { if (live) { setAnonStatus(s); if (!s?.allowed) setAnon(false); } });
    return () => { live = false; };
  }, [take, sb]);

  useEffect(() => { if (take) postRef.current?.focus(); }, [take]);

  const record = useCallback(async (handsFree: boolean) => {
    if (recorder.state !== 'idle' || posting) return;
    setPostError(null);
    handsFreeTake.current = handsFree;
    await earconThen('rec-start');
    if (await recorder.start(handsFree ? { silenceStopMs: SILENCE_STOP_MS } : {})) {
      onAnnounce('Recording');
      track(sb, 'reply_start');
    }
  }, [recorder, posting, sb, onAnnounce]);

  const post = useCallback(async () => {
    if (!take || posting || !sb) return;
    setPosting(true);
    setPostError(null);
    const isAnonymous = anon && !!anonStatus?.allowed;
    const res = await publishPod(sb as unknown as PodClient, {
      uid, id: take.id, blob: take.blob, mime: take.mime, durationMs: take.durationMs,
      parentId: pod.id, isAnonymous, maxMs: REPLY_MAX_MS,
    });
    setPosting(false);
    if (!res.ok) {
      setPostError(res.error);
      if (/can’t reply to that pod/.test(res.error)) setBlocked(true);
      earcon('error');
      return;
    }
    // The list shows it as processing (playable from this recording) until it's live.
    trackReply({
      id: take.id, podId: pod.id, url: URL.createObjectURL(take.blob), durationMs: take.durationMs,
      createdAt: new Date().toISOString(), isAnonymous,
    });
    track(sb, 'post_success', { reply: true, anonymous: isAnonymous });
    recorder.discard();
    setAnon(false);
    earcon('ok');
    onAnnounce('Reply posted');
    onPosted('Reply posted. It goes live in a moment.');
  }, [take, posting, sb, anon, anonStatus, uid, pod.id, recorder, onAnnounce, onPosted]);

  useImperativeHandle(ref, () => ({
    record: (hf) => { void record(hf); },
    stop: () => recorder.stop(),
    post: () => { void post(); },
    discard: () => { recorder.discard(); setPostError(null); },
    busy: () => (recorder.state !== 'idle' ? 'recording' : take ? 'take' : null),
  }), [record, recorder, post, take]);

  if (!supported) {
    return (
      <div className="convo-dock">
        <p className="muted convo-dock-note">This browser can’t record audio. You can still leave a comment.</p>
        <button type="button" className="btn btn-glass btn-sm" onClick={onWriteInstead}>Write a comment</button>
      </div>
    );
  }

  if (take) {
    return (
      <div className="convo-dock review">
        <div className="convo-dock-row">
          <span className="eyebrow">Sound good? · {clock(take.durationMs)}</span>
        </div>
        <audio className="rec-audio" src={take.url} controls preload="metadata" onPlay={focusOnPlay} onLoadedMetadata={(e) => fixStreamDuration(e.currentTarget)} />
        {anonStatus?.allowed && (
          <label className="anon-toggle convo-anon" title={anonNote(anonStatus)}>
            <input type="checkbox" role="switch" checked={anon} disabled={posting} onChange={(e) => setAnon(e.target.checked)} />
            <span className="track" aria-hidden><span className="knob" /></span>
            <span>Reply anonymously</span>
          </label>
        )}
        {error && <div className="notice err" role="alert">{error}</div>}
        <div className="convo-dock-row">
          <button type="button" className="btn btn-glass btn-sm" onClick={() => { recorder.discard(); setPostError(null); }} disabled={posting}>Redo</button>
          <button type="button" ref={postRef} className="btn btn-primary btn-sm" onClick={() => void post()} disabled={posting || blocked}>
            {posting ? 'Posting…' : 'Post reply'}
          </button>
        </div>
      </div>
    );
  }

  const live = state === 'recording';
  const left = REPLY_MAX_MS - elapsed;
  return (
    <div className="convo-dock">
      {error && <div className="notice err" role="alert">{error}</div>}
      <div className="convo-dock-row">
        <button
          type="button"
          className={`rec-button small${live ? ' live' : ''}`}
          style={{ ['--lvl' as string]: level.toFixed(3) }}
          onClick={() => (live ? recorder.stop() : state === 'idle' ? void record(false) : undefined)}
          aria-label={live ? 'Stop recording' : 'Reply with your voice'}
          disabled={blocked || state === 'requesting'}
          data-autofocus
        >
          {live ? <span className="rec-stop" aria-hidden /> : <MicIcon size={26} />}
        </button>
        <div className="convo-dock-text">
          {state === 'requesting' && <b>Allow the microphone…</b>}
          {state === 'idle' && <b>Reply with your voice</b>}
          {live && (
            <>
              <b className={left <= 10_000 ? 'warn' : undefined} aria-live="off">{clock(elapsed)} <span className="faint">/ {clock(REPLY_MAX_MS)}</span></b>
              <span className="faint">{left <= 10_000 ? `${Math.max(0, Math.ceil(left / 1000))} seconds left` : 'Tap to stop'}</span>
            </>
          )}
          {state === 'idle' && <span className="faint">Up to a minute. You’ll hear it back before it posts.</span>}
        </div>
      </div>
    </div>
  );
});
