/**
 * The website's three notification sections (this device, push, email), shared by Settings and
 * the Notifications screen. On the phone, "this browser" becomes "this phone": the permission
 * state, a way to turn it on, and a test.
 */
import { DEFAULT_EMAIL_PREFS, DEFAULT_PUSH_PREFS, type PushCategory } from '@poddn/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Linking } from 'react-native';
import { Button, SettingsRow, SettingsSection, SettingsToggle } from '@/components/account-card';
import { getApi } from '@/lib/api';
import { pushPermission, pushSupported, registerForPush } from '@/lib/push';
import { useSession } from '@/providers/session';
import { useToast } from '@/providers/toast';

const PUSH_ROWS: { key: PushCategory; title: string; sub: string }[] = [
  { key: 'replies', title: 'Voice replies & duets', sub: 'When someone talks back to you' },
  { key: 'comments', title: 'Comments', sub: 'Text comments on your pods' },
  { key: 'follows', title: 'New followers', sub: 'When someone follows you' },
  { key: 'likes', title: 'Likes', sub: 'Can be a lot' },
  { key: 'moderation', title: 'Account & safety', sub: 'Reviews, removals and account notices' },
];

const EMAIL_ROWS: { key: PushCategory; title: string; sub: string }[] = PUSH_ROWS.map((r) =>
  r.key === 'likes' ? { ...r, sub: 'Off unless you want them' } : r,
);

type Channel = 'push' | 'email';
type Prefs = Record<Channel, Record<PushCategory, boolean>>;

export function NotificationSections() {
  const toast = useToast();
  const qc = useQueryClient();
  const { profile } = useSession();
  const api = getApi();
  // Preferences are per account: nothing to load (or save) when signed out.
  const settings = useQuery({ queryKey: ['server-settings', profile?.id], queryFn: () => api.getSettings(), enabled: !!profile });
  const [prefs, setPrefs] = useState<Prefs>({ push: DEFAULT_PUSH_PREFS, email: DEFAULT_EMAIL_PREFS });
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const [permission, setPermission] = useState<'granted' | 'denied' | 'undetermined'>('undetermined');
  const [testing, setTesting] = useState(false);
  const ready = !!settings.data;

  useEffect(() => {
    if (settings.data) setPrefs({ push: settings.data.push, email: settings.data.email ?? DEFAULT_EMAIL_PREFS });
  }, [settings.data]);
  useEffect(() => {
    pushPermission().then(setPermission).catch(() => {});
  }, []);

  if (!profile) return null;

  const toggle = async (channel: Channel, key: PushCategory, on: boolean) => {
    const next = { ...prefsRef.current, [channel]: { ...prefsRef.current[channel], [key]: on } };
    prefsRef.current = next;
    setPrefs(next);
    try {
      await api.updateSettings({ [channel]: next[channel] });
      qc.invalidateQueries({ queryKey: ['server-settings'] });
    } catch {
      // Revert only this switch: other toggles may have changed since.
      setPrefs((p) => ({ ...p, [channel]: { ...p[channel], [key]: !on } }));
      toast('That didn’t save. Check your connection and try again.', 'error');
    }
  };

  const sendTest = async () => {
    setTesting(true);
    try {
      const r = await api.sendTestPush();
      const n = r.app_devices + r.browsers;
      toast(n === 0 ? 'No devices have notifications on yet.' : n === 1 ? 'Test sent. It should arrive in a few seconds.' : `Test sent to your ${n} devices. It should arrive in a few seconds.`);
    } catch (e) {
      toast((e as Error).message || 'Couldn’t send a test.', 'error');
    } finally {
      setTesting(false);
    }
  };

  const turnOn = async () => {
    try {
      await registerForPush(api, { prompt: true });
      const p = await pushPermission();
      setPermission(p);
      toast(p === 'granted' ? 'Notifications are on for this phone. Send a test to check.' : 'Notifications weren’t allowed. You can try again any time.', p === 'granted' ? undefined : 'error');
    } catch (e) {
      toast((e as Error).message || 'Couldn’t turn on notifications.', 'error');
    }
  };

  return (
    <>
      {pushSupported(api) && (
        <SettingsSection title="Notifications on this phone">
          <SettingsRow
            first
            title="Notifications"
            sub={permission === 'granted' ? 'On for this phone' : permission === 'denied' ? 'Off for Poddn in your phone’s settings' : 'Get replies, comments and new followers here, even when Poddn isn’t open'}
          >
            {permission === 'undetermined' && <Button small title="Turn on" onPress={() => void turnOn()} />}
            {permission === 'denied' && <Button small kind="glass" title="Open settings" onPress={() => void Linking.openSettings()} />}
          </SettingsRow>
          {permission === 'granted' && (
            <SettingsRow title="Send a test" sub="To this phone and every other device you get notifications on">
              <Button small kind="glass" title={testing ? 'Sending…' : 'Send'} disabled={testing} onPress={() => void sendTest()} />
            </SettingsRow>
          )}
        </SettingsSection>
      )}

      <SettingsSection title="Push notifications" note="What reaches your phone in the Poddn app, and the browsers where you turn notifications on.">
        {PUSH_ROWS.map((r, i) => (
          <SettingsToggle key={r.key} first={i === 0} title={r.title} sub={r.sub} value={prefs.push[r.key]} disabled={!ready} onChange={(v) => void toggle('push', r.key, v)} />
        ))}
      </SettingsSection>

      <SettingsSection title="Email" note="When something waits 30 minutes without you seeing it, we email a short summary. At most one email every 6 hours.">
        {EMAIL_ROWS.map((r, i) => (
          <SettingsToggle key={r.key} first={i === 0} title={r.title} sub={r.sub} value={prefs.email[r.key]} disabled={!ready} onChange={(v) => void toggle('email', r.key, v)} />
        ))}
      </SettingsSection>
    </>
  );
}
