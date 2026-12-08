import { useQuery } from '@tanstack/react-query';
import { getApi } from '@/lib/api';
import { useSession } from '@/providers/session';

/** Unread notifications, for the dot on the Listen header's bell. Shared with the inbox's query. */
export function useUnread() {
  const { profile } = useSession();
  const notifications = useQuery({
    queryKey: ['notifications', profile?.id],
    queryFn: () => getApi().getNotifications(),
    enabled: !!profile,
    refetchInterval: 60_000,
  });
  return (notifications.data ?? []).filter((n) => !n.read_at).length;
}
