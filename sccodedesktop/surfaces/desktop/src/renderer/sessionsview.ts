/**
 * What the sessions' window looks at (`windows/sessions.tsx`): one place, which is all of them, those that stand in one
 * way, or those of one project; the words looked for there; the tasks opened to their runs. Kept here, for what opens
 * the window at a place, and for its head.
 */

import type { Kind } from './bringchoice.ts';
import type { Filter, Folds } from './historyrows.ts';
import { live } from './live.ts';
import { closeSmallWindow, toggleSmallWindow } from './panels.tsx';
import { actions, getState } from './store.ts';

const KEPT = 'sccode.history';
interface View {
  readonly open: Folds;
  readonly query: string;
  readonly filter: Filter;
  /** Only those of one project; then `filter` is `all`. */
  readonly project?: string | undefined;
  /** In place of the sessions, what other apps on this computer have (`windows/bringin.tsx`): all of them, one of them, or one kind of what it has. */
  readonly page?: { readonly source?: string; readonly kind?: Kind } | undefined;
  /** Beside the list, what the one gone to came to last (`windows/sessionlook.tsx`): asked for in this opening of the window. */
  readonly look: boolean;
}
const CLEAR = { query: '', filter: 'all', project: undefined, page: undefined } as const;
/** What is opened is kept between launches; what was looked for is not. */
export const view = live<View>({
  ...CLEAR,
  look: false,
  open: ((): Folds => {
    try {
      return (JSON.parse(localStorage.getItem(KEPT) ?? '{}') as { open?: Folds }).open ?? {};
    } catch {
      return {};
    }
  })(),
});
export const change = (what: Partial<View>): void => {
  view.set(what);
  if ('open' in what) localStorage.setItem(KEPT, JSON.stringify({ open: what.open }));
};
/** Goes to one place; the words looked for stay. */
export const goTo = (place: { readonly filter?: Filter; readonly project?: string | undefined }): void => change({ filter: place.filter ?? 'all', project: place.project, page: undefined });

/** After something was opened from it, what was looked for stands this long: the next one found is one press away. Closed otherwise, it begins anew. */
const STANDS_MS = 5 * 60_000;
let stands = 0;
export const begin = (): void => {
  if (Date.now() > stands) view.set({ ...CLEAR, look: false });
  stands = 0;
};
export const end = (): void => {
  if (Date.now() > stands) view.set({ ...CLEAR, look: false });
};
export const clear = (): void => change(CLEAR);
/** The window gives way to what is opened from it. */
export function leave(): void {
  stands = Date.now() + STANDS_MS;
  actions.closePanel();
}

/** Where there is no room for both, the glance stands in the place of the list: put away for what is asked of the list. Whether it was. */
export function uncover(): boolean {
  const covered = view.get().look && document.querySelector('.is-sessions .ses-list')?.checkVisibility({ visibilityProperty: true }) === false;
  if (covered) change({ look: false });
  return covered;
}
export const field = (): HTMLInputElement | null => document.querySelector<HTMLInputElement>('.is-sessions .ses-find input');
const isOpen = (): boolean => getState().panels[getState().active]?.tool === 'sessions';
export function toField(): void {
  field()?.focus();
  field()?.select();
}
/** Opens the window, with words to look for, at the sessions of one project, or at what can be brought in (`page: {}`). */
export function openSessions(at: { readonly query?: string; readonly project?: string; readonly page?: View['page'] } = {}): void {
  const covered = uncover();
  change({ ...CLEAR, ...at });
  stands = Date.now() + STANDS_MS;
  if (!isOpen()) toggleSmallWindow('sessions');
  // Out of sight until the list is drawn again.
  else if (covered) requestAnimationFrame(toField);
  else toField();
}
/** ⌘K / Ctrl+K: the window with its field ready; pressed there, it closes. */
export function sessionsKey(): void {
  const there = isOpen();
  if (there && document.activeElement === field()) return closeSmallWindow();
  // What other apps have is a page without the field, and may be what was left standing.
  if (view.get().page !== undefined) change({ page: undefined });
  uncover();
  if (there) requestAnimationFrame(toField);
  else toggleSmallWindow('sessions');
}
