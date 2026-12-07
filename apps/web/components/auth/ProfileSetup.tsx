'use client';
/**
 * First-time profile setup after an account is confirmed: username (pre-filled with the one
 * picked at sign-up), date of birth and interests (tags). People are shown by username only, so
 * there's no name to fill in. complete_onboarding() enforces the username rules and the age gate
 * (MIN_AGE) in the database.
 */
import { HANDLE_RULES, handleFormatProblem, MAX_TAGS, normalizeHandle, TAGS, type HandleCheck, MIN_AGE } from '@poddn/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useEffect, useRef, useState } from 'react';
import { ageFrom, birthdateProblem } from '@/lib/auth';

export interface OwnProfile { handle: string; display_name: string; onboarded_at: string | null; topics: string[] }

const MAX_TOPICS = MAX_TAGS;

/** Your profile row; null when there is none. Throws when it couldn't be read (offline, server error). */
export async function loadOwnProfile(sb: SupabaseClient, uid: string): Promise<OwnProfile | null> {
  const { data, error } = await sb.from('profiles').select('handle, display_name, onboarded_at, topics').eq('id', uid).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as OwnProfile | null) ?? null;
}

export function ProfileSetup({ sb, profile, onDone, onBlocked, onSignOut }: {
  sb: SupabaseClient;
  profile: OwnProfile;
  onDone: () => void;
  onBlocked: (message: string) => void;
  onSignOut: () => void;
}) {
  const [handle, setHandle] = useState(profile.handle);
  const [birthdate, setBirthdate] = useState('');
  const [topics, setTopics] = useState<string[]>(profile.topics ?? []);
  const [moreTags, setMoreTags] = useState(false);
  const [check, setCheck] = useState<HandleCheck | null>(null);
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  const formatProblem = handleFormatProblem(handle);
  const unchanged = handle === profile.handle;

  // Live availability (debounced). Your current username is always yours to keep.
  useEffect(() => {
    if (formatProblem || unchanged) { setCheck(null); setChecking(false); return; }
    const id = ++seq.current;
    setChecking(true);
    const t = setTimeout(() => {
      void sb.rpc('check_handle', { p_handle: handle }).then(({ data, error: e }) => {
        if (id !== seq.current) return;
        setChecking(false);
        setCheck(e ? null : (data as HandleCheck));
      });
    }, 400);
    return () => clearTimeout(t);
  }, [formatProblem, handle, sb, unchanged]);

  const handleNote = formatProblem
    ?? (unchanged ? null : checking ? 'Checking…' : check && !check.available ? check.reason : check?.available ? 'Available' : null);
  const handleOk = !formatProblem && (unchanged || check?.available === true);
  // Only a missing or impossible date stops the form here. An underage date goes to the server,
  // which applies the age rule (and the account block) itself, so it can't be retried with
  // another date in the same session.
  const dobInvalid = !birthdate || ageFrom(birthdate) === null;
  const dobProblem = birthdate && dobInvalid ? birthdateProblem(birthdate) : null;
  const canSubmit = handleOk && !dobInvalid && !busy;

  const submit = async () => {
    setBusy(true);
    setError(null);
    const { data, error: e } = await sb.rpc('complete_onboarding', {
      p_handle: handle, p_display_name: '', p_topics: topics, p_birthdate: birthdate,
    });
    setBusy(false);
    const res = data as { ok?: boolean; code?: string; error?: string } | null;
    if (res?.code === 'underage') { onBlocked(res.error ?? `You need to be ${MIN_AGE} or older to use Poddn.`); return; }
    if (e || !res?.ok) { setError(e?.message ?? res?.error ?? 'That didn’t save. Try again.'); return; }
    onDone();
  };

  const toggleTopic = (slug: string) =>
    setTopics((t) => (t.includes(slug) ? t.filter((x) => x !== slug) : t.length >= MAX_TOPICS ? t : [...t, slug]));

  return (
    <div className="glass form-card login-card login-card-wide">
      <span className="eyebrow">Almost there</span>
      <h1>Set up your profile</h1>
      <form className="login-form" onSubmit={(e) => { e.preventDefault(); if (canSubmit) void submit(); }}>
        <div className="field">
          <label htmlFor="setup-handle">Username</label>
          <div className="handle-input">
            <span aria-hidden>@</span>
            <input id="setup-handle" className="input" autoComplete="username" spellCheck={false} value={handle}
              onChange={(e) => setHandle(normalizeHandle(e.target.value))} aria-describedby="setup-handle-note" />
          </div>
          <span id="setup-handle-note" className={`faint handle-note${handleOk && !unchanged ? ' ok' : handleNote && !handleOk ? ' bad' : ''}`}>
            {handleNote ?? HANDLE_RULES}
          </span>
          {check && !check.available && check.suggestions.length > 0 && (
            <div className="chips">
              {check.suggestions.map((s) => (
                <button key={s} type="button" className="pill" onClick={() => setHandle(s)}>@{s}</button>
              ))}
            </div>
          )}
        </div>
        <div className="field">
          <label htmlFor="setup-dob">Date of birth</label>
          <input id="setup-dob" className="input" type="date" value={birthdate} max={new Date().toISOString().slice(0, 10)}
            onChange={(e) => setBirthdate(e.target.value)} aria-describedby="setup-dob-note" />
          <span id="setup-dob-note" className={`faint handle-note${dobProblem ? ' bad' : ''}`}>
            {dobProblem ?? 'Never shown on your profile. It can’t be changed later.'}
          </span>
        </div>
        <fieldset className="field topics-field">
          <legend>Who do you want to hear from? <span className="faint">(optional, up to {MAX_TOPICS})</span></legend>
          <p className="faint topics-note">Every kind of parent is here. Pick the ones you relate to, or the ages of your kids.</p>
          <div className="chips">
            {TAGS.filter((t) => moreTags || t.parent || topics.includes(t.slug)).map((t) => (
              <button key={t.slug} type="button" className={`pill${topics.includes(t.slug) ? ' active' : ''}`}
                aria-pressed={topics.includes(t.slug)} onClick={() => toggleTopic(t.slug)}>
                #{t.name}
              </button>
            ))}
            {!moreTags && <button type="button" className="pill more-tags" onClick={() => setMoreTags(true)}>More</button>}
          </div>
        </fieldset>
        <button type="submit" className="btn btn-primary" disabled={!canSubmit}>{busy ? 'Saving…' : 'Finish'}</button>
        {error && <div className="notice err" role="alert">{error}</div>}
        <button type="button" className="mod-link" onClick={onSignOut}>Sign out</button>
      </form>
    </div>
  );
}
