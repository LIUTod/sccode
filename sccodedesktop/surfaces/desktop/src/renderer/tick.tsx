/** One of several that can be chosen, with its words: the whole of it is pressed. */

import type { ReactNode } from 'react';

import { Icon } from './icons.tsx';

export function Tick({ on, disabled = false, onChange, children }: { readonly on: boolean; readonly disabled?: boolean; readonly onChange: (on: boolean) => void; readonly children: ReactNode }) {
  return (
    <button type="button" role="checkbox" className="tick-row" aria-checked={on} disabled={disabled} onClick={() => onChange(!on)}>
      <span className="tick-box">{on ? <Icon name="check" /> : null}</span>
      <span className="grow">{children}</span>
    </button>
  );
}
