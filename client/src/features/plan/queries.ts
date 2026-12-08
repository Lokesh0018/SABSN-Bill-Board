import { useQuery } from '@tanstack/react-query';
import { apiGet } from '@/api/client';
import { useSession } from '@/stores/session';
import type { Plan, PlanResponse } from '@/types/api';

export function usePlan() {
  return useQuery({
    queryKey: ['plan'],
    queryFn: async () => {
      const d = await apiGet<PlanResponse>('plan');
      useSession.getState().setLicense(d.license);
      return d;
    },
  });
}

export function usePlans() {
  return useQuery({ queryKey: ['plans'], queryFn: () => apiGet<{ plans: Plan[] }>('plans'), staleTime: 10 * 60_000 });
}
