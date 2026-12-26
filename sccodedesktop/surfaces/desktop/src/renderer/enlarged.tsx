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

/** What was asked for and stands over the window now. */
export const over = live<{ readonly shown?: 'input' | undefined }>({});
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

/** The line at the foot. `onLine`: what a press on the agent's line does. */
export function LineFoot({ session, onLine, children }: { readonly session: string; readonly onLine: () => void; readonly children?: ReactNode }) {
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
      <div className="line-said">
        <SessionLine session={session} onPress={onLine} />
      </div>
      {children}
      <div className="line-keys">
        <button type="button" className="btn quiet small" data-act="say" aria-pressed={input} onClick={() => (input ? nothing() : showInput())}>
          {t('发送指令')}
        </button>
      </div>
    </div>
  );
}
