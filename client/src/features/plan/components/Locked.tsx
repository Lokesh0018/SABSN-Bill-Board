import type { MouseEvent, ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { Check, Lock } from 'lucide-react';
import { Button, type ButtonProps } from '@/components/ui';
import { openDialog } from '@/stores/dialogs';
import { useFeature, useLicense } from '@/stores/session';
import { PLAN_ICON, planNameOf, planWithFeature } from '../constants';
import { UpsellDialog, choosePlan } from './UpsellDialog';

/** Returns a click guard: runs `fn` when the plan has the feature, otherwise opens the upgrade card. */
export function useFeatureGate(feature: string, label: string) {
  const has = useFeature(feature);
  const navigate = useNavigate();
  return {
    has,
    guard: (fn: () => void) => () => { if (has) fn(); else openDialog(<UpsellDialog feature={feature} label={label} onSeePlans={() => navigate('/plan')} />); },
  };
}

/** A button that stays visible on smaller plans (so owners know it exists) and opens the upgrade card. */
export function FeatureButton({ feature, label, onClick, children, ...rest }: ButtonProps & { feature: string; label: string; children: ReactNode }) {
  const gate = useFeatureGate(feature, label);
  return (
    <Button {...rest} onClick={(e: MouseEvent<HTMLButtonElement>) => gate.guard(() => onClick?.(e))()} className={`${rest.className || ''} ${gate.has ? '' : 'opacity-80'}`}>
      {children}{!gate.has && <Lock className="size-3.5 text-ink-3" />}
    </Button>
  );
}

/** Full page shown for a section that is not in the shop's plan. */
export function LockedPage({ feature, title, points }: { feature: string; title: string; points: string[] }) {
  const need = planWithFeature(feature);
  const lic = useLicense();
  const navigate = useNavigate();
  return (
    <div className="mx-auto max-w-lg px-4 py-10">
      <div className="card flex flex-col items-center gap-3 p-8 text-center">
        <div className="grid size-16 place-items-center rounded-2xl bg-gradient-to-br from-marigold-100 to-saffron-100 text-[32px]">{PLAN_ICON[need]}</div>
        <h2 className="text-[20px] font-extrabold">{title}</h2>
        <p className="text-[13.5px] text-ink-2">This part is in the <b>{planNameOf(need)}</b> plan. You are on <b>{lic?.plan_name}</b>.</p>
        <ul className="my-2 space-y-1.5 text-left text-[13.5px]">{points.map(p => <li key={p} className="flex items-center gap-2"><Check className="size-4 text-ok" />{p}</li>)}</ul>
        <div className="flex gap-2"><Button onClick={() => navigate('/plan')}>See plans</Button><Button variant="primary" onClick={() => choosePlan(need)}>Choose {planNameOf(need)}</Button></div>
      </div>
    </div>
  );
}
