/**
 * The keys always have somewhere to go: when what had them is gone (a small window closed, a row taken away, a picture put
 * down), they go to the input, where words are typed, and nobody has to press into it first. A layer that knows a better
 * place gives them back itself, before this looks. A press on an empty spot takes them from nothing that is gone: it is
 * left alone, so that words can be selected and copied.
 */

import { focusInput } from './inputs.ts';

/** Whether the keys are lost: nothing has them, and what had them last is no longer there to be used. */
export const lost = ({ now, last }: { readonly now: Element | null; readonly last: Element | undefined }, page: Element | null): boolean =>
  last !== undefined && (now === null || now === page) && (!last.isConnected || last.closest('[inert], [hidden]') !== null);

/** Watches for it: after a key or a press, once what they closed has gone. */
export function followFocus(): void {
  let last: Element | undefined;
  let soon = 0;
  const look = (): void => {
    if (!lost({ now: document.activeElement, last }, document.body)) return;
    last = undefined;
    focusInput();
  };
  document.addEventListener('focusin', (event) => (last = event.target instanceof Element ? event.target : undefined));
  for (const what of ['keyup', 'click'] as const)
    document.addEventListener(what, () => {
      cancelAnimationFrame(soon);
      soon = requestAnimationFrame(() => (soon = requestAnimationFrame(look)));
    });
}
