/** The marks of the apps something can be brought in from, a few of them, one over the edge of the other: on what leads there (`bringin.tsx`). */

import { useEffect } from 'react';

import { hasNew } from '../bringchoice.ts';
import { apps, bringing } from '../bringing.ts';
import { Icon } from '../icons.tsx';

const FEW = 3;

/** `bare`: nothing where none has a mark, for there is an icon beside it already. */
export function AppMarks({ bare = false }: { readonly bare?: boolean }) {
  const sources = bringing.use((now) => now.sources);
  useEffect(() => void apps(), []);
  const marked = (sources ?? []).filter((one) => one.mark !== undefined);
  // Those with something new first; with nothing new anywhere it still says from where.
  const few = [...marked.filter(hasNew), ...marked.filter((one) => !hasNew(one))].slice(0, FEW);
  if (few.length === 0) return bare ? null : <Icon name="download" />;
  return (
    <span className="app-marks" aria-hidden="true" title={few.map((one) => one.name).join(' · ')}>
      {few.map((one) => (
        <img key={one.id} src={one.mark} alt="" {...(one.light === true ? { className: 'light' } : {})} />
      ))}
    </span>
  );
}
