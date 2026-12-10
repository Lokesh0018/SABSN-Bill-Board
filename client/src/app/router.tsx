import { createBrowserRouter, Navigate } from 'react-router';
import { AppLayout } from './layout/AppLayout';
import { OwnerOnly } from './guards';
import { Home } from '@/features/dashboard/DashboardPage';
import { NewBillPage } from '@/features/billing/NewBillPage';
import { BillsPage } from '@/features/bills/BillsPage';
import { PageLoader } from '@/components/ui';

/**
 * Dashboard, New Bill and Bills are in the main bundle (the everyday screens).
 * Owner sections load on first visit.
 */
export const router = createBrowserRouter([
  {
    path: '/',
    element: <AppLayout />,
    HydrateFallback: PageLoader,
    children: [
      { index: true, element: <Home /> },
      { path: 'bill', element: <NewBillPage /> },
      { path: 'bills', element: <BillsPage /> },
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
