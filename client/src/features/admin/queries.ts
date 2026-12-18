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
  is_read: boolean;
  created_at: string;
  read_at?: string | null;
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
    unread_notifications: number;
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
}

export interface AdminDevice {
  id: number;
  name: string;
  revoked: boolean;
  remembered: boolean;
  created_at: string | null;
  last_used: string | null;
}

export const ADMIN_KEYS = {
  overview: ['admin', 'overview'] as const,
  payments: (status: string, q: string) => ['admin', 'payments', status, q] as const,
  notifications: ['admin', 'notifications'] as const,
  devices: ['admin', 'devices'] as const,
  audit: ['admin', 'audit'] as const,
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
