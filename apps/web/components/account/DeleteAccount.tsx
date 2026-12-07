'use client';
import { useState } from 'react';
import { LEGAL } from '@/lib/legal';
import { APPLE_STOP_USING, handlesMatch, requestAccountDeletion, usesAppleSignIn } from '@/lib/account';
import { AccountFrame } from './AccountFrame';

export function DeleteAccount() {
  return (
    <AccountFrame
      eyebrow="Account"
      title="Delete your Poddn account"
      danger
      demoNote={<>This is a demo deployment, so there are no real accounts to delete. On the live site you log in, type your username to confirm, and the account is deleted.</>}
      info={<DeletionInfo />}
    >
      {({ sb, user, handle }) => <DeleteForm sb={sb} handle={handle} apple={usesAppleSignIn(user)} />}
    </AccountFrame>
  );
}

function DeletionInfo() {
  return (
    <div>
      <p className="muted" style={{ margin: '0 0 6px' }}><b>How it works:</b> log in → type your username → confirm. You can also do this in the Poddn app under Settings → Account.</p>
      <p className="muted" style={{ margin: '0 0 8px' }}>Deleting your account permanently removes:</p>
      <ul className="list-tight">
        <li>Your profile, username and photo</li>
        <li>Every pod, voice reply and comment you posted (including anonymous ones)</li>
        <li>Your likes, saves, follows, listening history and settings</li>
        <li>Paired devices (Alexa, glasses, headsets) and notification tokens</li>
      </ul>
      <p className="faint" style={{ margin: '10px 0 0', fontSize: 13.5 }}>
        Everything disappears from Poddn immediately. Files and records are purged within {LEGAL.deletionPurgeDays} days, and encrypted backups roll off after {LEGAL.backupRetentionDays} days. Records of moderation decisions are kept for {LEGAL.moderationRecordYears} years where the law requires. Want a copy first? <a href="/account/export" style={{ textDecoration: 'underline' }}>Download your data</a>.
      </p>
    </div>
  );
}

function DeleteForm({ sb, handle, apple = false }: { sb: Parameters<typeof requestAccountDeletion>[0] & { auth: { signOut: () => Promise<unknown> } }; handle: string | null; apple?: boolean }) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  if (done) {
    return (
      <div className="notice ok" role="status">
        Your account is deleted. Your profile and posts are gone from Poddn now, and the remaining files and records are purged within {LEGAL.deletionPurgeDays} days. You’ve been signed out.
        {apple && <p style={{ margin: '8px 0 0' }}>{APPLE_STOP_USING}</p>}
      </div>
    );
  }

  const del = async () => {
    setBusy(true);
    setError(null);
    const res = await requestAccountDeletion(sb, typed, handle);
    setBusy(false);
    if (!res.ok) setError(res.error);
    else {
      setDone(true);
      await sb.auth.signOut();
    }
  };

  return (
    <>
      {apple && <div className="notice" role="note">{APPLE_STOP_USING}</div>}
      <div className="field">
        <label htmlFor="confirm-handle">Type <b>{handle ? `@${handle}` : 'your username'}</b> to confirm</label>
        <input id="confirm-handle" className="input" autoComplete="off" autoCapitalize="none" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={handle ?? 'username'} />
      </div>
      <button className="btn btn-danger" disabled={busy || !handlesMatch(typed, handle)} onClick={del}>
        {busy ? 'Deleting…' : 'Permanently delete my account'}
      </button>
      {error && <div className="notice err" role="alert">{error}</div>}
    </>
  );
}
