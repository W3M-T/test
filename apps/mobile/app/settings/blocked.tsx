/** Blocked accounts, laid out like poddn.com/account/blocked. */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { AccountScreen, Button, Muted } from '@/components/account-card';
import { Avatar } from '@/components/ui/avatar';
import { getApi } from '@/lib/api';
import { useToast } from '@/providers/toast';
import { colors, fonts } from '@/theme';

export default function Blocked() {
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

  const rows = q.data ?? [];
  return (
    <AccountScreen eyebrow="Safety" title="Blocked accounts">
      <Muted>People you block can’t follow you, and you won’t see each other’s pods. They aren’t told. Unblocking doesn’t restore follows.</Muted>
      {q.isLoading ? (
        <ActivityIndicator color={colors.accent} />
      ) : rows.length === 0 ? (
        <Muted>You haven’t blocked anyone.</Muted>
      ) : (
        <View>
          {rows.map((b) => (
            <View key={`${b.kind}:${b.id}`} style={styles.row}>
              <Avatar author={b.profile ?? { handle: 'anonymous', display_name: 'Anonymous', avatar_url: null }} size={40} />
              <View style={styles.text}>
                <Text style={styles.name} numberOfLines={1}>{b.profile ? `@${b.profile.handle}` : 'Anonymous poster'}</Text>
                {!b.profile && <Text style={styles.sub}>Blocked from an anonymous pod</Text>}
              </View>
              <Button small kind="glass" title="Unblock" onPress={() => void unblock(b.kind, b.id)} />
            </View>
          ))}
        </View>
      )}
    </AccountScreen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.07)' },
  text: { flex: 1, minWidth: 0 },
  name: { color: colors.text, fontFamily: fonts.bold, fontSize: 15 },
  sub: { color: colors.textTertiary, fontFamily: fonts.medium, fontSize: 13, marginTop: 2 },
});
