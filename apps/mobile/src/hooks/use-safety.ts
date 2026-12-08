import { nameOf } from '@poddn/core';
/**
 * Report / block / delete menus for blurbs, comments and profiles — one implementation used
 * by the feed, threads, comments and profile screens.
 */
import type { BlurbCard, Comment, Profile } from '@poddn/core';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useCallback } from 'react';
import { getApi } from '@/lib/api';
import { mergeCard, patchCard } from '@/lib/card-store';
import { track } from '@/lib/analytics';
import { useActionSheet } from '@/providers/action-sheet';
import { useSession } from '@/providers/session';
import { useToast } from '@/providers/toast';
import { useActions } from './use-actions';

export function useSafety() {
  const router = useRouter();
  const sheet = useActionSheet();
  const toast = useToast();
  const qc = useQueryClient();
  const { profile } = useSession();
  const { requireAuth, share } = useActions();
  const api = getApi();

  const report = useCallback((target: 'blurb' | 'comment' | 'profile', id: string, name: string) => {
    if (!requireAuth()) return;
    router.push({ pathname: '/report', params: { target, id, name } });
  }, [requireAuth, router]);

  const refreshAll = useCallback(() => {
    qc.invalidateQueries({ queryKey: ['feed'] });
    qc.invalidateQueries({ queryKey: ['replies'] });
    qc.invalidateQueries({ queryKey: ['comments'] });
    qc.invalidateQueries({ queryKey: ['search'] });
    qc.invalidateQueries({ queryKey: ['profile'] });
    qc.invalidateQueries({ queryKey: ['blocked'] });
  }, [qc]);

  const blockProfile = useCallback(async (id: string, name: string) => {
    if (!requireAuth()) return;
    try {
      await api.blockUser(id);
      track('block', { kind: 'profile' });
      toast(`Blocked ${name}. You won’t see each other’s posts.`, 'success');
      refreshAll();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }, [api, refreshAll, requireAuth, toast]);

  const blockAnonymous = useCallback(async (blurbId: string) => {
    if (!requireAuth()) return;
    try {
      await api.blockAnonymousAuthor(blurbId);
      track('block', { kind: 'anonymous' });
      toast('You won’t hear this anonymous voice again.', 'success');
      refreshAll();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }, [api, refreshAll, requireAuth, toast]);

  /** Asks, then deletes your own pod everywhere (the rail's Delete and the ⋯ menu). */
  const deletePod = useCallback((card: BlurbCard, opts: { onDeleted?: () => void } = {}) => {
    sheet({
      title: 'Delete this pod?', message: 'It disappears from every feed and its audio is deleted. This can’t be undone.',
      options: [{
        label: 'Delete', destructive: true,
        onPress: async () => {
          try {
            await api.deleteBlurb(card.id);
          } catch (e) {
            toast((e as Error).message, 'error');
            return;
          }
          refreshAll();
          qc.invalidateQueries({ queryKey: ['profile-blurbs'] });
          qc.invalidateQueries({ queryKey: ['blurb', card.id] });
          toast('Deleted');
          opts.onDeleted?.();
        },
      }],
    });
  }, [api, qc, refreshAll, sheet, toast]);

  const blurbMenu = useCallback((card: BlurbCard, opts: { onDeleted?: () => void } = {}) => {
    const mine = card.viewer.is_author || (!!profile && card.author.id === profile.id);
    const name = card.is_anonymous ? 'this anonymous voice' : `@${card.author.handle}`;
    sheet({
      title: card.title ?? undefined,
      options: [
        { label: 'Share', icon: 'share', onPress: () => share(card) },
        ...(mine
          ? [{
              label: 'Delete pod', icon: 'block' as const, destructive: true,
              onPress: () => deletePod(card, opts),
            }]
          : [
              { label: 'Report pod', icon: 'flag' as const, destructive: true, onPress: () => report('blurb', card.id, card.title ?? 'this pod') },
              card.is_anonymous
                ? { label: 'Block this anonymous voice', icon: 'block' as const, destructive: true, onPress: () => blockAnonymous(card.id) }
                : { label: `Block ${name}`, icon: 'block' as const, destructive: true, onPress: () => card.author.id && blockProfile(card.author.id, name) },
            ]),
      ],
    });
  }, [blockAnonymous, blockProfile, deletePod, profile, report, share, sheet]);

  /**
   * `card` is the pod the comment is on (when the screen has it): its author may delete any
   * comment on it (the delete_comment RPC enforces the same rule), and its count is patched.
   */
  const commentMenu = useCallback((comment: Comment, blurbId: string, card?: BlurbCard | null) => {
    const mine = !!profile && comment.author.id === profile.id;
    const podAuthor = !!card && (card.viewer.is_author || (!!profile && card.author.id === profile.id));
    const remove = async () => {
      try {
        await api.deleteComment(comment.id);
      } catch (e) {
        toast((e as Error).message, 'error');
        return;
      }
      if (card) patchCard(blurbId, { comment_count: Math.max(0, mergeCard(card).comment_count - 1) });
      qc.invalidateQueries({ queryKey: ['comments', blurbId] });
      qc.invalidateQueries({ queryKey: ['blurb', blurbId] });
      toast('Comment deleted');
    };
    const deleteOption = { label: 'Delete comment', icon: 'block' as const, destructive: true, onPress: remove };
    sheet({
      title: `“${comment.body.slice(0, 80)}${comment.body.length > 80 ? '…' : ''}”`,
      options: mine
        ? [deleteOption]
        : [
            ...(podAuthor ? [deleteOption] : []),
            { label: 'Report comment', icon: 'flag', destructive: true, onPress: () => report('comment', comment.id, `${nameOf(comment.author)}’s comment`) },
            ...(comment.author.id
              ? [{ label: `Block @${comment.author.handle}`, icon: 'block' as const, destructive: true, onPress: () => blockProfile(comment.author.id!, `@${comment.author.handle}`) }]
              : []),
          ],
    });
  }, [api, blockProfile, profile, qc, report, sheet, toast]);

  const profileMenu = useCallback((p: Profile) => {
    sheet({
      title: `@${p.handle}`,
      options: [
        { label: 'Report profile', icon: 'flag', destructive: true, onPress: () => report('profile', p.id, `@${p.handle}`) },
        { label: `Block @${p.handle}`, icon: 'block', destructive: true, onPress: () => blockProfile(p.id, `@${p.handle}`) },
      ],
    });
  }, [blockProfile, report, sheet]);

  return { blurbMenu, deletePod, commentMenu, profileMenu, report, blockProfile, blockAnonymous };
}
