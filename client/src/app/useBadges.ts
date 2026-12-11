import { useQuery } from '@tanstack/react-query';
import { apiGet } from '@/api/client';
import { useIsOwner } from '@/stores/session';
import type { Badges } from '@/types/api';

/** Small red numbers on the menu: Pay later, GST returns due. Owner only. */
export function useBadges() {
  const owner = useIsOwner();
  return useQuery({
    queryKey: ['badges'],
    queryFn: () => apiGet<Badges>('badges'),
    enabled: owner,
    refetchInterval: 5 * 60_000,   // saves refresh it at once (wireApiEvents); the timer covers other devices
    refetchOnWindowFocus: true,
    staleTime: 20_000,
  }).data;
}
