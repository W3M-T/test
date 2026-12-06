import { timeAgo, nameOf } from '@poddn/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Avatar } from '@/components/ui/avatar';
import { EmptyState } from '@/components/ui/empty-state';
import { ScreenHeader } from '@/components/ui/screen-header';
import { getApi } from '@/lib/api';
import { useToast } from '@/providers/toast';
import { colors, fonts } from '@/theme';

export default function Blocked() {
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const toast = useToast();
  const api = getApi();
  const q = useQuery({ queryKey: ['blocked'], queryFn: () => api.getBlocked() });

  const unblock = async (kind: 'profile' | 'anonymous', id: string) => {
    try {
      await api.unblock(kind, id);
      qc.invalidateQueries({ queryKey: ['blocked'] });
      qc.invalidateQueries({ queryKey: ['feed'] });
      toast('Unblocked');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  return (
    <View style={styles.root}>
      <ScreenHeader title="Blocked" />
      {q.isLoading ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          data={q.data ?? []}
          keyExtractor={(b) => `${b.kind}:${b.id}`}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: insets.bottom + 40 }}
          ListHeaderComponent={<Text style={styles.lede}>Blocked people can’t see your posts or reply to you, and you won’t hear theirs. They aren’t told.</Text>}
          ListEmptyComponent={<EmptyState icon="block" title="No one blocked" body="Block from the ••• menu on a pod, comment or profile." />}
          ItemSeparatorComponent={() => <View style={styles.sep} />}
          renderItem={({ item }) => (
            <View style={styles.row}>
              <Avatar author={item.profile ?? { handle: 'anonymous', display_name: 'Anonymous', avatar_url: null }} size={44} />
              <View style={{ flex: 1 }}>
                <Text style={styles.name}>{item.profile ? nameOf(item.profile) : 'An anonymous voice'}</Text>
                <Text style={styles.meta}>{item.profile ? `@${item.profile.handle} · ` : 'Their anonymous posts are hidden · '}blocked {timeAgo(item.created_at)} ago</Text>
              </View>
              <Pressable onPress={() => unblock(item.kind, item.id)} style={styles.btn} accessibilityRole="button" accessibilityLabel="Unblock">
                <Text style={styles.btnText}>Unblock</Text>
              </Pressable>
            </View>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  lede: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, marginVertical: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  sep: { height: 1, backgroundColor: colors.border },
  name: { color: colors.text, fontFamily: fonts.bold, fontSize: 15 },
  meta: { color: colors.textTertiary, fontFamily: fonts.medium, fontSize: 12, marginTop: 2 },
  btn: { paddingHorizontal: 14, height: 34, borderRadius: 17, borderWidth: 1, borderColor: colors.glassBorder, justifyContent: 'center' },
  btnText: { color: colors.text, fontFamily: fonts.bold, fontSize: 13 },
});
