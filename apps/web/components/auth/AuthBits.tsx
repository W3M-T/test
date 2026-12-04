'use client';
/** Small pieces shared by the sign-in, sign-up and password pages. */
import { useState } from 'react';

export type Note = { kind: 'ok' | 'err' | 'info'; text: React.ReactNode } | null;

export function AuthCard({ eyebrow, title, wide, children }: { eyebrow: string; title: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <div className={`glass form-card login-card${wide ? ' login-card-wide' : ''}`}>
      <span className="eyebrow">{eyebrow}</span>
      <h1>{title}</h1>
      {children}
    </div>
  );
}

export function NoteView({ note }: { note: Note }) {
  if (!note) return null;
  return (
    <div className={`notice${note.kind === 'ok' ? ' ok' : note.kind === 'err' ? ' err' : ''}`} role={note.kind === 'err' ? 'alert' : 'status'}>
      {note.text}
    </div>
  );
}

export function PasswordField({ id, label, value, onChange, autoComplete, autoFocus, hint }: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete: 'current-password' | 'new-password';
  autoFocus?: boolean;
  hint?: React.ReactNode;
}) {
  const [shown, setShown] = useState(false);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="pw-input">
        <input id={id} className="input" type={shown ? 'text' : 'password'} autoComplete={autoComplete} autoFocus={autoFocus}
          value={value} onChange={(e) => onChange(e.target.value)} aria-describedby={hint ? `${id}-hint` : undefined} />
        <button type="button" className="pw-toggle" onClick={() => setShown((s) => !s)} aria-pressed={shown} aria-controls={id}>
          {shown ? 'Hide' : 'Show'}
        </button>
      </div>
      {hint && <span id={`${id}-hint`} className="faint handle-note">{hint}</span>}
    </div>
  );
}

export function CodeField({ id, value, onChange, help }: { id: string; value: string; onChange: (v: string) => void; help?: string }) {
  return (
    <div className="field">
      <label htmlFor={id}>6-digit code</label>
      <input id={id} className="input code-input" inputMode="numeric" autoComplete="one-time-code" autoFocus maxLength={10}
        value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))} aria-describedby={help ? `${id}-help` : undefined} />
      {help && <span id={`${id}-help`} className="faint" style={{ fontSize: 13 }}>{help}</span>}
    </div>
  );
}
