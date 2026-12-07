'use client';
/**
 * Report and block on the web: a "More" (⋯) menu on feed cards, pod pages and profiles, the report
 * and block sheets it opens, and the gate that hides a blocked account's pods on their profile.
 * Rules live in lib/safety.ts and the database; this file is only the UI.
 */
import { REPORT_REASONS, type BlurbCard, type ReportReason, type ReportTarget } from '@poddn/core';
import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { loginHref } from '@/lib/auth';
import { browserSupabase, clientIsDemo } from '@/lib/client-data';
import { block, blockExplainer, REPORT_DETAILS_MAX, submitReport, unblock, type BlockTarget, type SafetyResult } from '@/lib/safety';
import { forgetViewerPod, isProfileBlocked, refreshBlocked, useBlocked, useViewerId, useViewerPod } from '@/lib/use-viewer';
import { MoreIcon } from '../Icons';
import { Sheet } from '../Sheet';
import { useOwnsPod } from '../DeletePod';

type ProfileRef = { id: string; handle: string; display_name: string };
type BlurbRef = Pick<BlurbCard, 'id' | 'is_anonymous' | 'author' | 'viewer'>;

const here = () => (typeof window === 'undefined' ? null : window.location.pathname + window.location.search);

function SignInSheet({ what, onClose }: { what: string; onClose: () => void }) {
  return (
    <Sheet title={`Log in to ${what}`} onClose={onClose}>
      <p className="muted" style={{ margin: 0 }}>You need a Poddn account to {what}. It only takes a minute.</p>
      <div className="sheet-actions">
        <button className="btn btn-glass btn-sm" data-close onClick={onClose}>Cancel</button>
        <Link className="btn btn-primary btn-sm" href={loginHref(here())}>Log in</Link>
      </div>
    </Sheet>
  );
}

// ------------------------------------------------------------------ report
export function ReportSheet({ target, id, label, onClose, onDone }: {
  target: ReportTarget;
  id: string;
  /** "this pod" or "@handle" */
  label: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<SafetyResult | null>(null);
  const sb = clientIsDemo ? null : browserSupabase();

  const send = async () => {
    if (!sb || !reason || busy) return;
    setBusy(true);
    setError(null);
    const res = await submitReport(sb, target, id, reason, details);
    setBusy(false);
    if (res.ok) onDone(res.message);
    else setError(res);
  };

  return (
    <Sheet title={`Report ${label}`} onClose={onClose}>
      <p className="muted" style={{ margin: 0 }}>What’s wrong? Reports are private. The person isn’t told who reported them.</p>
      <div className="reason-list" role="radiogroup" aria-label="Reason">
        {REPORT_REASONS.map((r) => (
          <label key={r.id}>
            <input type="radio" name="report-reason" value={r.id} checked={reason === r.id} onChange={() => setReason(r.id)} />
            {r.label}
          </label>
        ))}
      </div>
      <div className="field">
        <label htmlFor="report-details">Anything else we should know? (optional)</label>
        <textarea
          id="report-details"
          className="input sheet-textarea"
          maxLength={REPORT_DETAILS_MAX}
          rows={3}
          value={details}
          onChange={(e) => setDetails(e.target.value)}
        />
      </div>
      {error && (
        <div className="notice err" role="alert">
          {error.message}{' '}
          {!error.ok && error.signin && <Link href={loginHref(here())} style={{ textDecoration: 'underline' }}>Log in</Link>}
        </div>
      )}
      <div className="sheet-actions">
        <button className="btn btn-glass btn-sm" data-close onClick={onClose}>Cancel</button>
        <button className="btn btn-primary btn-sm" onClick={() => void send()} disabled={!reason || busy}>
          {busy ? 'Sending…' : 'Submit report'}
        </button>
      </div>
    </Sheet>
  );
}

// ------------------------------------------------------------------ block
export function BlockSheet({ target, onClose, onDone }: { target: BlockTarget; onClose: () => void; onDone: (message: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sb = clientIsDemo ? null : browserSupabase();
  const go = async () => {
    if (!sb || busy) return;
    setBusy(true);
    const res = await block(sb, target);
    setBusy(false);
    if (!res.ok) { setError(res.message); return; }
    await refreshBlocked();
    onDone(res.message);
  };
  return (
    <Sheet title={target.kind === 'profile' ? `Block @${target.handle}?` : 'Block this anonymous poster?'} onClose={onClose}>
      <p className="muted" style={{ margin: 0 }}>{blockExplainer(target)}</p>
      {error && <div className="notice err" role="alert">{error}</div>}
      <div className="sheet-actions">
        <button className="btn btn-glass btn-sm" data-close onClick={onClose}>Cancel</button>
        <button className="btn btn-danger btn-sm" onClick={() => void go()} disabled={busy}>{busy ? 'Blocking…' : 'Block'}</button>
      </div>
    </Sheet>
  );
}

// ------------------------------------------------------------------ the ⋯ menu
type Open = null | 'menu' | 'report-pod' | 'report-profile' | 'block' | 'signin';

export function SafetyMenu({ blurb, profile, variant = 'inline', onToast, onBlocked }: {
  blurb?: BlurbRef;
  profile?: ProfileRef;
  variant?: 'rail' | 'inline';
  /** Where to show results; without it, they show under the button. */
  onToast?: (message: string) => void;
  onBlocked?: (target: BlockTarget) => void;
}) {
  const viewer = useViewerId();
  const blocked = useBlocked();
  const [open, setOpen] = useState<Open>(null);
  const [note, setNote] = useState<string | null>(null);
  const [signinWhat, setSigninWhat] = useState('report');
  const wrap = useRef<HTMLDivElement | null>(null);

  const author: ProfileRef | null = profile
    ?? (blurb && !blurb.is_anonymous && blurb.author.id ? { id: blurb.author.id, handle: blurb.author.handle, display_name: blurb.author.display_name } : null);
  // Your own anonymous pod has no author to compare with, so ask whether the row is yours.
  const ownsPod = useOwnsPod(blurb?.id ?? '', !!blurb?.viewer.is_author);
  const isSelf = ownsPod || (!!viewer && !!author && viewer === author.id);
  const authorBlocked = isProfileBlocked(blocked, author?.id);
  const blockTarget: BlockTarget | null = author
    ? { kind: 'profile', profileId: author.id, handle: author.handle }
    : blurb?.is_anonymous ? { kind: 'anonymous', blurbId: blurb.id } : null;

  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 6000);
    return () => clearTimeout(t);
  }, [note]);

  useEffect(() => {
    if (open !== 'menu') return;
    const onDown = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(null); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(null); };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); window.removeEventListener('keydown', onKey); };
  }, [open]);

  if (isSelf || viewer === undefined) return null;

  const show = (msg: string) => {
    setOpen(null);
    if (onToast) onToast(msg);
    else setNote(msg);
  };
  const needsLogin = (what: string, next: Open) => {
    if (viewer) setOpen(next);
    else { setSigninWhat(what); setOpen('signin'); }
  };
  const doUnblock = async () => {
    const sb = browserSupabase();
    if (!sb || !author) return;
    const res = await unblock(sb, 'profile', author.id);
    await refreshBlocked();
    show(res.ok ? `Unblocked @${author.handle}.` : res.message);
  };

  return (
    <div className={`safety safety-${variant}`} ref={wrap}>
      <button
        className={variant === 'rail' ? 'safety-trigger' : 'btn btn-glass btn-sm safety-trigger'}
        aria-label="More options"
        aria-haspopup="menu"
        aria-expanded={open === 'menu'}
        onClick={() => setOpen(open === 'menu' ? null : 'menu')}
      >
        {variant === 'rail' ? (
          <><span className="bubble"><MoreIcon /></span><span className="count">More</span></>
        ) : <MoreIcon size={18} />}
      </button>
      {open === 'menu' && (
        <div className="glass safety-pop" role="menu">
          {blurb && <button role="menuitem" onClick={() => needsLogin('report', 'report-pod')}>Report pod</button>}
          {author && <button role="menuitem" onClick={() => needsLogin('report', 'report-profile')}>Report @{author.handle}</button>}
          {author && authorBlocked && <button role="menuitem" onClick={() => void doUnblock()}>Unblock @{author.handle}</button>}
          {blockTarget && !authorBlocked && (
            <button role="menuitem" className="danger" onClick={() => needsLogin('block', 'block')}>
              {blockTarget.kind === 'profile' ? `Block @${blockTarget.handle}` : 'Block this anonymous poster'}
            </button>
          )}
        </div>
      )}
      {open === 'signin' && <SignInSheet what={signinWhat} onClose={() => setOpen(null)} />}
      {open === 'report-pod' && blurb && (
        <ReportSheet target="blurb" id={blurb.id} label="this pod" onClose={() => setOpen(null)} onDone={show} />
      )}
      {open === 'report-profile' && author && (
        <ReportSheet target="profile" id={author.id} label={`@${author.handle}`} onClose={() => setOpen(null)} onDone={show} />
      )}
      {open === 'block' && blockTarget && (
        <BlockSheet target={blockTarget} onClose={() => setOpen(null)} onDone={(m) => { show(m); onBlocked?.(blockTarget); }} />
      )}
      {note && <p className="safety-note" role="status">{note}</p>}
    </div>
  );
}

// ------------------------------------------------------------------ pod gate
/**
 * On a pod page (rendered for everyone): if you blocked its author, or a block hides it from you
 * (an anonymous block, or they blocked you), show that instead of the pod.
 */
export function PodGate({ pod, children }: { pod: BlurbCard; children: ReactNode }) {
  const blocked = useBlocked();
  const mine = useViewerPod(pod.id);
  const author = !pod.is_anonymous && pod.author.id ? { id: pod.author.id, handle: pod.author.handle, display_name: pod.author.display_name } : null;
  if (author && isProfileBlocked(blocked, author.id)) {
    return <BlockGate profile={author} onUnblocked={() => forgetViewerPod(pod.id)}>{children}</BlockGate>;
  }
  if (mine === null) {
    return (
      <div className="container" style={{ maxWidth: 560 }}>
        <div className="glass panel-block" style={{ textAlign: 'center' }} data-blocked-notice>
          <p style={{ margin: '0 0 12px' }}>This pod isn’t available to you. It may have been removed, or a block hides it.</p>
          <Link href="/listen" className="btn btn-glass btn-sm">Back to listening</Link>
        </div>
      </div>
    );
  }
  return <>{children}</>;
}

// ------------------------------------------------------------------ profile gate
/** On a profile you blocked: say so, offer Unblock, and hide their pods. */
export function BlockGate({ profile, children, onUnblocked }: { profile: ProfileRef; children: ReactNode; onUnblocked?: () => void }) {
  const blocked = useBlocked();
  const [busy, setBusy] = useState(false);
  if (!isProfileBlocked(blocked, profile.id)) return <>{children}</>;
  return (
    <div className="glass panel-block" style={{ textAlign: 'center' }} data-blocked-notice>
      <p style={{ margin: '0 0 12px' }}>You blocked <b>@{profile.handle}</b>. Their pods are hidden.</p>
      <button
        className="btn btn-glass btn-sm"
        disabled={busy}
        onClick={async () => {
          const sb = browserSupabase();
          if (!sb) return;
          setBusy(true);
          await unblock(sb, 'profile', profile.id);
          onUnblocked?.();
          await refreshBlocked();
          setBusy(false);
        }}
      >
        {busy ? 'Unblocking…' : `Unblock @${profile.handle}`}
      </button>
    </div>
  );
}
