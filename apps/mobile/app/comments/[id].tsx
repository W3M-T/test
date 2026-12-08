/**
 * The conversation sheet the feed's Comments button opens: the website's conversation panel
 * (voice replies and comments, with the reply bar under them), headed by who you're replying to.
 */
import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Conversation, type ConversationTab } from '@/components/conversation';
import { getApi } from '@/lib/api';
import { colors } from '@/theme';

export default function Comments() {
  const { id, tab } = useLocalSearchParams<{ id: string; tab?: ConversationTab }>();
  const insets = useSafeAreaInsets();
  const blurb = useQuery({ queryKey: ['blurb', id], queryFn: () => getApi().getBlurb(id) });

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {blurb.data ? (
        <Conversation pod={blurb.data} variant="panel" initialTab={tab ?? 'comments'} bottomInset={insets.bottom + 10} />
      ) : (
        <View style={styles.loading}>
          <ActivityIndicator color={colors.accent} />
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bgRaised },
  loading: { flex: 1, alignItems: 'center', paddingTop: 40 },
});
