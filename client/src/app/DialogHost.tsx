import { Fragment } from 'react';
import { useDialogs } from '@/stores/dialogs';

/** Renders the open dialogs (inside the router, so dialogs can navigate). */
export function DialogHost() {
  const stack = useDialogs(s => s.stack);
  return <>{stack.map(d => <Fragment key={d.id}>{d.node}</Fragment>)}</>;
}
