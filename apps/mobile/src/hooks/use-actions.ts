/**
 * Every social action in one place, used by touch UI, voice commands and the hands-free
 * screen alike. Optimistic, with earcon + haptic confirmation and rollback on failure.
 */
import { type BlurbCard, BRAND, toGlanceCard } from '@poddn/core';
import { useRouter } from 'expo-router';
import { useCallback } from 'react';
import { Alert, Platform, Share } from 'react-native';
import { getApi } from '@/lib/api';
import { track } from '@/lib/analytics';
import { getFollowOverride, mergeCard, patchCard, setFollowOverride } from '@/lib/card-store';
import { shareUrlFor } from '@/lib/config';
import { confirm, earcon } from '@/lib/feedback';
import { shareVideo } from '@/lib/share-video';
import { useSession } from '@/providers/session';
import { useToast } from '@/providers/toast';

export function useActions() {
  const router = useRouter();
  const { profile } = useSession();
  const toast = useToast();
  const api = getApi();

  const requireAuth = useCallback((): boolean => {
    if (profile) return true;
    router.push('/sign-in');
    return false;
  }, [profile, router]);

  const like = useCallback(async (card: BlurbCard, on?: boolean) => {
    if (!requireAuth()) return false;
    const view = mergeCard(card);
    const next = on ?? !view.liked;
    if (next === view.liked) return true;
    patchCard(card.id, { liked: next, like_count: Math.max(0, view.like_count + (next ? 1 : -1)) });
    if (next) {
      confirm('like', 'light');
      track('like', { topic: card.topic });
    }
    try {
      await api.setLike(card.id, next);
      return true;
    } catch (e) {
      patchCard(card.id, { liked: view.liked, like_count: view.like_count });
      earcon('error');
      toast((e as Error).message, 'error');
      return false;
    }
  }, [api, requireAuth, toast]);

  const save = useCallback(async (card: BlurbCard, on?: boolean) => {
    if (!requireAuth()) return false;
    const view = mergeCard(card);
    const next = on ?? !view.saved;
    if (next === view.saved) return true;
    patchCard(card.id, { saved: next, save_count: Math.max(0, view.save_count + (next ? 1 : -1)) });
    if (next) {
      confirm('save', 'light');
      track('save', { topic: card.topic });
    }
    try {
      await api.setSave(card.id, next);
      if (next) toast('Saved to your collection', 'success');
      return true;
    } catch (e) {
      patchCard(card.id, { saved: view.saved, save_count: view.save_count });
      toast((e as Error).message, 'error');
      return false;
    }
  }, [api, requireAuth, toast]);

  const follow = useCallback(async (profileId: string | null | undefined, initial: boolean, on?: boolean, sourceBlurbId?: string) => {
    if (!profileId) {
      toast('Anonymous posts can’t be followed.');
      return false;
    }
    if (!requireAuth()) return false;
    const current = getFollowOverride(profileId) ?? initial;
    const next = on ?? !current;
    if (next === current) return true;
    setFollowOverride(profileId, next);
    if (next) {
      confirm('save', 'success');
      track('follow', { from_blurb: !!sourceBlurbId });
    }
    try {
      await api.setFollow(profileId, next, sourceBlurbId);
      return true;
    } catch (e) {
      setFollowOverride(profileId, current);
      toast((e as Error).message, 'error');
      return false;
    }
  }, [api, requireAuth, toast]);

  const shareLink = useCallback(async (card: BlurbCard) => {
    const url = shareUrlFor(card.id);
    const glance = toGlanceCard(card);
    try {
      const res = await Share.share({ message: `“${card.title ?? glance.line2}” — ${glance.line1} on ${BRAND.name}\n${url}`, url, title: BRAND.name });
      if (res.action === Share.sharedAction) {
        const view = mergeCard(card);
        patchCard(card.id, { share_count: view.share_count + 1 });
        api.recordShare(card.id, res.activityType ?? 'system').catch(() => {});
        track('share');
      }
    } catch {
      toast('Couldn’t open the share sheet.', 'error');
    }
  }, [api, toast]);

  const shareAsVideo = useCallback(async (card: BlurbCard) => {
    try {
      const ok = await shareVideo(api, card.id, () => toast('Making a captioned video of this pod…'));
      if (!ok) { toast('A video isn’t available for this pod right now. Sharing the link instead.'); await shareLink(card); return; }
      api.recordShare(card.id, 'video').catch(() => {});
      track('share');
    } catch {
      toast('Couldn’t share the video.', 'error');
    }
  }, [api, shareLink, toast]);

  // The pod's owner: video (captioned, for Instagram/TikTok/the family group chat) or link.
  // Everyone else shares the link (the server only gives the video to the owner).
  const share = useCallback(async (card: BlurbCard) => {
    if (Platform.OS === 'web' || !card.viewer.is_author) { await shareLink(card); return; }
    Alert.alert('Share this pod', 'The video has captions, so it works with the sound off.', [
      { text: 'Share video', onPress: () => void shareAsVideo(card) },
      { text: 'Share link', onPress: () => void shareLink(card) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }, [shareAsVideo, shareLink]);

  const reply = useCallback((card: BlurbCard, duet = false) => {
    if (!requireAuth()) return;
    router.push({ pathname: '/record', params: { replyTo: card.id, duet: duet ? '1' : '0' } });
  }, [requireAuth, router]);

  const openComments = useCallback((card: BlurbCard) => {
    router.push({ pathname: '/comments/[id]', params: { id: card.id } });
  }, [router]);

  const openThread = useCallback((cardOrId: BlurbCard | string) => {
    const id = typeof cardOrId === 'string' ? cardOrId : cardOrId.id;
    router.push({ pathname: '/blurb/[id]', params: { id } });
  }, [router]);

  const openAuthor = useCallback((card: BlurbCard) => {
    if (card.is_anonymous && !card.viewer.is_author) {
      toast('This voice is anonymous.');
      return;
    }
    router.push({ pathname: '/u/[handle]', params: { handle: card.author.handle } });
  }, [router, toast]);

  return { like, save, follow, share, reply, openComments, openThread, openAuthor, requireAuth };
}
