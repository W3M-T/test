'use client';

import { displayPairingCode, isValidPairingCode, normalizePairingCode } from '@poddn/core';
import { useEffect, useState } from 'react';
import { browserSupabase, clientIsDemo } from '@/lib/client-data';
import { PasswordSignIn } from './auth/PasswordSignIn';
import { GlassesIcon, HeadsetIcon, SpeakerIcon } from './Icons';

type Step = 'loading' | 'signin' | 'code' | 'done';
type Note = { kind: 'ok' | 'err' | 'info'; text: string } | null;

export function LinkForm({ initialCode = '' }: { initialCode?: string }) {
  const [step, setStep] = useState<Step>(clientIsDemo ? 'code' : 'loading');
  const [code, setCode] = useState(initialCode);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);
  const [linked, setLinked] = useState<string | null>(null);

  useEffect(() => {
    const sb = browserSupabase();
    if (!sb) return;
    void sb.auth.getUser().then(({ data }) => setStep(data.user ? 'code' : 'signin'));
  }, []);

  const claim = async () => {
    const c = normalizePairingCode(code);
    if (!isValidPairingCode(c)) { setNote({ kind: 'err', text: 'Codes are 6 digits.' }); return; }
    if (clientIsDemo) {
      setNote({ kind: 'info', text: 'This is a demo deployment, so codes can’t be linked here. Once Supabase is connected, this links the device to your account instantly.' });
      return;
    }
    const sb = browserSupabase()!;
    setBusy(true);
    const { data, error } = await sb.rpc('claim_device_link', { p_code: c });
    setBusy(false);
    const res = data as { ok: boolean; error?: string; device_label?: string } | null;
    if (error || !res?.ok) setNote({ kind: 'err', text: error?.message ?? res?.error ?? 'That code didn’t work.' });
    else { setLinked(res.device_label ?? 'Your device'); setStep('done'); setNote(null); }
  };

  return (
    <div className="glass form-card">
      <span className="eyebrow">Pair a device</span>
      <h1>{step === 'done' ? `${linked} is linked` : 'Link your glasses, speaker or headset'}</h1>
      <div style={{ display: 'flex', gap: 14, color: 'var(--text-3)' }} aria-hidden>
        <GlassesIcon /> <SpeakerIcon /> <HeadsetIcon />
      </div>

      {step === 'loading' && <p className="muted">Checking your session…</p>}

      {step === 'signin' && (
        <PasswordSignIn
          sb={browserSupabase()!}
          next={`/link${code ? `?code=${code}` : ''}`}
          intro="First, log in to the account you want this device on."
          google
          finishSetup
          onSignedIn={() => { setStep('code'); setNote({ kind: 'ok', text: 'Logged in. Now enter the code from your device.' }); }}
        />
      )}

      {step === 'code' && (
        <>
          <ol className="steps">
            <li>On Alexa, say <b>“Alexa, ask Poddn to link my account.”</b></li>
            <li>On glasses or a headset, open Poddn and choose <b>Link this device</b>.</li>
            <li>Enter the 6-digit code it shows or says.</li>
          </ol>
          <div className="field">
            <label htmlFor="code">Device code</label>
            <input
              id="code"
              className="input code-input"
              inputMode="numeric"
              autoComplete="off"
              value={code.length > 3 ? displayPairingCode(code) : code}
              onChange={(e) => setCode(normalizePairingCode(e.target.value))}
              placeholder="000 000"
              aria-describedby="code-help"
            />
            <span id="code-help" className="faint" style={{ fontSize: 13 }}>Codes expire after 10 minutes.</span>
          </div>
          <button className="btn btn-primary" disabled={busy || code.length !== 6} onClick={claim}>{busy ? 'Linking…' : 'Link device'}</button>
        </>
      )}

      {step === 'done' && (
        <p className="muted" style={{ margin: 0 }}>You can like, save, follow and comment from {linked} now. Manage devices anytime in the Poddn app under Settings → Devices.</p>
      )}

      {clientIsDemo && step === 'code' && !note && (
        <div className="notice">Demo deployment — the pairing flow is shown for reference. Connect Supabase to link real devices.</div>
      )}
      {note && <div className={`notice${note.kind === 'ok' ? ' ok' : note.kind === 'err' ? ' err' : ''}`} role="status">{note.text}</div>}
    </div>
  );
}
