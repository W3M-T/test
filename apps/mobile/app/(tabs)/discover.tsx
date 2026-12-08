import { TOPICS, brandHue, formatCount, type BlurbCard, nameOf } from '@poddn/core';
import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useDeferredValue, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurbRow } from '@/components/blurb-row';
import { Avatar } from '@/components/ui/avatar';
import { Aurora } from '@/components/ui/aurora';
import { BackToListen } from '@/components/ui/back-to-listen';
import { Glass } from '@/components/ui/glass';
import { Icon } from '@/components/ui/icon';
import { getApi } from '@/lib/api';
import { track } from '@/lib/analytics';
import { colors, fonts, TAB_BAR_HEIGHT, type } from '@/theme';

export default function Discover() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  // `q` comes from a pod's tags (the pod page) and opens the search filled in.
  const params = useLocalSearchParams<{ q?: string }>();
  const [query, setQuery] = useState(params.q ?? '');
  useEffect(() => {
    if (params.q) setQuery(params.q);
  }, [params.q]);
  const q = useDeferredValue(query.trim());
  const api = getApi();

  const search = useQuery({
    queryKey: ['search', q],
    queryFn: () => {
      track('search', { length: q.length });
      return api.search(q);
    },
    enabled: q.length > 1,
  });
  const trending = useQuery({ queryKey: ['feed-preview', 'trending'], queryFn: () => api.getFeed({ mode: 'trending', limit: 5 }) });
  const rising = useQuery({
    queryKey: ['feed-preview', 'rising'],
    queryFn: async () => (await api.getFeed({ mode: 'for_you', limit: 30 })).filter((b) => b.listen_count < 1000).slice(0, 4),
  });

  const list = (items: BlurbCard[], key: string) =>
    items.map((b, i) => <BlurbRow key={b.id} card={b} list={items} listKey={key} index={i} source="search" />);

  return (
    <View style={styles.root}>
      <Aurora topic="science" active={false} />
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 12, paddingBottom: TAB_BAR_HEIGHT + insets.bottom + 40, paddingHorizontal: 16, gap: 22 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <BackToListen />
          <Text style={type.hero}>Search</Text>
        </View>
        <Glass style={styles.searchBox} intensity={35}>
          <Icon name="search" size={19} color={colors.textSecondary} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search voices, topics, what people said…"
            placeholderTextColor={colors.textTertiary}
            style={styles.input}
            returnKeyType="search"
            autoCorrect={false}
            accessibilityLabel="Search"
          />
          {!!query && (
            <Pressable onPress={() => setQuery('')} hitSlop={8} accessibilityLabel="Clear search">
              <Icon name="close" size={18} color={colors.textSecondary} />
            </Pressable>
          )}
        </Glass>

        {q.length > 1 ? (
          <View style={{ gap: 18 }}>
            {(search.data?.topics.length ?? 0) > 0 && (
              <View style={styles.chips}>
                {search.data!.topics.map((t) => (
                  <TopicChip key={t.slug} slug={t.slug} name={t.name} onPress={() => router.push({ pathname: '/topic/[slug]', params: { slug: t.slug } })} />
                ))}
              </View>
            )}
            {(search.data?.profiles.length ?? 0) > 0 && (
              <View style={{ gap: 10 }}>
                <Text style={styles.section}>People</Text>
                {search.data!.profiles.slice(0, 5).map((p) => (
                  <Pressable key={p.id} onPress={() => router.push({ pathname: '/u/[handle]', params: { handle: p.handle } })} style={styles.person}>
                    <Avatar author={p} size={44} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.personName}>{nameOf(p)}</Text>
                      <Text style={styles.personMeta}>{formatCount(p.follower_count)} followers</Text>
                    </View>
                    <Icon name="chevron-right" size={18} color={colors.textTertiary} />
                  </Pressable>
                ))}
              </View>
            )}
            <View style={{ gap: 10 }}>
              <Text style={styles.section}>Said out loud</Text>
              {search.isLoading ? (
                <Text style={styles.muted}>Searching transcripts…</Text>
              ) : (search.data?.blurbs.length ?? 0) === 0 ? (
                <Text style={styles.muted}>Nobody has said “{q}” yet. You could be first.</Text>
              ) : (
                list(search.data!.blurbs, `search:${q}`)
              )}
            </View>
          </View>
        ) : (
          <>
            <View style={{ gap: 12 }}>
              <Text style={styles.section}>Topics</Text>
              <View style={styles.chips}>
                {TOPICS.map((t) => (
                  <TopicChip key={t.slug} slug={t.slug} name={t.name} onPress={() => router.push({ pathname: '/topic/[slug]', params: { slug: t.slug } })} />
                ))}
              </View>
            </View>
            <View style={{ gap: 10 }}>
              <View style={styles.sectionRow}>
                <Text style={styles.section}>Rising voices</Text>
                <Text style={styles.sectionNote}>small accounts, real reach</Text>
              </View>
              {list(rising.data ?? [], 'discover:rising')}
            </View>
            <View style={{ gap: 10 }}>
              <Text style={styles.section}>Trending today</Text>
              {list(trending.data ?? [], 'discover:trending')}
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}

function TopicChip({ slug, name, onPress }: { slug: string; name: string; onPress: () => void }) {
  const hue = TOPICS.find((t) => t.slug === slug)?.hue ?? brandHue;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${name} topic`}>
      <View style={[styles.topic, { backgroundColor: `hsla(${hue}, 80%, 55%, 0.16)`, borderColor: `hsla(${hue}, 90%, 66%, 0.4)` }]}>
        <Icon name="hash" size={14} color={`hsl(${hue}, 90%, 72%)`} />
        <Text style={styles.topicText}>{name}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 18, paddingHorizontal: 14, height: 50 },
  input: { flex: 1, color: colors.text, fontFamily: fonts.medium, fontSize: 16, height: '100%' },
  section: { color: colors.text, fontFamily: fonts.bold, fontSize: 18 },
  sectionRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  sectionNote: { color: colors.textTertiary, fontFamily: fonts.semibold, fontSize: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  topic: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, borderWidth: 1 },
  topicText: { color: colors.text, fontFamily: fonts.semibold, fontSize: 14 },
  person: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 },
  personName: { color: colors.text, fontFamily: fonts.bold, fontSize: 15 },
  personMeta: { color: colors.textTertiary, fontFamily: fonts.medium, fontSize: 13 },
  muted: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 15 },
});
