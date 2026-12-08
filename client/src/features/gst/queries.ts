import { useQuery } from '@tanstack/react-query';
import { useOutletContext } from 'react-router';
import { apiGet } from '@/api/client';
import { queryClient } from '@/app/queryClient';
import type { GstOverview } from './types';

export function useGstOverview(fy: string) {
  return useQuery({ queryKey: ['gst', 'overview', fy], queryFn: () => apiGet<GstOverview>('gst/overview', { fy }), placeholderData: p => p });
}

export const refreshGst = () => {
  queryClient.invalidateQueries({ queryKey: ['gst'] });
  queryClient.invalidateQueries({ queryKey: ['badges'] });
};

export interface GstCtx { fy: string; ov: GstOverview; setQuarter: (q: number) => void; quarter: number }
export const useGst = () => useOutletContext<GstCtx>();
