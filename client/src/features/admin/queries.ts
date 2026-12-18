import { useQuery } from '@tanstack/react-query';
import { apiGet, apiPost } from '@/api/client';
import { queryClient } from '@/app/queryClient';
import { SUB_KEY, type PlanId, type PlanPayment, type UpiConfig } from '@/features/subscription/queries';
import { useAdminSession } from './adminStore';

export interface AdminPlan {
  id: PlanId;
  label: string;
  months: number;
  price: number;
  active: boolean;
  test?: boolean;
}

export interface AdminNotification {
  id: number;
  type: string;
  title: string;
  message: string;
  payment_id: number | null;
  reset_id?: number | null;
  is_read: boolean;
  created_at: string;
  read_at?: string | null;
}

export interface PasswordResetRequest {
  id: number;
  user_id: number | null;
  email: string;
  user_name: string;
  matched_name: string | null;
  matched_role: 'owner' | 'staff' | null;
  matched_active: boolean | null;
  message: string;
  ip: string;
  status: 'pending' | 'resolved' | 'dismissed';
  admin_note: string;
  created_at: string | null;
  resolved_at: string | null;
}

export interface AdminAuditEntry {
  id: number;
  action: string;
  detail: string;
  ip: string;
  at: string;
  user_name: string;
  user_role: string;
}

export interface AdminOverview {
  subscription: {
    plan: PlanId | null;
    until: string | null;
    started_at: string | null;
    expires_at: string | null;
    days_left: number | null;
    hours_left: number;
    state: 'none' | 'active' | 'ending' | 'ended';
    active: boolean;
  };
  upi: UpiConfig;
  plans: AdminPlan[];
  stats: {
    pending_count: number;
    pending_amount: number;
    approved_count: number;
    approved_amount: number;
    rejected_count: number;
    rejected_amount?: number;
    cancelled_count?: number;
    cancelled_amount?: number;
    unread_notifications: number;
    pending_resets?: number;
  };
  shop: {
    shop_name: string;
    owner_email: string;
    owner_phone: string;
    owner_last_login: string | null;
    bills_total: number;
    bills_today: number;
    sales_total: number;
    products_active: number;
    customers_total: number;
    devices_active: number;
    devices_revoked?: number;
    users_total?: number;
    users_allowed?: number;
    users_disallowed?: number;
    users_disabled?: number;
    users_owners?: number;
    users_staff?: number;
    users_plan_healthy?: number;
    users_expiring_soon?: number;
    users_expired?: number;
    users_no_plan?: number;
  };
  analytics?: {
    upi_revenue_trend: { k: string; t: number; n: number }[];
    upi_submission_trend: { k: string; t: number; n: number }[];
    admin_activity_trend: { k: string; t: number; n: number }[];
    today_approved_amount: number;
    today_approved_count: number;
    today_submissions: number;
    month_approved_amount: number;
    month_approved_count: number;
    reset_breakdown: { pending: number; resolved: number; dismissed: number };
    login_security: { success_14d: number; failed_14d: number };
    plan_breakdown: {
      id: PlanId;
      label: string;
      submissions: number;
      approved_count: number;
      approved_amount: number;
    }[];
  };
  pending_payments: PlanPayment[];
  recent_notifications: AdminNotification[];
  recent_audit: AdminAuditEntry[];
}

export interface AdminPaymentsResponse {
  payments: PlanPayment[];
  counts: { all: number; pending: number; approved: number; rejected: number; cancelled: number };
}

export interface AdminNotificationsResponse {
  notifications: AdminNotification[];
  unread_count: number;
  pending_count: number;
  pending_resets?: number;
}

export interface AdminDevice {
  id: number;
  name: string;
  revoked: boolean;
  remembered: boolean;
  created_at: string | null;
  last_used: string | null;
}

export interface ShopUser {
  id: number;
  name: string;
  role: 'owner' | 'staff';
  email: string;
  phone: string;
  active: boolean;
  billing_allowed: boolean;
  plan: PlanId | null;
  plan_started_at: string | null;
  plan_expires_at: string | null;
  created_at: string | null;
  last_login: string | null;
}

export const ADMIN_KEYS = {
  overview: ['admin', 'overview'] as const,
  payments: (status: string, q: string) => ['admin', 'payments', status, q] as const,
  notifications: ['admin', 'notifications'] as const,
  devices: ['admin', 'devices'] as const,
  audit: ['admin', 'audit'] as const,
  users: ['admin', 'users'] as const,
  resetRequests: ['admin', 'reset-requests'] as const,
};

export function useAdminOverview() {
  const authed = useAdminSession(s => s.phase === 'app');
  return useQuery({
    queryKey: ADMIN_KEYS.overview,
    queryFn: () => apiGet<AdminOverview>('admin/overview'),
    enabled: authed,
    refetchInterval: 10_000,
    refetchOnWindowFocus: true,
  });
}

export function useAdminPayments(status: string, q: string) {
  const authed = useAdminSession(s => s.phase === 'app');
  return useQuery({
    queryKey: ADMIN_KEYS.payments(status, q),
    queryFn: () => apiGet<AdminPaymentsResponse>('admin/payments', { status, q }),
    enabled: authed,
    refetchInterval: 10_000,
    refetchOnWindowFocus: true,
  });
}

export function useAdminNotifications() {
  const authed = useAdminSession(s => s.phase === 'app');
  return useQuery({
    queryKey: ADMIN_KEYS.notifications,
    queryFn: () => apiGet<AdminNotificationsResponse>('admin/notifications'),
    enabled: authed,
    refetchInterval: 10_000,
    refetchOnWindowFocus: true,
  });
}

export function useAdminDevices() {
  const authed = useAdminSession(s => s.phase === 'app');
  return useQuery({
    queryKey: ADMIN_KEYS.devices,
    queryFn: () => apiGet<{ devices: AdminDevice[] }>('admin/devices'),
    enabled: authed,
  });
}

export function useAdminAudit() {
  const authed = useAdminSession(s => s.phase === 'app');
  return useQuery({
    queryKey: ADMIN_KEYS.audit,
    queryFn: () => apiGet<{ logs: AdminAuditEntry[] }>('admin/audit'),
    enabled: authed,
  });
}

export function useAdminUsers() {
  const authed = useAdminSession(s => s.phase === 'app');
  return useQuery({
    queryKey: ADMIN_KEYS.users,
    queryFn: () => apiGet<{ users: ShopUser[] }>('admin/users'),
    enabled: authed,
  });
}

export function useAdminResetRequests() {
  const authed = useAdminSession(s => s.phase === 'app');
  return useQuery({
    queryKey: ADMIN_KEYS.resetRequests,
    queryFn: () => apiGet<{ requests: PasswordResetRequest[]; pending_count: number }>('admin/reset-requests'),
    enabled: authed,
    refetchInterval: 10_000,
  });
}

export async function invalidateAdmin() {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ['admin'] }),
    queryClient.invalidateQueries({ queryKey: SUB_KEY }),
  ]);
}

export async function adminSaveUpi(input: { upi_id: string; upi_name: string; pay_note: string }) {
  const r = await apiPost<{ ok: true; upi: UpiConfig }>('admin/upi', input);
  await invalidateAdmin();
  return r;
}

export async function adminSavePlans(plans: AdminPlan[]) {
  const r = await apiPost<{ ok: true; plans: AdminPlan[] }>('admin/plans', { plans });
  await invalidateAdmin();
  return r;
}

export async function adminApprovePayment(id: number, admin_note = '') {
  const r = await apiPost<{ ok: true; payment: PlanPayment }>('admin/payments/approve', { id, admin_note });
  await invalidateAdmin();
  return r;
}

export async function adminRejectPayment(id: number, reason: string) {
  const r = await apiPost<{ ok: true; payment: PlanPayment }>('admin/payments/reject', { id, reason });
  await invalidateAdmin();
  return r;
}

export async function adminCancelVerification(id: number, reason: string) {
  const r = await apiPost<{ ok: true; payment: PlanPayment }>('admin/payments/cancel-verification', { id, reason });
  await invalidateAdmin();
  return r;
}

export async function adminReverifyPayment(id: number, opts: { mode: 'approve' | 'pending'; admin_note?: string }) {
  const r = await apiPost<{ ok: true; payment: PlanPayment }>('admin/payments/reverify', { id, ...opts });
  await invalidateAdmin();
  return r;
}

export async function adminMarkNotifRead(opts: { id?: number; all?: boolean }) {
  const r = await apiPost<{ ok: true; unread_count: number }>('admin/notifications/read', opts);
  await queryClient.invalidateQueries({ queryKey: ['admin'] });
  return r;
}

export async function adminGrantAccess(input: { plan: PlanId; days?: number; extend?: boolean; note?: string }) {
  const r = await apiPost('admin/access/grant', input);
  await invalidateAdmin();
  return r;
}

export async function adminRevokeAccess(reason: string) {
  const r = await apiPost('admin/access/revoke', { reason });
  await invalidateAdmin();
  return r;
}

export async function adminRevokeDevice(id: number) {
  const r = await apiPost('admin/devices/revoke', { id });
  await queryClient.invalidateQueries({ queryKey: ADMIN_KEYS.devices });
  await queryClient.invalidateQueries({ queryKey: ADMIN_KEYS.overview });
  return r;
}

export async function adminCreateUser(input: {
  name: string; email: string; phone?: string; password: string; role: 'owner' | 'staff'; billing_allowed: boolean; plan?: PlanId; start_date?: string;
}) {
  const r = await apiPost<{ ok: true; user: ShopUser }>('admin/users/create', input);
  await queryClient.invalidateQueries({ queryKey: ['admin'] });
  return r.user;
}

export async function adminUpdateUser(input: {
  id: number; name: string; email: string; phone?: string; password?: string; role: 'owner' | 'staff'; active: boolean; billing_allowed: boolean; plan?: PlanId; start_date?: string;
}) {
  const r = await apiPost<{ ok: true; user: ShopUser }>('admin/users/update', input);
  await queryClient.invalidateQueries({ queryKey: ['admin'] });
  return r.user;
}

export async function adminToggleUserBilling(
  id: number,
  billing_allowed: boolean,
  opts?: { plan: PlanId; start_date: string },
) {
  const r = await apiPost<{ ok: true; id: number; billing_allowed: boolean; user?: ShopUser }>(
    'admin/users/toggle-billing',
    { id, billing_allowed, ...(opts || {}) },
  );
  await queryClient.invalidateQueries({ queryKey: ['admin'] });
  return r;
}

export async function adminDeleteUser(id: number) {
  const r = await apiPost('admin/users/delete', { id });
  await queryClient.invalidateQueries({ queryKey: ['admin'] });
  return r;
}

export async function adminResolveResetRequest(input: {
  id: number; action: 'reset' | 'dismiss'; new_password?: string; admin_note?: string;
}) {
  const r = await apiPost<{ ok: true; user_email?: string }>('admin/reset-requests/resolve', input);
  await queryClient.invalidateQueries({ queryKey: ['admin'] });
  return r;
}
