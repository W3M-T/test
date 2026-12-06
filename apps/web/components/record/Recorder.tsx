'use client';
/**
 * /record — tap the mic, say it, stop, listen back, add an optional caption, category (Venting,
 * Tips, Wins, Questions) and tags, optionally post anonymously, post.
 * Uses MediaRecorder (every current browser); uploads exactly like the phone app (lib/recording).
 */
import { getTopic, MAX_BLURB_MINUTES, MAX_BLURB_MS, MAX_TAGS, TAGS, TOPICS } from '@poddn/core';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { loadOwnProfile } from '@/components/auth/ProfileSetup';
import { MicIcon } from '@/components/Icons';
import { anonNote, loadAnonStatus, type AnonStatus } from '@/lib/anonymous';
import { loginHref, signupHref } from '@/lib/auth';
import { track } from '@/lib/analytics';
import { browserSupabase, clientIsDemo } from '@/lib/client-data';
import { clock, durationProblem, pickMimeType, publishPod, type PodClient } from '@/lib/recording';

type Phase = 'checking' | 'signed-out' | 'needs-profile' | 'idle' | 'recording' | 'review' | 'posting' | 'posted';
interface Take { blob: Blob; url: string; mime: string; durationMs: number; id: string }

const CAPTION_MAX = 300;

function micError(e: unknown): string {
  const name = (e as { name?: string })?.name ?? '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Poddn needs your microphone. Allow it in your browser’s site settings (the icon next to the address), then try again.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No microphone found. Plug one in or try another device.';
  if (name === 'NotReadableError') return 'Your microphone is busy in another app. Close it there and try again.';
  return 'We couldn’t start the microphone. Try again.';
}

/**
 * Chrome's MediaRecorder writes WebM without a duration, so the player shows "Infinity" and its
 * timeline doesn't work until the end has been reached. Seeking far past the end makes the
 * browser scan the file and learn the real length; then we jump back to the start.
 */
function fixStreamDuration(a: HTMLAudioElement) {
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
  const [phase, setPhase] = useState<Phase>(sb ? 'checking' : 'idle');
  const [uid, setUid] = useState<string | null>(null);
  const [handle, setHandle] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const [take, setTake] = useState<Take | null>(null);
  const [caption, setCaption] = useState('');
  const [topic, setTopic] = useState<string | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  const [moreTags, setMoreTags] = useState(false);
  const [anon, setAnon] = useState(false);
  /** undefined: checking; null: the check failed. */
  const [anonStatus, setAnonStatus] = useState<AnonStatus | null | undefined>(undefined);
  const [postedAnon, setPostedAnon] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rec = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const audioCtx = useRef<AudioContext | null>(null);
  const raf = useRef<number | null>(null);
  const startedAt = useRef(0);

  useEffect(() => {
    if (!sb) return;
    void sb.auth.getUser().then(async ({ data }) => {
      if (!data.user) { setPhase('signed-out'); return; }
      setUid(data.user.id);
      const p = await loadOwnProfile(sb, data.user.id);
      setHandle(p?.handle ?? null);
      setPhase(p && !p.onboarded_at ? 'needs-profile' : 'idle');
    });
  }, [sb]);

  const releaseMic = useCallback(() => {
    if (raf.current !== null) cancelAnimationFrame(raf.current);
    raf.current = null;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    void audioCtx.current?.close().catch(() => undefined);
    audioCtx.current = null;
    setLevel(0);
  }, []);

  useEffect(() => () => { releaseMic(); }, [releaseMic]);

  // Whether anonymous posting is open to this account, checked each time a take is ready.
  useEffect(() => {
    if (phase !== 'review' || !sb || !uid) return;
    let live = true;
    setAnonStatus(undefined);
    void loadAnonStatus(sb).then((s) => {
      if (!live) return;
      setAnonStatus(s);
      if (!s?.allowed) setAnon(false);
    });
    return () => { live = false; };
  }, [phase, sb, uid]);

  const toggleTag = (slug: string) =>
    setTags((cur) => (cur.includes(slug) ? cur.filter((t) => t !== slug) : cur.length >= MAX_TAGS ? cur : [...cur, slug]));
  useEffect(() => () => { if (take) URL.revokeObjectURL(take.url); }, [take]);

  const stop = useCallback(() => {
    if (rec.current && rec.current.state !== 'inactive') rec.current.stop();
  }, []);

  const start = async () => {
    setError(null);
    if (typeof window === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('This browser can’t record audio. Try Chrome, Safari, Edge or Firefox.');
      return;
    }
    let s: MediaStream;
    try {
      s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (e) {
      setError(micError(e));
      return;
    }
    stream.current = s;
    const mime = pickMimeType((t) => MediaRecorder.isTypeSupported(t));
    const r = new MediaRecorder(s, mime ? { mimeType: mime, audioBitsPerSecond: 96_000 } : undefined);
    const chunks: Blob[] = [];
    r.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    r.onstop = () => {
      const durationMs = performance.now() - startedAt.current;
      releaseMic();
      const type = r.mimeType || mime || 'audio/webm';
      const problem = durationProblem(durationMs);
      if (problem) { setError(problem); setPhase('idle'); setElapsed(0); return; }
      const blob = new Blob(chunks, { type });
      setTake({ blob, url: URL.createObjectURL(blob), mime: type, durationMs, id: crypto.randomUUID() });
      setPhase('review');
    };
    rec.current = r;

    // Live level for the ring around the button + the clock + the length cap.
    try {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new Ctx();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      ctx.createMediaStreamSource(s).connect(analyser);
      audioCtx.current = ctx;
      const buf = new Uint8Array(analyser.fftSize);
      const tick = () => {
        analyser.getByteTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += ((v - 128) / 128) ** 2;
        setLevel(Math.min(1, Math.sqrt(sum / buf.length) * 4));
        const ms = performance.now() - startedAt.current;
        setElapsed(ms);
        if (ms >= MAX_BLURB_MS) stop();
        else raf.current = requestAnimationFrame(tick);
      };
      raf.current = requestAnimationFrame(tick);
    } catch { /* the meter is decoration; recording still works */ }

    startedAt.current = performance.now();
    setElapsed(0);
    r.start(1000);
    setPhase('recording');
    track(sb, 'record_start');
  };

  const redo = () => {
    setTake(null);
    setElapsed(0);
    setError(null);
    setPhase('idle');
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
    if (!sb || !uid) { setError('This is a demo deployment, so posting is switched off.'); return; }
    setPhase('posting');
    setError(null);
    const isAnonymous = anon && !!anonStatus?.allowed;
    const res = await publishPod(sb as unknown as PodClient, {
      uid, id: take.id, blob: take.blob, mime: take.mime, durationMs: take.durationMs, caption, topic, tags, isAnonymous,
    });
    if (!res.ok) { setError(res.error); setPhase('review'); return; }
    setPostedAnon(isAnonymous);
    setPhase('posted');
  };

  if (phase === 'checking') return <div className="glass form-card rec-card"><p className="muted" style={{ margin: 0 }}>One moment…</p></div>;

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

  if ((phase === 'review' || phase === 'posting') && take) {
    const posting = phase === 'posting';
    return (
      <div className="glass form-card rec-card">
        <span className="eyebrow">Listen back · {clock(take.durationMs)}</span>
        <h1>Sound good?</h1>
        <audio className="rec-audio" src={take.url} controls preload="metadata" onLoadedMetadata={(e) => fixStreamDuration(e.currentTarget)} />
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

  const recording = phase === 'recording';
  return (
    <div className="glass form-card rec-card rec-stage">
      <span className="eyebrow">{recording ? 'Recording' : 'Record a pod'}</span>
      <h1>{recording ? 'Go on, say it.' : 'Say what’s on your mind.'}</h1>
      <button
        type="button"
        className={`rec-button${recording ? ' live' : ''}`}
        style={{ ['--lvl' as string]: level.toFixed(3) }}
        onClick={() => (recording ? stop() : void start())}
        aria-label={recording ? 'Stop recording' : 'Start recording'}
      >
        {recording ? <span className="rec-stop" aria-hidden /> : <MicIcon size={40} />}
      </button>
      <p className="rec-clock" aria-live="off">{clock(elapsed)}<span className="faint"> / {clock(MAX_BLURB_MS)}</span></p>
      <p className="muted rec-hint">{recording ? 'Tap to stop. You’ll hear it back before it posts.' : `Tap the mic and talk. A quick thought or a full take, up to ${MAX_BLURB_MINUTES} minutes.`}</p>
      {error && <div className="notice err" role="alert">{error}</div>}
      {clientIsDemo && <div className="notice">Demo deployment: you can try the recorder, but posting is switched off.</div>}
    </div>
  );
}
