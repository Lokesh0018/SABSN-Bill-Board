import { toast } from 'sonner';
import { ApiError } from '@/api/client';

/** Show an error unless the app already showed it (e.g. "please log in again"). */
export function notifyError(e: unknown) {
  if (e instanceof ApiError && e.handled) return;
  toast.error((e as Error)?.message || 'Something went wrong. Please try again.');
}

export const errorText = (e: unknown) =>
  e instanceof ApiError && e.handled ? '' : (e as Error)?.message || 'Something went wrong. Please try again.';

export { toast };
