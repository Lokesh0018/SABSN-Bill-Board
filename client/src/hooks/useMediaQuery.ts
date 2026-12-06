import { useSyncExternalStore } from 'react';

export function useMediaQuery(query: string) {
  return useSyncExternalStore(
    cb => { const m = matchMedia(query); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb); },
    () => matchMedia(query).matches,
    () => false,
  );
}

/** Below the md breakpoint: bottom tabs, full-screen sheets */
export const useIsPhone = () => useMediaQuery('(max-width: 767px)');
