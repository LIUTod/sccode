/**
 * A window that has the page to itself (`dock.ts`, `fillsPage`). Its tabs stand beside its name; the tools, the
 * conversation and the input are behind it as they were, out of sight. At its foot one line, always as high, says what
 * the agent does and holds the keys of the window. The input comes over it when it is asked for, and when something in
 * it waits for the person (`styles/enlarged.css`).
 */

import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react';
import { createPortal, flushSync } from 'react-dom';

import { t } from './i18n.ts';
import { focusInput } from './inputs.ts';
import { live } from './live.ts';
import { morph } from './motion.ts';
import { actions, useStore } from './store.ts';
import { SessionLine } from './turnline.tsx';

/** What was asked for and stands over the window now: one at a time. */
export const over = live<{ readonly shown?: 'input' | 'steps' | undefined }>({});
const nothing = (): void => over.set({ shown: undefined });
/** Escape: whether there was something to put away. */
export function putAway(): boolean {
  if (over.get().shown === undefined) return false;
  nothing();
  return true;
}
/** The input over the window, with the keys in it. */
export function showInput(): void {
  flushSync(() => over.set({ shown: 'input' }));
  focusInput();
}

/** What the agent did, over the window (`windows/browser.tsx`). */
export const toggleSteps = (): void => over.set(({ shown }) => ({ shown: shown === 'steps' ? undefined : 'steps' }));

/** Where in the window's head its tabs go: null until that is there, undefined while the window does not have the page to itself. */
export const HeadRow = createContext<HTMLElement | null | undefined>(undefined);
export const useFills = (): boolean => useContext(HeadRow) !== undefined;

/** The tabs of a window that holds many: over what it shows, or in its head. */
export function Tabs({ children }: { readonly children: ReactNode }) {
  const head = useContext(HeadRow);
  if (head === undefined) return <div className="ttabs">{children}</div>;
  // The room they leave is the head's, where a double click makes the window small.
  return head === null ? null : createPortal(<div className="ttabs in-head" onDoubleClick={(event) => event.target === event.currentTarget && morph(() => actions.toggleFull())}>{children}</div>, head);
}

interface Foot {
  readonly session: string;
  /** What a press on the agent's line does. */
  readonly onLine: () => void;
  /** What has to be said now, in the place of the agent's line. */
  readonly instead?: ReactNode;
  /** What is said while no turn is under way. */
  readonly rest?: ReactNode;
  /** What is known of what is shown, beside the line. */
  readonly children?: ReactNode;
  /** The window's own keys, before and after the one for the input. */
  readonly first?: ReactNode;
  readonly last?: ReactNode;
}
/** The line at the foot. */
export function LineFoot({ session, onLine, instead, rest, children, first, last }: Foot) {
  const input = over.use((now) => now.shown === 'input');
  const said = useStore((state) => state.sessions[session]?.spoken.length ?? 0);
  const before = useRef(said);
  // Sent, the words are the conversation's: what the window shows is whole again.
  useEffect(() => {
    if (said > before.current && over.get().shown === 'input') nothing();
    before.current = said;
  }, [said]);
  useEffect(() => nothing, []);
  return (
    <div className="line-foot">
      {instead ?? (
        <>
          <div className="line-said">
            <SessionLine session={session} onPress={onLine} />
          </div>
          <div className="line-rest">{rest}</div>
        </>
      )}
      {children}
      <div className="line-keys">
        {first}
        <button type="button" className="btn quiet small" data-act="say" aria-pressed={input} onClick={() => (input ? nothing() : showInput())}>
          {t('发送指令')}
        </button>
        {last}
      </div>
    </div>
  );
}
