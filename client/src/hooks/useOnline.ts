import { useSyncExternalStore } from 'react';

export function useOnline() {
  return useSyncExternalStore(
    cb => { addEventListener('online', cb); addEventListener('offline', cb); return () => { removeEventListener('online', cb); removeEventListener('offline', cb); }; },
    () => navigator.onLine,
    () => true,
  );
}
