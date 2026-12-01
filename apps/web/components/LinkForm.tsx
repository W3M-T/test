'use client';

import { displayPairingCode, isValidPairingCode, normalizePairingCode } from '@poddn/core';
import { useEffect, useState } from 'react';
import { browserSupabase, clientIsDemo } from '@/lib/client-data';
import { GlassesIcon, HeadsetIcon, SpeakerIcon } from './Icons';

type Step = 'loading' | 'email' | 'otp' | 'code' | 'done';
type Note = { kind: 'ok' | 'err' | 'info'; text: string } | null;

export function LinkForm({ initialCode = '' }: { initialCode?: string }) {
  const [step, setStep] = useState<Step>(clientIsDemo ? 'code' : 'loading');
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [code, setCode] = useState(initialCode);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);
  const [linked, setLinked] = useState<string | null>(null);

  useEffect(() => {
    const sb = browserSupabase();
    if (!sb) return;
    void sb.auth.getUser().then(({ data }) => setStep(data.user ? 'code' : 'email'));
  }, []);

  const sendOtp = async () => {
    const sb = browserSupabase();
    if (!sb) return;
    setBusy(true);
    setNote(null);
    const { error } = await sb.auth.signInWithOtp({ email: email.trim(), options: { shouldCreateUser: true } });
    setBusy(false);
    if (error) setNote({ kind: 'err', text: error.message });
    else { setStep('otp'); setNote({ kind: 'info', text: `We sent a 6-digit code to ${email.trim()}.` }); }
  };

  const verifyOtp = async () => {
    const sb = browserSupabase();
    if (!sb) return;
    setBusy(true);
    const { error } = await sb.auth.verifyOtp({ email: email.trim(), token: otp.trim(), type: 'email' });
    setBusy(false);
    if (error) setNote({ kind: 'err', text: error.message });
    else { setStep('code'); setNote({ kind: 'ok', text: 'Signed in. Now enter the code from your device.' }); }
  };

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

      {step === 'email' && (
        <>
          <p className="muted" style={{ margin: 0 }}>First, sign in with your email. We’ll send you a 6-digit code — no password needed.</p>
          <div className="field">
            <label htmlFor="email">Email</label>
            <input id="email" className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          </div>
          <button className="btn btn-primary" disabled={busy || !email.includes('@')} onClick={sendOtp}>{busy ? 'Sending…' : 'Send sign-in code'}</button>
        </>
      )}

      {step === 'otp' && (
        <>
          <div className="field">
            <label htmlFor="otp">Code from your email</label>
            <input id="otp" className="input code-input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} />
          </div>
          <button className="btn btn-primary" disabled={busy || otp.length !== 6} onClick={verifyOtp}>{busy ? 'Checking…' : 'Sign in'}</button>
        </>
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
