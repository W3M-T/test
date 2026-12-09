'use client';
/**
 * /settings: everything about your account in one place, reached from the gear on your own
 * profile or "Settings" in the account menu. Listening and notification choices are the same
 * server-side settings the phone app uses (lib/settings.ts).
 */
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { CAPTION_SIZES, type PushCategory } from '@poddn/core';
import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { AccountFrame } from '@/components/account/AccountFrame';
import { useCaptionSize } from '@/components/BigCaptions';
import { rememberCaptionSize } from '@/lib/resume';
import { browserPushState, sendTestPush, turnOffBrowserPush, turnOnBrowserPush, type BrowserPushState } from '@/lib/push';
import { PLAYBACK_RATES, updateMySettings, useMySettings, type SettingsPatch } from '@/lib/settings';
import { useWwtbMember, WWTB_URL } from '@/lib/wwtb-link';

const PUSH_ROWS: { key: PushCategory; title: string; sub: string }[] = [
  { key: 'replies', title: 'Voice replies & duets', sub: 'When someone talks back to you' },
  { key: 'comments', title: 'Comments', sub: 'Text comments on your pods' },
  { key: 'follows', title: 'New followers', sub: 'When someone follows you' },
  { key: 'likes', title: 'Likes', sub: 'Can be a lot' },
  { key: 'moderation', title: 'Account & safety', sub: 'Reviews, removals and account notices' },
];

const EMAIL_ROWS: { key: PushCategory; title: string; sub: string }[] = [
  { key: 'replies', title: 'Voice replies & duets', sub: 'When someone talks back to you' },
  { key: 'comments', title: 'Comments', sub: 'Text comments on your pods' },
  { key: 'follows', title: 'New followers', sub: 'When someone follows you' },
  { key: 'likes', title: 'Likes', sub: 'Off unless you want them' },
  { key: 'moderation', title: 'Account & safety', sub: 'Reviews, removals and account notices' },
];

export function SettingsPage() {
  return (
    <AccountFrame eyebrow="Account" title="Settings" backToSettings={false} demoNote="Settings aren’t available in this preview.">
      {(ctx) => <SettingsBody {...ctx} />}
    </AccountFrame>
  );
}

function SettingsBody({ sb, user, handle }: { sb: SupabaseClient; user: User; handle: string | null }) {
  const state = useMySettings();
  const [error, setError] = useState<string | null>(null);
  const [staff, setStaff] = useState<{ mod: boolean; admin: boolean }>({ mod: false, admin: false });
  const wwtb = useWwtbMember(sb, user.id);
  const captionSize = useCaptionSize();

  useEffect(() => {
    let live = true;
    void Promise.all([sb.rpc('am_i_moderator'), sb.rpc('am_i_admin')]).then(([m, a]) => {
      if (live) setStaff({ mod: m.data === true, admin: a.data === true });
    });
    return () => { live = false; };
  }, [sb]);

  const save = async (patch: SettingsPatch) => {
    setError(null);
    if (!(await updateMySettings(patch))) setError('That didn’t save. Check your connection and try again.');
  };

  const s = 'settings' in state ? state.settings : null;
  const ready = state.status === 'ready';

  return (
    <div className="settings">
      {error && <div className="notice err" role="alert">{error}</div>}
      {state.status === 'error' && <div className="notice err" role="alert">Your settings didn’t load. Refresh the page to try again.</div>}

      <Section title="Account">
        <Row title={handle ? `@${handle}` : 'Your profile'} sub={user.email ?? undefined}>
          {handle && <Link className="btn btn-glass btn-sm" href={`/u/${handle}?edit=1`}>Edit profile</Link>}
        </Row>
        <LinkRow href="/reset-password?next=%2Fsettings" title="Change password" />
      </Section>

      <Section title="Listening">
        <Toggle title="Autoplay" sub="Start each pod when you open the feed. It starts with the sound off until you tap for sound; after that, sound stays on."
          checked={s?.autoplay} disabled={!ready} onChange={(v) => void save({ autoplay: v })} />
        <Row title="Playback speed" stack>
          <div className="rate-picker" role="radiogroup" aria-label="Playback speed">
            {PLAYBACK_RATES.map((r) => (
              <button key={r} type="button" role="radio" aria-checked={s?.playback_rate === r} disabled={!ready}
                className={s?.playback_rate === r ? 'on' : ''} onClick={() => void save({ playback_rate: r })}>
                {r}×
              </button>
            ))}
          </div>
        </Row>
        <Row title="Captions" sub="The big words on each pod. Off shows the title instead. Kept in this browser." stack>
          <div className="rate-picker" role="radiogroup" aria-label="Caption size">
            {CAPTION_SIZES.map((c) => (
              <button key={c} type="button" role="radio" aria-checked={captionSize === c}
                className={captionSize === c ? 'on' : ''} onClick={() => rememberCaptionSize(c)}>
                {c === 'standard' ? 'Standard' : c === 'large' ? 'Large' : 'Off'}
              </button>
            ))}
          </div>
        </Row>
        <Toggle title="Narrator" sub="Announce who’s talking before each pod"
          checked={s?.narrator} disabled={!ready} onChange={(v) => void save({ narrator: v })} />
        <Toggle title="Sound effects" sub="Short sounds confirm likes, saves and posts"
          checked={s?.earcons} disabled={!ready} onChange={(v) => void save({ earcons: v })} />
      </Section>

      <Section title="Notifications in this browser">
        <BrowserPush sb={sb} />
      </Section>

      <Section title="Push notifications" note="What reaches your phone in the Poddn app, and the browsers where you turn notifications on.">
        {PUSH_ROWS.map((r) => (
          <Toggle key={r.key} title={r.title} sub={r.sub} checked={s?.push[r.key]} disabled={!ready}
            onChange={(v) => void save({ push: { [r.key]: v } })} />
        ))}
      </Section>

      <Section title="Email" note={<>When something waits 30 minutes without you seeing it, we email a short summary{user.email ? <> to <b>{user.email}</b></> : null}. At most one email every 6 hours.</>}>
        {EMAIL_ROWS.map((r) => (
          <Toggle key={r.key} title={r.title} sub={r.sub} checked={s?.email[r.key]} disabled={!ready}
            onChange={(v) => void save({ email: { [r.key]: v } })} />
        ))}
      </Section>

      <Section title="Privacy & safety">
        <LinkRow href="/account/blocked" title="Blocked accounts" sub="People and anonymous voices you’ve blocked" />
      </Section>

      <Section title="Devices">
        <LinkRow href="/link" title="Pair Alexa, glasses or VR" sub="Enter the 6-digit code your device shows or says" />
      </Section>

      {wwtb && (
        <Section title="Team">
          <a href={WWTB_URL} className="settings-row settings-link" data-wwtb-dashboard>
            <span className="settings-text"><b>WWTB dashboard</b><span>Your team’s topic board, chat and rundown</span></span>
            <span className="settings-chevron" aria-hidden>›</span>
          </a>
        </Section>
      )}

      {(staff.mod || staff.admin) && (
        <Section title="Staff">
          {staff.mod && <LinkRow href="/mod" title="Moderation console" sub="Reports and pods held for review" />}
          {staff.admin && <LinkRow href="/admin" title="Admin console" sub="People, activity and system health" />}
        </Section>
      )}

      <Section title="About">
        <LinkRow href="/guidelines" title="Community Guidelines" />
        <LinkRow href="/safety" title="Safety & reporting" />
        <LinkRow href="/privacy" title="Privacy Policy" />
        <LinkRow href="/terms" title="Terms of Service" />
        <LinkRow href="/support" title="Help & support" />
      </Section>

      <Section title="Your data">
        <LinkRow href="/account/export" title="Download your data" sub="A copy of everything you’ve shared" />
        <LinkRow href="/account/delete" title="Delete account" sub="Permanently remove your account and pods" danger />
      </Section>

      <button type="button" className="btn btn-glass" data-settings-logout
        onClick={() => void sb.auth.signOut().then(() => { window.location.href = '/listen'; })}>
        Log out
      </button>
    </div>
  );
}

function Section({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="settings-section" aria-label={title}>
      <h2>{title}</h2>
      <div className="settings-list">{children}</div>
      {note && <p className="faint settings-note">{note}</p>}
    </section>
  );
}

function Row({ title, sub, children, stack }: { title: ReactNode; sub?: ReactNode; children?: ReactNode; stack?: boolean }) {
  return (
    <div className={`settings-row${stack ? ' settings-row-stack' : ''}`}>
      <span className="settings-text"><b>{title}</b>{sub && <span>{sub}</span>}</span>
      {children}
    </div>
  );
}

function LinkRow({ href, title, sub, danger }: { href: string; title: string; sub?: string; danger?: boolean }) {
  return (
    <Link href={href} className={`settings-row settings-link${danger ? ' danger' : ''}`}>
      <span className="settings-text"><b>{title}</b>{sub && <span>{sub}</span>}</span>
      <span className="settings-chevron" aria-hidden>›</span>
    </Link>
  );
}

function Toggle({ title, sub, checked, disabled, onChange }: {
  title: string; sub?: string; checked: boolean | undefined; disabled?: boolean; onChange: (v: boolean) => void;
}) {
  return (
    <label className="settings-row anon-toggle settings-toggle">
      <span className="settings-text"><b>{title}</b>{sub && <span>{sub}</span>}</span>
      <input type="checkbox" role="switch" checked={!!checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="track" aria-hidden><span className="knob" /></span>
    </label>
  );
}

const PUSH_NOTES: Record<Exclude<BrowserPushState, 'loading' | 'on' | 'off'>, string> = {
  'install-first': 'On iPhone and iPad, add Poddn to your Home Screen first: tap Share, then “Add to Home Screen”. Open Poddn from there and turn notifications on.',
  unsupported: 'This browser can’t show notifications. Try Chrome, Edge, Firefox or Safari.',
  blocked: 'Notifications are blocked for poddn.com. Allow them in your browser’s site settings, then reload this page.',
};

/** Turn notifications on or off for this browser, and send a test to every device. */
function BrowserPush({ sb }: { sb: SupabaseClient }) {
  const [state, setState] = useState<BrowserPushState>('loading');
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let live = true;
    void browserPushState(sb).then((st) => { if (live) setState(st); }, () => { if (live) setState('unsupported'); });
    return () => { live = false; };
  }, [sb]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setFlash(null);
    try {
      await fn();
    } catch (e) {
      setFlash({ ok: false, text: (e as Error).message || 'That didn’t work. Try again.' });
    } finally {
      setBusy(false);
    }
  };

  const on = () => run(async () => {
    const st = await turnOnBrowserPush(sb);
    setState(st);
    setFlash(st === 'on'
      ? { ok: true, text: 'Notifications are on for this browser. Send a test to check.' }
      : { ok: false, text: 'Notifications weren’t allowed. You can try again any time.' });
  });
  const off = () => run(async () => {
    setState(await turnOffBrowserPush(sb));
    setFlash({ ok: true, text: 'Notifications are off for this browser.' });
  });
  const test = () => run(async () => {
    const r = await sendTestPush(sb);
    const n = r.app_devices + r.browsers;
    setFlash({ ok: true, text: n === 1 ? 'Test sent. It should arrive in a few seconds.' : `Test sent to your ${n} devices. It should arrive in a few seconds.` });
  });

  const note = state in PUSH_NOTES ? PUSH_NOTES[state as keyof typeof PUSH_NOTES] : null;
  return (
    <>
      <Row title="Notifications" sub={state === 'on' ? 'On for this browser' : state === 'loading' ? 'Checking…' : note ?? 'Get replies, comments and new followers here, even when Poddn isn’t open'}>
        {state === 'off' && <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void on()} data-push-on>Turn on</button>}
        {state === 'on' && <button type="button" className="btn btn-glass btn-sm" disabled={busy} onClick={() => void off()} data-push-off>Turn off</button>}
      </Row>
      {state === 'on' && (
        <Row title="Send a test" sub="To this browser and every other device you get notifications on">
          <button type="button" className="btn btn-glass btn-sm" disabled={busy} onClick={() => void test()} data-push-test>Send</button>
        </Row>
      )}
      {flash && <div className={`notice ${flash.ok ? 'ok' : 'err'} settings-flash`} role="status">{flash.text}</div>}
    </>
  );
}
