import { createBrowserRouter, Navigate } from 'react-router';
import { AppLayout } from './layout/AppLayout';
import { OwnerOnly } from './guards';
import { PageLoader } from '@/components/ui';

/** Every page is its own file, loaded on first visit; the everyday screens are fetched ahead while the app is idle. */
const dashboard = () => import('@/features/dashboard/DashboardPage');
const newBill = () => import('@/features/billing/NewBillPage');
const bills = () => import('@/features/bills/BillsPage');
export function preloadEverydayPages() {
  const go = () => { dashboard(); newBill(); bills(); };
  if ('requestIdleCallback' in window) window.requestIdleCallback(go, { timeout: 3000 }); else setTimeout(go, 1500);
}

export const router = createBrowserRouter([
  {
    path: '/',
    element: <AppLayout />,
    HydrateFallback: PageLoader,
    children: [
      { index: true, lazy: async () => ({ Component: (await dashboard()).Home }) },
      { path: 'bill', lazy: async () => ({ Component: (await newBill()).NewBillPage }) },
      { path: 'bills', lazy: async () => ({ Component: (await bills()).BillsPage }) },
      { path: 'more', lazy: async () => ({ Component: (await import('@/features/more/MorePage')).MorePage }) },
      {
        element: <OwnerOnly />,
        children: [
          { path: 'products', lazy: async () => ({ Component: (await import('@/features/products/ProductsPage')).ProductsPage }) },
          { path: 'dues', lazy: async () => ({ Component: (await import('@/features/dues/DuesPage')).DuesPage }) },
          { path: 'reports', lazy: async () => ({ Component: (await import('@/features/reports/ReportsPage')).ReportsPage }) },
          { path: 'gst', lazy: async () => ({ Component: (await import('@/features/gst/GstNumbersPage')).GstNumbersPage }) },
          { path: 'settings', lazy: async () => ({ Component: (await import('@/features/settings/SettingsPage')).SettingsPage }) },
        ],
      },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
], { basename: import.meta.env.BASE_URL.replace(/\/$/, '') || '/' });
