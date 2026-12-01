import type { BlurbCard, FeedMode } from '@poddn/core';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { getApi } from '@/lib/api';
import { useSession } from '@/providers/session';

interface PageParam { exclude: string[]; before: string | null }

export function useFeed(mode: FeedMode, topic: string | null = null) {
  const { profile } = useSession();
  const query = useInfiniteQuery({
    queryKey: ['feed', mode, topic, profile?.id ?? 'anon'],
    initialPageParam: { exclude: [], before: null } as PageParam,
    queryFn: ({ pageParam }) => getApi().getFeed({ mode, topic, limit: 8, exclude: pageParam.exclude, before: pageParam.before }),
    getNextPageParam: (last: BlurbCard[], all: BlurbCard[][]): PageParam | undefined => {
      if (last.length === 0) return undefined;
      return { exclude: all.flat().map((b) => b.id).slice(-200), before: last[last.length - 1]!.created_at };
    },
    staleTime: 60_000,
  });
  const items = useMemo(() => {
    const seen = new Set<string>();
    return (query.data?.pages ?? []).flat().filter((b) => (seen.has(b.id) ? false : (seen.add(b.id), true)));
  }, [query.data]);
  return { ...query, items };
}
