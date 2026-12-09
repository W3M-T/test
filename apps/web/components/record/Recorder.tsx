'use client';
/**
 * /record — tap the mic, say it, stop, listen back, add an optional caption, category (Venting,
 * Tips, Wins, Questions, Funny) and tags, optionally post anonymously, post.
 * Uses MediaRecorder (every current browser); uploads exactly like the phone app (lib/recording).
 */
import { getTopic, MAX_BLURB_MINUTES, MAX_BLURB_MS, MAX_TAGS, TAGS, TOPICS } from '@poddn/core';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { loadOwnProfile } from '@/components/auth/ProfileSetup';
import { MicIcon } from '@/components/Icons';
import { anonNote, loadAnonStatus, type AnonStatus } from '@/lib/anonymous';
import { loginHref, signupHref } from '@/lib/auth';
import { track } from '@/lib/analytics';
import { browserSupabase, clientIsDemo } from '@/lib/client-data';
import { clearDraft, loadDraft, updateDraft } from '@/lib/drafts';
import { clock, publishPod, type PodClient } from '@/lib/recording';
import { rememberMode } from '@/lib/resume';
import { focusOnPlay } from '@/lib/use-playback';
import { useRecorder } from '@/lib/use-recorder';

type Phase = 'checking' | 'signed-out' | 'load-error' | 'needs-profile' | 'ready' | 'posting' | 'posted';

const CAPTION_MAX = 300;

/**
 * Chrome's MediaRecorder writes WebM without a duration, so the player shows "Infinity" and its
 * timeline doesn't work until the end has been reached. Seeking far past the end makes the
 * browser scan the file and learn the real length; then we jump back to the start.
 */
export function fixStreamDuration(a: HTMLAudioElement) {
  if (Number.isFinite(a.duration)) return;
  const done = () => {
    if (!Number.isFinite(a.duration)) return;
    a.removeEventListener('durationchange', done);
    a.currentTime = 0;
  };
  a.addEventListener('durationchange', done);
  a.currentTime = Number.MAX_SAFE_INTEGER;
}

export function Recorder() {
  const sb = clientIsDemo ? null : browserSupabase();
  const [phase, setPhase] = useState<Phase>(sb ? 'checking' : 'ready');
  const [uid, setUid] = useState<string | null>(null);
  const [handle, setHandle] = useState<string | null>(null);
  const [caption, setCaption] = useState('');
  const [topic, setTopic] = useState<string | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  const [moreTags, setMoreTags] = useState(false);
  const [anon, setAnon] = useState(false);
  /** undefined: checking; null: the check failed. */
  const [anonStatus, setAnonStatus] = useState<AnonStatus | null | undefined>(undefined);
  const [postedAnon, setPostedAnon] = useState(false);
  const [postError, setPostError] = useState<string | null>(null);
  /** The take on screen is a draft from earlier, not one just recorded. */
  const [restored, setRestored] = useState(false);
  /** Whose drafts these are. The demo deployment keeps one too, so the flow can be tried there. */
  const draftUid = uid ?? (clientIsDemo ? 'demo' : null);
  const recorder = useRecorder({ maxMs: MAX_BLURB_MS, draftOwner: draftUid });
  const { take, elapsed, level } = recorder;
  const error = postError ?? recorder.error;
  const reviewing = !!take && (phase === 'ready' || phase === 'posting');

  const [loadTry, setLoadTry] = useState(0);
  useEffect(() => {
    if (!sb) return;
    void sb.auth.getUser().then(async ({ data }) => {
      if (!data.user) { setPhase('signed-out'); return; }
      setUid(data.user.id);
      let p;
      try {
        p = await loadOwnProfile(sb, data.user.id);
      } catch {
        setPhase('load-error');
        return;
      }
      setHandle(p?.handle ?? null);
      setPhase(p && !p.onboarded_at ? 'needs-profile' : 'ready');
    });
  }, [sb, loadTry]);

  // Whether anonymous posting is open to this account, checked each time a take is ready.
  useEffect(() => {
    if (!reviewing || !sb || !uid) return;
    let live = true;
    setAnonStatus(undefined);
    void loadAnonStatus(sb).then((s) => {
      if (!live) return;
      setAnonStatus(s);
      if (!s?.allowed) setAnon(false);
    });
    return () => { live = false; };
  }, [reviewing, sb, uid]);

  // A take you didn't post last time comes back, with its details, ready to listen to and post.
  const draftChecked = useRef(false);
  const busy = useRef(false);
  busy.current = recorder.state !== 'idle' || !!take;
  const restore = recorder.restore;
  useEffect(() => {
    if (phase !== 'ready' || !draftUid || draftChecked.current) return;
    let live = true;
    void loadDraft(draftUid).then((d) => {
      if (!live) return;
      draftChecked.current = true;
      // Already recording (or listening back to) a new take: that one wins.
      if (!d || busy.current) return;
      restore({ blob: d.blob, mime: d.meta.mime, durationMs: d.meta.durationMs, id: d.meta.id });
      setCaption(d.meta.caption ?? '');
      setTopic(d.meta.topic ?? null);
      setTags(d.meta.tags ?? []);
      setRestored(true);
    });
    return () => { live = false; };
  }, [phase, draftUid, restore]);

  // The details you add are kept with the draft too.
  const takeId = take?.id;
  useEffect(() => {
    if (!takeId || !draftUid) return;
    const t = setTimeout(() => void updateDraft(takeId, { caption, topic, tags }), 400);
    return () => clearTimeout(t);
  }, [takeId, draftUid, caption, topic, tags]);

  const toggleTag = (slug: string) =>
    setTags((cur) => (cur.includes(slug) ? cur.filter((t) => t !== slug) : cur.length >= MAX_TAGS ? cur : [...cur, slug]));

  const start = async () => {
    setPostError(null);
    setRestored(false);
    if (await recorder.start()) {
      rememberMode('record');
      track(sb, 'record_start');
    }
  };

  const redo = () => {
    recorder.discard();
    setRestored(false);
    void clearDraft();
    setPostError(null);
    setPhase('ready');
  };

  /** After posting: start fresh. */
  const another = () => {
    setCaption('');
    setTopic(null);
    setTags([]);
    setMoreTags(false);
    setAnon(false);
    setPostedAnon(false);
    redo();
  };

  const post = async () => {
    if (!take) return;
    if (!sb || !uid) { setPostError('This is a demo deployment, so posting is switched off.'); return; }
    setPhase('posting');
    setPostError(null);
    const isAnonymous = anon && !!anonStatus?.allowed;
    const res = await publishPod(sb as unknown as PodClient, {
      uid, id: take.id, blob: take.blob, mime: take.mime, durationMs: take.durationMs, caption, topic, tags, isAnonymous,
    });
    if (!res.ok) { setPostError(res.error); setPhase('ready'); return; }
    void clearDraft();
    setRestored(false);
    setPostedAnon(isAnonymous);
    setPhase('posted');
  };

  if (phase === 'checking') return <div className="glass form-card rec-card"><p className="muted" style={{ margin: 0 }}>One moment…</p></div>;

  if (phase === 'load-error') {
    return (
      <div className="glass form-card rec-card">
        <span className="eyebrow">Record a pod</span>
        <p className="muted" style={{ margin: 0 }} role="alert">Couldn’t load your account. Check your connection and try again.</p>
        <button type="button" className="btn btn-primary" onClick={() => { setPhase('checking'); setLoadTry((n) => n + 1); }}>Try again</button>
      </div>
    );
  }

  if (phase === 'signed-out') {
    return (
      <div className="glass form-card rec-card">
        <span className="eyebrow">Record a pod</span>
        <h1>Say what’s on your mind.</h1>
        <p className="muted" style={{ margin: 0 }}>Create a free account to post. It takes a minute, and only your @username is shown.</p>
        <Link href={signupHref('/record')} className="btn btn-primary">Join free</Link>
        <Link href={loginHref('/record')} className="btn btn-glass">Log in</Link>
      </div>
    );
  }

  if (phase === 'needs-profile') {
    return (
      <div className="glass form-card rec-card">
        <span className="eyebrow">Almost there</span>
        <h1>Finish your profile first</h1>
        <p className="muted" style={{ margin: 0 }}>Pick your username and confirm your age, then you can post.</p>
        <Link href={loginHref('/record')} className="btn btn-primary">Finish setting up</Link>
      </div>
    );
  }

  if (phase === 'posted') {
    return (
      <div className="glass form-card rec-card">
        <span className="eyebrow">{postedAnon ? 'Posted anonymously' : 'Posted'}</span>
        <h1>Got it. Almost live.</h1>
        <p className="muted" style={{ margin: 0 }}>
          We’re cleaning up the audio and checking it against the community guidelines. It goes live as soon as that’s done.
          {postedAnon
            ? ' It shows as Anonymous. Only you can see it’s yours, on your own profile.'
            : handle ? ' Your profile shows where it’s at.' : ''}
        </p>
        {handle && <Link href={`/u/${handle}`} className="btn btn-primary">See its status</Link>}
        <button className={handle ? 'btn btn-glass' : 'btn btn-primary'} onClick={another}>Record another</button>
        <Link href="/listen" className="btn btn-glass">Back to listening</Link>
      </div>
    );
  }

  if (reviewing && take) {
    const posting = phase === 'posting';
    return (
      <div className="glass form-card rec-card">
        <span className="eyebrow">{restored ? 'Not posted yet' : 'Listen back'} · {clock(take.durationMs)}</span>
        <h1>{restored ? 'Finish your pod?' : 'Sound good?'}</h1>
        {restored && <p className="muted" style={{ margin: 0 }}>You recorded this earlier and didn’t post it. Post it, or record again to start over.</p>}
        <audio className="rec-audio" src={take.url} controls preload="metadata" onPlay={focusOnPlay} onLoadedMetadata={(e) => fixStreamDuration(e.currentTarget)} />
        <div className="field">
          <label htmlFor="rec-caption">Caption <span className="faint">(optional)</span></label>
          <textarea id="rec-caption" className="input rec-caption" maxLength={CAPTION_MAX} rows={2} value={caption}
            onChange={(e) => setCaption(e.target.value)} placeholder="What’s it about?" disabled={posting} />
          <span className="faint handle-note">{caption.length}/{CAPTION_MAX}</span>
        </div>
        <fieldset className="field topics-field">
          <legend>Category <span className="faint">(optional)</span></legend>
          <div className="chips">
            {TOPICS.map((t) => (
              <button key={t.slug} type="button" className={`pill${topic === t.slug ? ' active' : ''}`} aria-pressed={topic === t.slug}
                disabled={posting} onClick={() => setTopic((cur) => (cur === t.slug ? null : t.slug))}>
                {t.name}
              </button>
            ))}
          </div>
          <span className="faint handle-note">{getTopic(topic)?.hint ?? 'Pick one, or Poddn will pick for you.'}</span>
        </fieldset>
        <fieldset className="field topics-field">
          <legend>Tags <span className="faint">(optional, up to {MAX_TAGS})</span></legend>
          <div className="chips">
            {TAGS.filter((t) => moreTags || t.parent || tags.includes(t.slug)).map((t) => {
              const on = tags.includes(t.slug);
              return (
                <button key={t.slug} type="button" className={`pill${on ? ' active' : ''}`} aria-pressed={on}
                  disabled={posting || (!on && tags.length >= MAX_TAGS)} onClick={() => toggleTag(t.slug)}>
                  #{t.name}
                </button>
              );
            })}
            {!moreTags && (
              <button type="button" className="pill more-tags" onClick={() => setMoreTags(true)} disabled={posting}>More tags</button>
            )}
          </div>
          <span className="faint handle-note" aria-live="polite">
            {tags.length ? `${tags.length} of ${MAX_TAGS} picked` : 'None picked? Poddn adds a few that fit.'}
          </span>
        </fieldset>
        <div className={`anon-row${anonStatus && anonStatus.allowed ? '' : ' locked'}`}>
          <label className="anon-toggle">
            <input type="checkbox" role="switch" checked={anon} aria-describedby="anon-note"
              disabled={posting || !anonStatus?.allowed} onChange={(e) => setAnon(e.target.checked)} />
            <span className="track" aria-hidden><span className="knob" /></span>
            <span>Post anonymously</span>
          </label>
          <p className="anon-note" id="anon-note">{anonNote(anonStatus)}</p>
        </div>
        <button className="btn btn-primary" onClick={() => void post()} disabled={posting}>{posting ? 'Posting…' : 'Post'}</button>
        <button className="btn btn-glass" onClick={redo} disabled={posting}>Record again</button>
        {error && <div className="notice err" role="alert">{error}</div>}
      </div>
    );
  }

  // 'requesting': the browser is opening the mic (or asking for it). Nothing is captured yet, so say
  // so; the clock moves, and "Recording" shows, only once it really records.
  const starting = recorder.state === 'requesting';
  const recording = recorder.state === 'recording';
  return (
    <div className="glass form-card rec-card rec-stage">
      <span className="eyebrow">{recording ? '● Recording' : starting ? 'Starting…' : 'Record a pod'}</span>
      <h1>{recording ? 'Go on, say it.' : starting ? 'Opening the mic…' : 'Say what’s on your mind.'}</h1>
      <button
        type="button"
        className={`rec-button${recording ? ' live' : ''}${starting ? ' live starting' : ''}`}
        disabled={starting}
        aria-busy={starting}
        style={{ ['--lvl' as string]: level.toFixed(3) }}
        onClick={() => (recorder.state === 'recording' ? recorder.stop() : recorder.state === 'idle' ? void start() : undefined)}
        aria-label={recording ? 'Stop recording' : starting ? 'Starting to record' : 'Start recording'}
      >
        {recording ? <span className="rec-stop" aria-hidden /> : starting ? <span className="rec-spinner" aria-hidden /> : <MicIcon size={40} />}
      </button>
      <p className="rec-clock" aria-live="off">{clock(elapsed)}<span className="faint"> / {clock(MAX_BLURB_MS)}</span></p>
      <p className="muted rec-hint">{recording ? 'Tap to stop. You’ll hear it back before it posts.' : starting ? 'Start talking when the clock moves. If your browser asks, allow the microphone.' : `Tap the mic and talk. A quick thought or a full take, up to ${MAX_BLURB_MINUTES} minutes.`}</p>
      {error && <div className="notice err" role="alert">{error}</div>}
      {clientIsDemo && <div className="notice">Demo deployment: you can try the recorder, but posting is switched off.</div>}
    </div>
  );
}
