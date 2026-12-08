/**
 * The conversation under a pod, as on poddn.com: voice replies and text comments in two tabs,
 * with the reply / comment bar at the bottom. Inline on the pod page, and in the sheet the
 * feed's Comments button opens. Replying with your voice uses the app's own recorder.
 */
import { activeSegmentIndex, formatDuration, timeAgo, type BlurbCard, type Comment, nameOf } from '@poddn/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { STATUS_LABEL } from '@/components/feed/pod-card';
import { Avatar } from '@/components/ui/avatar';
import { Icon } from '@/components/ui/icon';
import { SiteIcon } from '@/components/ui/site-icons';
import { useActions } from '@/hooks/use-actions';
import { useSafety } from '@/hooks/use-safety';
import { track } from '@/lib/analytics';
import { getApi } from '@/lib/api';
import { mergeCard, patchCard, useCardViewOrNull } from '@/lib/card-store';
import { usePlayer, usePlayerControls } from '@/providers/player';
import { useSession } from '@/providers/session';
import { useToast } from '@/providers/toast';
import { accentGradient, colors, fonts } from '@/theme';

/** Page size of get_comments (its default limit). */
const COMMENTS_PAGE = 50;

export type ConversationTab = 'voice' | 'comments';

/** The player queue of a pod's conversation: the pod, then its voice replies. */
export const threadKey = (id: string) => `thread:${id}`;

export function Conversation({ pod, initialTab, bottomInset = 0, variant = 'inline' }: {
  pod: BlurbCard;
  initialTab?: ConversationTab;
  /** `panel`: the sheet, with who you're replying to on top, a scrolling list and the bar pinned under it. */
  variant?: 'inline' | 'panel';
  /** Extra room under the reply bar (the sheet's safe area). */
  bottomInset?: number;
}) {
  const api = getApi();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const actions = useActions();
  const safety = useSafety();
  const { profile } = useSession();
  const player = usePlayer();
  const controls = usePlayerControls();
  const card = useCardViewOrNull(pod);

  const replies = useQuery({ queryKey: ['replies', pod.id], queryFn: () => api.getReplies(pod.id) });
  const comments = useQuery({ queryKey: ['comments', pod.id], queryFn: () => api.getComments(pod.id) });
  const ready = useMemo(() => (replies.data ?? []).filter((r) => !r.status || r.status === 'ready'), [replies.data]);
  const pending = useMemo(() => (replies.data ?? []).filter((r) => r.status && r.status !== 'ready'), [replies.data]);
  // Until a tab is picked: voice replies when there are any, else comments when there are some.
  const [picked, setTab] = useState<ConversationTab | null>(initialTab ?? null);
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);

  // get_comments returns one page; when it's full, the pod's own count is the better total.
  const loaded = comments.data?.length ?? 0;
  const commentCount = loaded >= COMMENTS_PAGE && card ? Math.max(loaded, card.comment_count) : comments.data ? loaded : (card?.comment_count ?? 0);
  const voiceCount = replies.data ? ready.length : (card?.reply_count ?? 0);
  const tab: ConversationTab = picked ?? (voiceCount === 0 && commentCount > 0 ? 'comments' : 'voice');

  const key = threadKey(pod.id);
  const queue = useMemo(() => [pod, ...ready], [pod, ready]);
  const owns = player.queueKey === key;
  const play = (r: BlurbCard) => {
    const index = queue.findIndex((b) => b.id === r.id);
    if (owns && player.current?.id === r.id) return controls.toggle();
    if (owns && index >= 0) {
      controls.skipTo(index);
      controls.play();
      return;
    }
    controls.setQueue(key, queue, Math.max(0, index), { autoplay: true, source: 'thread' });
  };

  const send = async () => {
    const text = body.trim();
    if (!text || sending || !actions.requireAuth()) return;
    setSending(true);
    try {
      await api.addComment(pod.id, text);
      track('comment');
      setBody('');
      patchCard(pod.id, { comment_count: mergeCard(pod).comment_count + 1 });
      qc.invalidateQueries({ queryKey: ['comments', pod.id] });
      qc.invalidateQueries({ queryKey: ['blurb', pod.id] });
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSending(false);
    }
  };

  const anonymous = pod.is_anonymous && !pod.viewer.is_author;
  const tabsEl = (
    <>
      <View style={styles.tabs} accessibilityRole="tablist">
        {([['voice', 'Voice', voiceCount], ['comments', 'Comments', commentCount]] as const).map(([id, label, count]) => (
          <Pressable
            key={id}
            onPress={() => setTab(id)}
            style={[styles.tab, tab === id && styles.tabActive]}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === id }}
            accessibilityLabel={`${id === 'voice' ? 'Voice replies' : 'Comments'}, ${count}`}
          >
            <Text style={[styles.tabText, tab === id && styles.tabTextActive]}>{label} · {count}</Text>
          </Pressable>
        ))}
      </View>

    </>
  );
  const listEl = (
    <>
      {tab === 'voice' ? (
        <View>
          {ready.length >= 2 && (
            <Pressable onPress={() => play(ready[0]!)} style={styles.playAll} accessibilityRole="button">
              <SiteIcon name="play" size={16} />
              <Text style={styles.playAllText}>Play conversation · {formatDuration(ready.reduce((t, r) => t + r.duration_ms, 0))}</Text>
            </Pressable>
          )}
          {pending.map((r) => (
            <View key={r.id} style={[styles.row, styles.rowSep]}>
              <View style={[styles.play, { opacity: 0.4 }]} />
              <View style={styles.body}>
                <View style={styles.meta}>
                  <Text style={styles.who}>Your reply</Text>
                  <Text style={styles.t}>· {formatDuration(r.duration_ms)}</Text>
                  <Text style={styles.status}>{STATUS_LABEL[r.status] ?? r.status}</Text>
                </View>
                <Text style={[styles.text, { color: colors.textTertiary }]}>
                  {r.status === 'processing' ? 'Usually live within a minute.' : 'This reply isn’t live.'}
                </Text>
              </View>
            </View>
          ))}
          {ready.map((r, i) => {
            const active = owns && player.current?.id === r.id;
            return (
              <ReplyRow
                key={r.id}
                reply={r}
                first={i === 0 && pending.length === 0}
                active={active}
                playing={active && player.playing}
                positionMs={active ? player.positionMs : 0}
                onToggle={() => play(r)}
                onOpen={() => router.push({ pathname: '/blurb/[id]', params: { id: r.id } })}
                onMore={() => safety.blurbMenu(r, { onDeleted: () => qc.invalidateQueries({ queryKey: ['replies', pod.id] }) })}
              />
            );
          })}
          {replies.isLoading && <Text style={styles.loading}>Loading replies…</Text>}
          {replies.isError && (
            <Pressable onPress={() => replies.refetch()}><Text style={styles.loading}>Couldn’t load the conversation. Try again</Text></Pressable>
          )}
          {replies.data && ready.length === 0 && pending.length === 0 && (
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>No voice replies yet.</Text>
              <Text style={styles.emptyBody}>Be the first to talk back.</Text>
            </View>
          )}
        </View>
      ) : (
        <View>
          {(comments.data ?? []).map((c, i) => (
            <CommentRow key={c.id} comment={c} first={i === 0} onMore={() => safety.commentMenu(c, pod.id, pod)} />
          ))}
          {comments.isLoading && <ActivityIndicator color={colors.accent} style={{ paddingVertical: 20 }} />}
          {comments.data && comments.data.length === 0 && (
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>No comments yet.</Text>
              <Text style={styles.emptyBody}>Voice replies are where the real conversation happens, but a quick note works too.</Text>
            </View>
          )}
        </View>
      )}

    </>
  );
  const dockEl = (
    <>
      <View style={[styles.dock, { paddingBottom: bottomInset }]}>
        {!profile ? (
          <>
            <Text style={styles.dockNote}>{tab === 'voice' ? 'Log in to reply with your voice.' : 'Log in to leave a comment.'}</Text>
            <View style={styles.dockRow}>
              <SmallButton title="Log in" primary onPress={() => router.push('/sign-in')} />
              <SmallButton title="Join free" onPress={() => router.push('/sign-in')} />
            </View>
          </>
        ) : tab === 'voice' ? (
          <Pressable style={styles.dockRow} onPress={() => actions.reply(pod)} accessibilityRole="button" accessibilityLabel="Reply with your voice">
            <LinearGradient colors={accentGradient} start={{ x: 0, y: 0.4 }} end={{ x: 1, y: 0.6 }} style={styles.recSmall}>
              <SiteIcon name="mic" size={26} color={colors.onAccent} />
            </LinearGradient>
            <View style={styles.dockText}>
              <Text style={styles.dockTitle}>Reply with your voice</Text>
              <Text style={styles.dockSub}>Up to a minute. You’ll hear it back before it posts.</Text>
            </View>
          </Pressable>
        ) : (
          <View style={styles.dockRow}>
            <Pressable onPress={() => setTab('voice')} style={styles.miniMic} accessibilityRole="button" accessibilityLabel="Reply with your voice instead">
              <SiteIcon name="mic" size={18} />
            </Pressable>
            <TextInput
              value={body}
              onChangeText={setBody}
              placeholder="Add a comment"
              placeholderTextColor={colors.textTertiary}
              style={styles.input}
              maxLength={500}
              multiline
              accessibilityLabel="Add a comment"
            />
            <Pressable onPress={send} disabled={!body.trim() || sending} accessibilityRole="button" accessibilityLabel="Send comment"
              style={(!body.trim() || sending) && { opacity: 0.4 }}>
              <LinearGradient colors={accentGradient} start={{ x: 0, y: 0.4 }} end={{ x: 1, y: 0.6 }} style={styles.send}>
                <Icon name="send" size={18} color={colors.onAccent} />
              </LinearGradient>
            </Pressable>
          </View>
        )}
      </View>
    </>
  );

  if (variant === 'panel') {
    return (
      <View style={styles.panel}>
        <View style={styles.head}>
          <Avatar author={pod.author} size={34} anonymous={anonymous} />
          <View style={styles.headText}>
            <Text style={styles.t}>{anonymous ? 'Replying to an anonymous pod' : `Replying to @${pod.author.handle}`}</Text>
            <Text style={styles.headTitle} numberOfLines={1}>
              {pod.title ?? pod.transcript?.split(/\s+/).slice(0, 10).join(' ') ?? nameOf(pod.author, anonymous)}
            </Text>
          </View>
        </View>
        <View style={styles.panelTabs}>{tabsEl}</View>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.panelList} keyboardShouldPersistTaps="handled">{listEl}</ScrollView>
        <View style={styles.panelDock}>{dockEl}</View>
      </View>
    );
  }
  return (
    <View style={styles.convo}>
      {tabsEl}
      {listEl}
      {dockEl}
    </View>
  );
}

function ReplyRow({ reply: r, first, active, playing, positionMs, onToggle, onOpen, onMore }: {
  reply: BlurbCard;
  first: boolean;
  active: boolean;
  playing: boolean;
  positionMs: number;
  onToggle: () => void;
  onOpen: () => void;
  onMore: () => void;
}) {
  const anonymous = r.is_anonymous && !r.viewer.is_author;
  const who = nameOf(r.author, anonymous);
  const progress = active && r.duration_ms > 0 ? Math.min(1, positionMs / r.duration_ms) : 0;
  const seg = active ? activeSegmentIndex(r.transcript_segments, positionMs) : -1;
  return (
    <View style={[styles.row, !first && styles.rowSep]}>
      <Pressable onPress={onToggle} accessibilityRole="button" accessibilityLabel={`${playing ? 'Pause' : 'Play'} reply from ${who}, ${formatDuration(r.duration_ms)}`}>
        {active ? (
          <LinearGradient colors={accentGradient} start={{ x: 0, y: 0.4 }} end={{ x: 1, y: 0.6 }} style={[styles.play, styles.playOn]}>
            <SiteIcon name={playing ? 'pause' : 'play'} size={18} color={colors.onAccent} />
          </LinearGradient>
        ) : (
          <View style={styles.play}><SiteIcon name="play" size={18} /></View>
        )}
      </Pressable>
      <View style={styles.body}>
        <View style={styles.meta}>
          <Avatar author={r.author} size={22} anonymous={anonymous} />
          <Text style={styles.who} numberOfLines={1}>{who}</Text>
          {r.author.is_verified && !anonymous && <Icon name="verified" size={13} color={colors.verified} />}
          <Text style={styles.t}>· {formatDuration(r.duration_ms)} · {timeAgo(r.created_at)}</Text>
        </View>
        {active && seg >= 0 ? (
          <Text style={styles.text}>
            {seg > 0 ? `${r.transcript_segments[seg - 1]!.text} ` : ''}
            <Text style={{ color: colors.text }}>{r.transcript_segments[seg]!.text}</Text>
          </Text>
        ) : (
          <Text style={styles.text}>{r.title ?? r.transcript?.slice(0, 140) ?? ''}</Text>
        )}
        {active && (
          <View style={styles.progress}>
            <LinearGradient colors={accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ width: `${progress * 100}%`, height: '100%' }} />
          </View>
        )}
      </View>
      <View style={styles.actions}>
        <Pressable onPress={onOpen} style={styles.open} accessibilityRole="link" accessibilityLabel={`Open the reply from ${who}`}>
          <Text style={styles.openText}>Open</Text>
        </Pressable>
        <Pressable onPress={onMore} style={styles.more} accessibilityRole="button" accessibilityLabel="More options">
          <SiteIcon name="more" size={16} />
        </Pressable>
      </View>
    </View>
  );
}

function CommentRow({ comment: c, first, onMore }: { comment: Comment; first: boolean; onMore: () => void }) {
  return (
    <Pressable style={[styles.row, !first && styles.rowSep]} onLongPress={onMore} delayLongPress={350} accessibilityHint="Long press for report, block or delete">
      <Avatar author={c.author} size={30} />
      <View style={styles.body}>
        <View style={styles.meta}>
          <Text style={styles.who} numberOfLines={1}>{c.author.handle ? nameOf(c.author) : 'You'}</Text>
          {c.author.is_verified && <Icon name="verified" size={13} color={colors.verified} />}
          <Text style={styles.t}>· {timeAgo(c.created_at)}{c.source === 'alexa' ? ' · via Alexa' : ''}</Text>
        </View>
        <Text style={[styles.text, c.hidden && { color: colors.textTertiary }]}>{c.body}</Text>
        {c.hidden && <Text style={styles.noteWarn}>Hidden by moderation. Only you can see this.</Text>}
      </View>
      <Pressable onPress={onMore} style={styles.more} accessibilityRole="button" accessibilityLabel="Comment options">
        <SiteIcon name="more" size={16} />
      </Pressable>
    </Pressable>
  );
}

function SmallButton({ title, onPress, primary = false }: { title: string; onPress: () => void; primary?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button">
      {primary ? (
        <LinearGradient colors={accentGradient} start={{ x: 0, y: 0.4 }} end={{ x: 1, y: 0.6 }} style={styles.smallBtn}>
          <Text style={[styles.smallBtnText, { color: colors.onAccent }]}>{title}</Text>
        </LinearGradient>
      ) : (
        <View style={[styles.smallBtn, styles.smallBtnGlass]}><Text style={styles.smallBtnText}>{title}</Text></View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  convo: { gap: 4 },
  panel: { flex: 1, paddingTop: 18 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingBottom: 12 },
  headText: { flex: 1, minWidth: 0 },
  headTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 15.5 },
  panelTabs: { paddingHorizontal: 20 },
  panelList: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 12 },
  panelDock: { paddingHorizontal: 16, backgroundColor: 'rgba(10,10,12,0.6)' },
  tabs: { flexDirection: 'row', gap: 4, padding: 4, marginBottom: 6, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.06)' },
  tab: { flex: 1, height: 36, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  tabActive: { backgroundColor: 'rgba(255,255,255,0.14)' },
  tabText: { color: colors.textSecondary, fontFamily: fonts.bold, fontSize: 14 },
  tabTextActive: { color: colors.text },
  playAll: {
    alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingHorizontal: 14, marginVertical: 4,
    borderRadius: 999, backgroundColor: colors.glass, borderWidth: 1, borderColor: colors.glassBorder,
  },
  playAllText: { color: colors.text, fontFamily: fonts.bold, fontSize: 13 },
  row: { flexDirection: 'row', gap: 12, alignItems: 'flex-start', paddingVertical: 12 },
  rowSep: { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.07)' },
  play: {
    width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: 1, borderColor: colors.glassBorder,
  },
  playOn: { borderColor: 'transparent' },
  body: { flex: 1, minWidth: 0, gap: 4 },
  meta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  who: { color: colors.text, fontFamily: fonts.bold, fontSize: 14, flexShrink: 1 },
  t: { color: colors.textTertiary, fontFamily: fonts.medium, fontSize: 12.5 },
  status: { marginLeft: 'auto', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.1)', color: colors.text, fontFamily: fonts.bold, fontSize: 12 },
  text: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 14.5, lineHeight: 21 },
  progress: { height: 2, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.12)', overflow: 'hidden' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  open: { paddingHorizontal: 8, paddingVertical: 6, borderRadius: 10 },
  openText: { color: colors.textSecondary, fontFamily: fonts.bold, fontSize: 13 },
  more: {
    width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.glass, borderWidth: 1, borderColor: colors.glassBorder,
  },
  noteWarn: { color: '#ffd59a', fontFamily: fonts.semibold, fontSize: 12.5 },
  loading: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 14.5, textAlign: 'center', paddingVertical: 28 },
  empty: { alignItems: 'center', gap: 4, paddingVertical: 28, paddingHorizontal: 12 },
  emptyTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 14.5, textAlign: 'center' },
  emptyBody: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 14.5, lineHeight: 21, textAlign: 'center' },
  dock: { gap: 10, paddingTop: 14, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.08)' },
  dockRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  dockNote: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 14 },
  dockText: { flex: 1, minWidth: 0, gap: 2 },
  dockTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 15.5 },
  dockSub: { color: colors.textTertiary, fontFamily: fonts.medium, fontSize: 14, lineHeight: 19 },
  recSmall: {
    width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center',
    shadowColor: '#0094F2', shadowOpacity: 0.35, shadowRadius: 15, shadowOffset: { width: 0, height: 10 }, elevation: 6,
  },
  miniMic: {
    width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: 1, borderColor: colors.glassBorder,
  },
  input: {
    flex: 1, minHeight: 44, maxHeight: 120, paddingHorizontal: 14, paddingTop: 11, paddingBottom: 11, borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: colors.glassBorder,
    color: colors.text, fontFamily: fonts.medium, fontSize: 15, lineHeight: 22,
  },
  send: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  smallBtn: { height: 34, paddingHorizontal: 14, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  smallBtnGlass: { backgroundColor: colors.glass, borderWidth: 1, borderColor: colors.glassBorder },
  smallBtnText: { color: colors.text, fontFamily: fonts.bold, fontSize: 13 },
});
