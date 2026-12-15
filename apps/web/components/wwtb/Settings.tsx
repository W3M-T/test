'use client';
/**
 * WWTB Settings: add WWTB to the home screen, push notifications (per device, plus what to be
 * notified about), and email (missed-chat digest, board updates). Notification choices live in the
 * database (wwtb_notify_*); the worker sends pushes and emails from them.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  base64UrlToBytes, browserOf, deviceLabel, installPrompt, installSteps, isStandalone, onInstallPrompt, platformOf, pushSupported,
  usedInstallPrompt, WWTB_VAPID_PUBLIC_KEY, workerRegistration,
} from '@/lib/wwtb/pwa';
import type { NotifyPrefs, NotifySettings, PushDevice } from '@/lib/wwtb/types';
import { isEmbedded } from '@/lib/wwtb/embedded';
import { errorText, useWwtb } from './context';
import { Shell } from './Shell';

type Flash = { ok: boolean; text: string } | null;

function Section({ id, eyebrow, title, children }: { id: string; eyebrow: string; title: string; children: ReactNode }) {
  return (
    <section className="gl sset" aria-labelledby={id}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span className="eb">{eyebrow}</span>
        <h2 id={id} className="sh2">{title}</h2>
      </div>
      {children}
    </section>
  );
}

function Toggle({ label, hint, on, disabled, onChange }: { label: string; hint?: string; on: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className={`srow${disabled ? ' off' : ''}`}>
      <span className="stx">
        <b>{label}</b>
        {hint ? <span className="t3">{hint}</span> : null}
      </span>
      <input type="checkbox" role="switch" className="sw" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} aria-label={label} />
    </label>
  );
}

function Choice<T extends string>({ label, hint, value, options, disabled, onChange }: {
  label: string; hint?: string; value: T; options: [T, string][]; disabled?: boolean; onChange: (v: T) => void;
}) {
  return (
    <div className={`srow col${disabled ? ' off' : ''}`} role="radiogroup" aria-label={label}>
      <span className="stx">
        <b>{label}</b>
        {hint ? <span className="t3">{hint}</span> : null}
      </span>
      <div className="sseg">
        {options.map(([v, text]) => (
          <button key={v} type="button" role="radio" aria-checked={value === v} className={value === v ? 'on' : undefined} disabled={disabled} onClick={() => onChange(v)}>
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ home screen
function InstallSection() {
  const [installed, setInstalled] = useState(false);
  const [canPrompt, setCanPrompt] = useState(false);
  const [steps, setSteps] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const ua = navigator.userAgent;
    setInstalled(isStandalone());
    setSteps(installSteps(platformOf(ua, navigator.maxTouchPoints), browserOf(ua)));
    const sync = () => setCanPrompt(!!installPrompt());
    sync();
    const off = onInstallPrompt(sync);
    const onInstalled = () => setInstalled(true);
    window.addEventListener('appinstalled', onInstalled);
    return () => { off(); window.removeEventListener('appinstalled', onInstalled); };
  }, []);

  const install = async () => {
    const p = installPrompt();
    if (!p) return;
    setBusy(true);
    try {
      await p.prompt();
      const choice = await p.userChoice;
      if (choice.outcome === 'accepted') setInstalled(true);
    } finally {
      usedInstallPrompt();
      setBusy(false);
    }
  };

  return (
    <Section id="install-h" eyebrow="App" title="Add to home screen">
      <p className="ds t2">Open WWTB like an app, straight from your home screen or dock, with its own icon and an unread badge.</p>
      {installed ? (
        <div className="nt ok" role="status">WWTB is on this device’s home screen. You’re using it now.</div>
      ) : canPrompt ? (
        <button type="button" className="btn bp" style={{ alignSelf: 'flex-start' }} disabled={busy} onClick={() => void install()}>
          Add WWTB to home screen
        </button>
      ) : steps ? (
        <div className="nt"><b>How:</b> {steps}</div>
      ) : null}
    </Section>
  );
}

// ------------------------------------------------------------------ push
type DeviceState = 'checking' | 'unsupported' | 'needs-install' | 'blocked' | 'off' | 'on';

function PushSection({ settings, onChange, onPrefs }: { settings: Extract<NotifySettings, { member: true }>; onChange: (s: NotifySettings) => void; onPrefs: (p: Partial<NotifyPrefs>) => void }) {
  const { api, base } = useWwtb();
  const [state, setState] = useState<DeviceState>('checking');
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<Flash>(null);
  const known = settings.devices.some((d) => d.endpoint === endpoint);

  useEffect(() => {
    let live = true;
    (async () => {
      if (isEmbedded()) { if (live) setState('unsupported'); return; }
      if (!pushSupported()) {
        const ios = platformOf(navigator.userAgent, navigator.maxTouchPoints) === 'ios';
        if (live) setState(ios && !isStandalone() ? 'needs-install' : 'unsupported');
        return;
      }
      if (Notification.permission === 'denied') { if (live) setState('blocked'); return; }
      const reg = await workerRegistration(base);
      const sub = await reg?.pushManager.getSubscription();
      if (!live) return;
      setEndpoint(sub?.endpoint ?? null);
      setState(sub ? 'on' : 'off');
    })().catch(() => live && setState('off'));
    return () => { live = false; };
  }, [base]);

  const refresh = useCallback(async () => onChange(await api.notifySettings()), [api, onChange]);

  const turnOn = async () => {
    setBusy(true);
    setFlash(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setState(permission === 'denied' ? 'blocked' : 'off');
        setFlash({ ok: false, text: 'Notifications weren’t allowed. You can try again any time.' });
        return;
      }
      const reg = await workerRegistration(base);
      if (!reg) throw new Error('This browser couldn’t start notifications. Reload the page and try again.');
      await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlToBytes(WWTB_VAPID_PUBLIC_KEY) });
      const json = sub.toJSON();
      if (!json.keys?.p256dh || !json.keys.auth) throw new Error('This browser gave an unusable push key.');
      await api.pushSubscribe(sub.endpoint, json.keys.p256dh, json.keys.auth, deviceLabel(navigator.userAgent, navigator.maxTouchPoints));
      setEndpoint(sub.endpoint);
      setState('on');
      await refresh();
      setFlash({ ok: true, text: 'Notifications are on for this device. Send a test to check.' });
    } catch (e) {
      // The browser's own push service refused (no connection to it, or a privacy setting).
      const text = e instanceof DOMException && /registration failed|push service/i.test(e.message)
        ? 'This browser couldn’t reach its push service. Check your connection (and any privacy settings that block notifications), then try again.'
        : errorText(e);
      setFlash({ ok: false, text });
    } finally {
      setBusy(false);
    }
  };

  const turnOff = async () => {
    setBusy(true);
    setFlash(null);
    try {
      const reg = await workerRegistration(base);
      const sub = await reg?.pushManager.getSubscription();
      const ep = sub?.endpoint ?? endpoint;
      await sub?.unsubscribe().catch(() => false);
      if (ep) await api.pushUnsubscribe({ endpoint: ep });
      setEndpoint(null);
      setState('off');
      await refresh();
      setFlash({ ok: true, text: 'Notifications are off for this device.' });
    } catch (e) {
      setFlash({ ok: false, text: errorText(e) });
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setBusy(true);
    setFlash(null);
    try {
      const n = await api.pushTest();
      setFlash({ ok: true, text: n === 1 ? 'Test sent. It should arrive in a few seconds.' : `Test sent to your ${n} devices.` });
    } catch (e) {
      setFlash({ ok: false, text: errorText(e) });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (d: PushDevice) => {
    setFlash(null);
    try {
      await api.pushUnsubscribe({ id: d.id });
      if (d.endpoint === endpoint) setState('off');
      await refresh();
    } catch (e) {
      setFlash({ ok: false, text: errorText(e) });
    }
  };

  const on = state === 'on' && known;
  const prefs = settings.prefs;
  const embedded = isEmbedded();
  const phones = settings.app_devices ?? 0;
  const canTest = settings.devices.length > 0 || (prefs.push_app && phones > 0);
  return (
    <Section id="push-h" eyebrow="Notifications" title="Push notifications">
      <Toggle
        label="Poddn app"
        hint={phones > 0
          ? `On your phone, through the Poddn app${phones > 1 ? ` (${phones} phones)` : ''}.`
          : embedded
            ? 'Allow notifications for Poddn in your phone’s settings, then come back.'
            : 'Get the Poddn app on your phone, sign in, and allow notifications.'}
        on={prefs.push_app}
        onChange={(v) => onPrefs({ push_app: v })}
      />
      {embedded ? null : <div className="srow">
        <span className="stx">
          <b>This device</b>
          <span className="t3">
            {state === 'checking' ? 'Checking…'
              : state === 'unsupported' ? 'This browser can’t show notifications from websites.'
              : state === 'needs-install' ? 'On iPhone and iPad, add WWTB to your home screen first (see above), then open it from there and turn notifications on.'
              : state === 'blocked' ? 'Notifications are blocked for WWTB in this browser’s settings. Allow them there, then come back.'
              : on ? 'On. New messages and board news show up here.'
              : 'Off.'}
          </span>
        </span>
        {state === 'off' || (state === 'on' && !known) ? (
          <button type="button" className="btn bp sm" disabled={busy} onClick={() => void turnOn()}>Turn on</button>
        ) : on ? (
          <button type="button" className="btn bg sm" disabled={busy} onClick={() => void turnOff()}>Turn off</button>
        ) : null}
      </div>}

      {flash ? <div className={`nt ${flash.ok ? 'ok' : 'err'}`} role={flash.ok ? 'status' : 'alert'}>{flash.text}</div> : null}

      <Choice
        label="Chat messages"
        hint="Not while you have the chat open."
        value={prefs.push_chat}
        options={[['all', 'All'], ['replies', 'Replies to me'], ['off', 'Off']]}
        onChange={(v) => onPrefs({ push_chat: v })}
      />
      <Toggle label="Board updates" hint="A new board opens, topics are added, the week closes or moves." on={prefs.push_board} onChange={(v) => onPrefs({ push_board: v })} />

      {canTest && (embedded || settings.devices.length === 0) ? (
        <button type="button" className="btn bq sm" style={{ height: 36, padding: 0, alignSelf: 'flex-start' }} disabled={busy} onClick={() => void test()}>Send a test</button>
      ) : null}

      {!embedded && settings.devices.length > 0 ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
            <b style={{ fontSize: 15 }}>Your browsers</b>
            <button type="button" className="btn bq sm" style={{ height: 36, padding: 0 }} disabled={busy} onClick={() => void test()}>Send a test</button>
          </div>
          <ul className="sdev">
            {settings.devices.map((d) => (
              <li key={d.id}>
                <span className="stx">
                  <b>{d.label || 'A browser'}{d.endpoint === endpoint ? <span className="pill" style={{ marginLeft: 8, height: 22 }}>This device</span> : null}</b>
                  <span className="t3">Added {new Date(d.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</span>
                </span>
                <button type="button" className="btn bq sm" style={{ height: 36, padding: 0 }} onClick={() => void remove(d)} aria-label={`Remove ${d.label || 'device'}`}>Remove</button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </Section>
  );
}

// ------------------------------------------------------------------ screen
export function SettingsScreen() {
  const { api, me, base, signOut } = useWwtb();
  const [settings, setSettings] = useState<NotifySettings | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setSettings(await api.notifySettings());
      setLoadError(null);
    } catch (e) {
      setLoadError(errorText(e));
    }
  }, [api]);
  useEffect(() => { void load(); }, [load]);

  const savePrefs = async (p: Partial<NotifyPrefs>) => {
    if (!settings?.member) return;
    const before = settings;
    setSettings({ ...settings, prefs: { ...settings.prefs, ...p } });
    setSaveError(null);
    try {
      setSettings(await api.notifyUpdate(p));
    } catch (e) {
      setSettings(before);
      setSaveError(errorText(e));
    }
  };

  return (
    <Shell base={base} name={me.name} hue={me.hue} email={me.email} isAdmin={me.isAdmin} active="settings" onSignOut={signOut}>
      <div className="narrow sstack">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span className="eb">WWTB</span>
          <h1 className="h1">Settings</h1>
        </div>

        {isEmbedded() ? null : <InstallSection />}

        {saveError ? <div className="nt err" role="alert">{saveError}</div> : null}

        {settings === null ? (
          loadError ? (
            <div className="nt err" role="alert" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              {loadError}
              <button type="button" className="btn bg sm" onClick={() => void load()}>Try again</button>
            </div>
          ) : (
            <div className="gl sset"><div className="sk" /><div className="sk" style={{ width: '70%' }} /></div>
          )
        ) : !settings.member ? (
          <div className="nt">Notifications are for people on the roster. Link your account to the roster in Admin to turn them on.</div>
        ) : (
          <>
            <PushSection settings={settings} onChange={setSettings} onPrefs={(p) => void savePrefs(p)} />
            <Section id="email-h" eyebrow="Notifications" title="Email">
              <p className="ds t2">
                {settings.email ? <>Emails go to <b style={{ color: '#fff' }}>{settings.email}</b>.</> : 'Your account has no email address.'}
              </p>
              <Toggle
                label="Missed chat messages"
                hint="A short digest if you haven’t read the chat for 15 minutes. At most once every 3 hours."
                on={settings.prefs.email_chat}
                disabled={!settings.email}
                onChange={(v) => void savePrefs({ email_chat: v })}
              />
              <Toggle
                label="Board updates"
                hint="When a new board opens, and when the week is closed."
                on={settings.prefs.email_board}
                disabled={!settings.email}
                onChange={(v) => void savePrefs({ email_board: v })}
              />
            </Section>
          </>
        )}
      </div>
    </Shell>
  );
}
