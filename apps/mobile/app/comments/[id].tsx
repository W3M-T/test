import { timeAgo } from '@poddn/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Avatar } from '@/components/ui/avatar';
import { Icon } from '@/components/ui/icon';
import { useActions } from '@/hooks/use-actions';
import { getApi } from '@/lib/api';
import { mergeCard, patchCard } from '@/lib/card-store';
import { useToast } from '@/providers/toast';
import { colors, fonts } from '@/theme';

export default function Comments() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const toast = useToast();
  const { requireAuth } = useActions();
  const api = getApi();
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const comments = useQuery({ queryKey: ['comments', id], queryFn: () => api.getComments(id) });
  const blurb = useQuery({ queryKey: ['blurb', id], queryFn: () => api.getBlurb(id) });

  const send = async () => {
    if (!body.trim() || !requireAuth()) return;
    setSending(true);
    try {
      await api.addComment(id, body.trim());
      setBody('');
      if (blurb.data) patchCard(id, { comment_count: mergeCard(blurb.data).comment_count + 1 });
      qc.invalidateQueries({ queryKey: ['comments', id] });
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Text style={styles.title}>{comments.data?.length ?? 0} comments</Text>
      {comments.isLoading ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: 30 }} />
      ) : (
        <FlatList
          data={comments.data ?? []}
          keyExtractor={(c) => c.id}
          contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 20 }}
          ItemSeparatorComponent={() => <View style={styles.sep} />}
          ListEmptyComponent={<Text style={styles.empty}>No comments yet. Voice replies are where the real conversation happens — but a quick note works too.</Text>}
          renderItem={({ item }) => (
            <View style={styles.row}>
              <Avatar author={item.author} size={38} />
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={styles.name}>
                  {item.author.display_name} <Text style={styles.meta}>· {timeAgo(item.created_at)}{item.source === 'alexa' ? ' · via Alexa' : ''}</Text>
                </Text>
                <Text style={styles.body}>{item.body}</Text>
              </View>
            </View>
          )}
        />
      )}
      <View style={[styles.composer, { paddingBottom: insets.bottom + 10 }]}>
        <TextInput
          value={body}
          onChangeText={setBody}
          placeholder="Add a comment"
          placeholderTextColor={colors.textTertiary}
          style={styles.input}
          maxLength={500}
          onSubmitEditing={send}
          returnKeyType="send"
        />
        <Pressable onPress={send} disabled={!body.trim() || sending} style={[styles.send, (!body.trim() || sending) && { opacity: 0.4 }]} accessibilityLabel="Send comment">
          <Icon name="send" size={18} color="#fff" />
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bgRaised, paddingTop: 22 },
  title: { color: colors.text, fontFamily: fonts.bold, fontSize: 22, paddingHorizontal: 20, marginBottom: 10 },
  row: { flexDirection: 'row', gap: 12, paddingVertical: 14 },
  sep: { height: 1, backgroundColor: colors.border },
  name: { color: colors.text, fontFamily: fonts.bold, fontSize: 15 },
  meta: { color: colors.textTertiary, fontFamily: fonts.medium, fontSize: 13 },
  body: { color: colors.text, fontFamily: fonts.medium, fontSize: 15, lineHeight: 21 },
  empty: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 15, lineHeight: 21, textAlign: 'center', paddingTop: 24 },
  composer: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.border },
  input: { flex: 1, height: 46, borderRadius: 16, paddingHorizontal: 16, backgroundColor: 'rgba(255,255,255,0.07)', color: colors.text, fontFamily: fonts.medium, fontSize: 15 },
  send: { width: 46, height: 46, borderRadius: 23, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
});
