import { Navigate, Outlet } from 'react-router';
import { useIsOwner } from '@/stores/session';

/** Owner-only sections: staff are sent back to New Bill (the server refuses them anyway). */
export function OwnerOnly() {
  return useIsOwner() ? <Outlet /> : <Navigate to="/" replace />;
}
