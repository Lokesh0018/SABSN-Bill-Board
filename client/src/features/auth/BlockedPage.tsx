import { useSession } from '@/stores/session';
import { Button, Notice } from '@/components/ui';
import { AuthHeader, AuthLayout } from './AuthLayout';
import { ShopMark } from '@/features/print/ShopMark';

export function BlockedPage() {
  const { notice, license } = useSession();
  return (
    <AuthLayout>
      <AuthHeader plain icon={<ShopMark size="lg" />} title={license?.shop || 'Billing'} subtitle={notice || 'This shop is paused.'} />
      <Notice>Your bills and products are safe. Please call your billing support to switch the shop back on.</Notice>
      <Button className="mt-4" block onClick={() => location.reload()}>Try again</Button>
    </AuthLayout>
  );
}
