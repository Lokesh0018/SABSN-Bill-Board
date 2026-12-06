import { useQuery } from '@tanstack/react-query';
import { apiGet } from '@/api/client';
import { useIsOwner } from '@/stores/session';
import type { Badges } from '@/types/api';

/** Small red numbers on the menu: Pay later, GST returns due, My Plan (payment waiting). Owner only. */
export function useBadges() {
  const owner = useIsOwner();
  return useQuery({
    queryKey: ['badges'],
    queryFn: () => apiGet<Badges>('badges'),
    enabled: owner,
    refetchInterval: 180_000,
    refetchOnWindowFocus: true,
    staleTime: 20_000,
  }).data;
}
