/**
 * Edit profile: photo, display name, username (live availability, weekly change limit),
 * bio and interests. Saved in one request; the database enforces every username rule.
 */
import { BRAND, HANDLE_CHANGE_COOLDOWN_DAYS, TOPICS } from '@poddn/core';
import { useQueryClient } from '@tanstack/react-query';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { HandleField, type HandleState } from '@/components/handle-field';
import { Avatar } from '@/components/ui/avatar';
import { Glass } from '@/components/ui/glass';
import { GradientButton } from '@/components/ui/gradient-button';
import { Icon } from '@/components/ui/icon';
import { ScreenHeader } from '@/components/ui/screen-header';
import { getApi } from '@/lib/api';
import { confirm } from '@/lib/feedback';
import { useSession } from '@/providers/session';
import { useToast } from '@/providers/toast';
import { colors, fonts } from '@/theme';

export default function EditProfile() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const { profile, setProfile } = useSession();
  const [handle, setHandle] = useState(profile?.handle ?? '');
  const [handleState, setHandleState] = useState<HandleState>({ handle: profile?.handle ?? '', ok: true, checking: false });
  const [name, setName] = useState(profile?.display_name ?? '');
  const [bio, setBio] = useState(profile?.bio ?? '');
  const [topics, setTopics] = useState<string[]>(profile?.topics ?? []);
  const [avatar, setAvatar] = useState<string | null>(profile?.avatar_url ?? null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const onHandleState = useCallback((s: HandleState) => setHandleState(s), []);

  if (!profile) return null;
  const handleChanged = handle !== profile.handle;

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
        display_name: name.trim() || handle,
        bio: bio.trim() || null,
        topics,
        avatar_url: avatar,
      });
      setProfile(p);
      qc.invalidateQueries({ queryKey: ['profile'] });
      confirm('save', 'success');
      toast('Profile saved', 'success');
      router.back();
    } catch (e) {
      const msg = (e as Error).message;
      toast(msg.includes('duplicate') ? 'That username is taken.' : msg, 'error');
    } finally {
      setSaving(false);
    }
  };

  const canSave = !saving && !uploading && (!handleChanged || (handleState.ok && !handleState.checking));

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScreenHeader title="Edit profile" />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]} keyboardShouldPersistTaps="handled">
        <Pressable onPress={pickPhoto} style={styles.avatarWrap} accessibilityRole="button" accessibilityLabel="Change profile photo">
          <Avatar author={{ handle, display_name: name || handle, avatar_url: avatar }} size={104} ring />
          <View style={styles.cameraBadge}>
            {uploading ? <ActivityIndicator color={colors.onAccent} size="small" /> : <Icon name="plus" size={16} color={colors.onAccent} />}
          </View>
        </Pressable>
        <Pressable onPress={pickPhoto}><Text style={styles.changePhoto}>{avatar ? 'Change photo' : 'Add a photo'}</Text></Pressable>
        {avatar && (
          <Pressable onPress={() => setAvatar(null)}><Text style={styles.removePhoto}>Remove photo</Text></Pressable>
        )}

        <Text style={styles.label}>Name</Text>
        <Glass style={styles.field} intensity={30}>
          <TextInput value={name} onChangeText={setName} maxLength={50} placeholder="Display name" placeholderTextColor={colors.textTertiary} style={styles.input} accessibilityLabel="Display name" />
        </Glass>

        <Text style={styles.label}>Username</Text>
        <HandleField value={handle} onChange={setHandle} current={profile.handle} onState={onHandleState} />
        <Text style={styles.help}>
          {BRAND.webHost}/@{handle || 'username'} · You can change it once every {HANDLE_CHANGE_COOLDOWN_DAYS} days. Your old link keeps working for 90 days.
        </Text>

        <Text style={styles.label}>Bio</Text>
        <Glass style={[styles.field, { height: undefined, minHeight: 90, paddingVertical: 12 }]} intensity={30}>
          <TextInput value={bio} onChangeText={setBio} maxLength={160} multiline placeholder="What do you talk about?" placeholderTextColor={colors.textTertiary} style={[styles.input, { minHeight: 64, textAlignVertical: 'top' }]} accessibilityLabel="Bio" />
        </Glass>
        <Text style={styles.count}>{bio.length}/160</Text>

        <Text style={styles.label}>Interests</Text>
        <View style={styles.topics}>
          {TOPICS.map((t) => {
            const on = topics.includes(t.slug);
            return (
              <Pressable
                key={t.slug}
                onPress={() => setTopics((prev) => (on ? prev.filter((x) => x !== t.slug) : [...prev, t.slug]))}
                style={[styles.topic, on && { backgroundColor: `hsla(${t.hue}, 85%, 55%, 0.3)`, borderColor: `hsl(${t.hue}, 90%, 66%)` }]}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
              >
                <Text style={styles.topicText}>{t.name}</Text>
              </Pressable>
            );
          })}
        </View>

        <GradientButton title="Save" size="lg" onPress={save} loading={saving} disabled={!canSave} style={{ marginTop: 12 }} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { paddingHorizontal: 18, gap: 8, paddingTop: 8 },
  avatarWrap: { alignSelf: 'center', marginTop: 8 },
  cameraBadge: { position: 'absolute', right: 2, bottom: 2, width: 32, height: 32, borderRadius: 16, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: colors.bg },
  changePhoto: { color: colors.accentSoft, fontFamily: fonts.bold, fontSize: 14, textAlign: 'center', marginTop: 6 },
  removePhoto: { color: colors.textTertiary, fontFamily: fonts.semibold, fontSize: 13, textAlign: 'center' },
  label: { color: colors.textSecondary, fontFamily: fonts.bold, fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.6, marginTop: 14, marginLeft: 4 },
  field: { borderRadius: 18, paddingHorizontal: 16, height: 52, justifyContent: 'center' },
  input: { color: colors.text, fontFamily: fonts.semibold, fontSize: 16 },
  help: { color: colors.textTertiary, fontFamily: fonts.medium, fontSize: 12, lineHeight: 17, marginLeft: 4 },
  count: { color: colors.textTertiary, fontFamily: fonts.medium, fontSize: 12, textAlign: 'right' },
  topics: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  topic: { paddingHorizontal: 13, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: 'rgba(255,255,255,0.05)' },
  topicText: { color: colors.text, fontFamily: fonts.semibold, fontSize: 14 },
});
