import { useSession } from '@/stores/session';
import { Button, Spinner } from '@/components/ui';
import { AuthHeader, AuthLayout } from './AuthLayout';
import { ShopMark } from '@/features/print/ShopMark';

export function BootScreen() {
  const { phase, notice, boot } = useSession();
  return (
    <AuthLayout>
      <AuthHeader plain icon={<ShopMark size="lg" />} title="Billing" subtitle={phase === 'loading' ? 'Loading…' : undefined} />
      {phase === 'loading' ? <div className="flex justify-center py-4"><Spinner /></div> : (
        <div className="space-y-4 text-center">
          <p className="text-[13.5px] font-semibold text-danger">{notice}</p>
          <Button variant="primary" block onClick={boot}>Try again</Button>
        </div>
      )}
    </AuthLayout>
  );
}
