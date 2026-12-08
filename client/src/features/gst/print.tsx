import type { ReactNode } from 'react';
import { fileSafe } from '@/lib/format';
import { useSession } from '@/stores/session';
import { printElement } from '@/features/print/printDocument';

/** Print a GST form (CMP-08, GSTR-4) on A4. */
export function printGstForm(content: ReactNode, name: string) {
  const shop = fileSafe(useSession.getState().settings.shop_name, 'Shop').toUpperCase();
  return printElement(<div className="gprint">{content}</div>, { kind: 'doc', page: 'size:A4;margin:12mm', title: `${shop}-${name}` });
}
