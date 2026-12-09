/**
 * Edit profile: photo, display name, username (live availability, weekly change limit),
 * bio, website and socials, and interests. Saved in one request; the database enforces every username rule.
 */
import { BRAND, HANDLE_CHANGE_COOLDOWN_DAYS, linkDraft, normalizeLinks, TAGS, type LinkDraft } from '@poddn/core';
import { useQueryClient } from '@tanstack/react-query';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { AccountScreen, Button, accountStyles } from '@/components/account-card';
import { HandleField, type HandleState } from '@/components/handle-field';
import { LinksEditor } from '@/components/profile-links';
import { Avatar } from '@/components/ui/avatar';
import { Icon } from '@/components/ui/icon';
import { getApi } from '@/lib/api';
import { confirm } from '@/lib/feedback';
import { useSession } from '@/providers/session';
import { useToast } from '@/providers/toast';
import { colors, fonts } from '@/theme';

export default function EditProfile() {
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const { profile, setProfile } = useSession();
  const [handle, setHandle] = useState(profile?.handle ?? '');
  const [handleState, setHandleState] = useState<HandleState>({ handle: profile?.handle ?? '', ok: true, checking: false });
  const [bio, setBio] = useState(profile?.bio ?? '');
  const [initialLinks] = useState(() => linkDraft(profile));
  const [links, setLinks] = useState<LinkDraft>(initialLinks);
  const [topics, setTopics] = useState<string[]>(profile?.topics ?? []);
  const [avatar, setAvatar] = useState<string | null>(profile?.avatar_url ?? null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const onHandleState = useCallback((s: HandleState) => setHandleState(s), []);

  if (!profile) return null;
  const handleChanged = handle !== profile.handle;
  const checked = normalizeLinks(links);
  const before = normalizeLinks(initialLinks);
  // Links are only sent when they changed, so nothing else about saving depends on them.
  const linksChanged = JSON.stringify([checked.website, checked.socials]) !== JSON.stringify([before.website, before.socials]);

  const pickPhoto = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      toast('Allow photo access to change your picture.', 'error');
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.9 });
    if (res.canceled || !res.assets[0]) return;
    setUploading(true);
    try {
      const ref = await ImageManipulator.manipulate(res.assets[0].uri).resize({ width: 512, height: 512 }).renderAsync();
      const saved = await ref.saveAsync({ compress: 0.82, format: SaveFormat.JPEG });
      setAvatar(await getApi().uploadAvatar(saved.uri));
    } catch (e) {
      toast((e as Error).message || 'Upload failed', 'error');
    } finally {
      setUploading(false);
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      const p = await getApi().updateProfile({
        ...(handleChanged ? { handle } : {}),
        display_name: handle,
        bio: bio.trim() || null,
        topics,
        avatar_url: avatar,
        ...(linksChanged ? { website: checked.website, socials: checked.socials } : {}),
      });
      setProfile(p);
      qc.invalidateQueries({ queryKey: ['profile'] });
      confirm('save', 'success');
      toast('Profile saved', 'success');
      router.back();
    } catch (e) {
      const msg = (e as Error).message;
      toast(msg.includes('duplicate') ? 'That username is taken.'
        : /website|socials|schema cache/i.test(msg) ? 'Your links can’t be saved right now. Try again later.' : msg, 'error');
    } finally {
      setSaving(false);
    }
  };

  const canSave = !saving && !uploading && checked.ok && (!handleChanged || (handleState.ok && !handleState.checking));

  return (
    <AccountScreen eyebrow="Profile" title="Edit profile">
      <View style={styles.photo}>
        <Pressable onPress={pickPhoto} style={styles.avatarWrap} accessibilityRole="button" accessibilityLabel="Change profile photo">
          <Avatar author={{ handle, display_name: handle, avatar_url: avatar }} size={104} ring />
          <View style={styles.cameraBadge}>
            {uploading ? <ActivityIndicator color={colors.onAccent} size="small" /> : <Icon name="plus" size={16} color={colors.onAccent} />}
          </View>
        </Pressable>
        <Pressable onPress={pickPhoto}><Text style={styles.changePhoto}>{avatar ? 'Change photo' : 'Add a photo'}</Text></Pressable>
        {avatar && (
          <Pressable onPress={() => setAvatar(null)}><Text style={styles.removePhoto}>Remove photo</Text></Pressable>
        )}
      </View>

        <View style={accountStyles.field}>
          <Text style={accountStyles.label}>Username</Text>
          <HandleField value={handle} onChange={setHandle} current={profile.handle} onState={onHandleState} />
          <Text style={styles.help}>
            {BRAND.webHost}/@{handle || 'username'} · You can change it once every {HANDLE_CHANGE_COOLDOWN_DAYS} days. Your old link keeps working for 90 days.
          </Text>
        </View>

        <View style={accountStyles.field}>
          <Text style={accountStyles.label}>Bio</Text>
          <TextInput value={bio} onChangeText={setBio} maxLength={160} multiline placeholder="What do you talk about?" placeholderTextColor={colors.textTertiary} style={[accountStyles.input, styles.bio]} accessibilityLabel="Bio" />
          <Text style={styles.count}>{bio.length}/160</Text>
        </View>

        <LinksEditor links={links} onChange={setLinks} problem={checked.problem} />

        <Text style={accountStyles.label}>Who do you want to hear from?</Text>
        <View style={styles.topics}>
          {TAGS.map((t) => {
            const on = topics.includes(t.slug);
            return (
              <Pressable
                key={t.slug}
                onPress={() => setTopics((prev) => (on ? prev.filter((x) => x !== t.slug) : [...prev, t.slug]))}
                style={[styles.topic, on && { backgroundColor: `hsla(${t.hue}, 85%, 55%, 0.3)`, borderColor: `hsl(${t.hue}, 90%, 66%)` }]}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
              >
                <Text style={styles.topicText}>#{t.name}</Text>
              </Pressable>
            );
          })}
        </View>

        <Button title={saving ? 'Saving…' : 'Save'} onPress={() => void save()} disabled={!canSave} />
      </AccountScreen>
  );
}

const styles = StyleSheet.create({
  photo: { alignItems: 'center', gap: 6 },
  avatarWrap: { alignSelf: 'center' },
  cameraBadge: { position: 'absolute', right: 2, bottom: 2, width: 32, height: 32, borderRadius: 16, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: colors.bg },
  changePhoto: { color: colors.accentSoft, fontFamily: fonts.bold, fontSize: 14, textAlign: 'center', marginTop: 4 },
  removePhoto: { color: colors.textTertiary, fontFamily: fonts.semibold, fontSize: 13, textAlign: 'center' },
  bio: { height: undefined, minHeight: 96, paddingTop: 14, paddingBottom: 14, textAlignVertical: 'top' },
  help: { color: colors.textTertiary, fontFamily: fonts.medium, fontSize: 13, lineHeight: 18 },
  count: { color: colors.textTertiary, fontFamily: fonts.medium, fontSize: 12, textAlign: 'right' },
  topics: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  topic: { paddingHorizontal: 13, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', backgroundColor: 'rgba(255,255,255,0.05)' },
  topicText: { color: colors.text, fontFamily: fonts.semibold, fontSize: 14 },
});
