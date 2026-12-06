import { BarChart3, Clock4, Crown, FileText, LayoutGrid, Package, Receipt, Settings, SquarePlus, type LucideIcon } from 'lucide-react';
import type { Badges } from '@/types/api';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  ownerOnly?: boolean;
  badge?: (b: Badges) => number;
}

/** Desktop sidebar */
export const NAV: NavItem[] = [
  { to: '/', label: 'New Bill', icon: SquarePlus },
  { to: '/bills', label: 'Bills', icon: Receipt },
  { to: '/products', label: 'Products', icon: Package, ownerOnly: true },
  { to: '/dues', label: 'Pay later', icon: Clock4, ownerOnly: true, badge: b => b.dues },
  { to: '/reports', label: 'Reports', icon: BarChart3, ownerOnly: true },
  { to: '/gst', label: 'GST', icon: FileText, ownerOnly: true, badge: b => b.gst },
  { to: '/plan', label: 'My Plan', icon: Crown, ownerOnly: true, badge: b => b.plan },
];
export const NAV_SETTINGS: NavItem = { to: '/settings', label: 'Settings', icon: Settings, ownerOnly: true };

/** Phone bottom tabs (Products, Pay later, Plan, Settings live under "More") */
export const TABS: NavItem[] = [
  { to: '/', label: 'Bill', icon: SquarePlus },
  { to: '/bills', label: 'Bills', icon: Receipt },
  { to: '/reports', label: 'Reports', icon: BarChart3, ownerOnly: true },
  { to: '/gst', label: 'GST', icon: FileText, ownerOnly: true, badge: b => b.gst },
  { to: '/more', label: 'More', icon: LayoutGrid, badge: b => b.dues + b.plan },
];
export const MORE_ROUTES = ['/more', '/products', '/dues', '/plan', '/settings'];
