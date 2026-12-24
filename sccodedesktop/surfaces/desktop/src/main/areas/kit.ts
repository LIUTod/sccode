/** What each area of the main process is given: the window as it is now, and how it asks and tells its page. */

import type { BrowserWindow } from 'electron';

export interface MainKit {
  readonly window: () => BrowserWindow | undefined;
  /** The window's settings as the page last gave them (language, theme). */
  readonly prefs: () => Readonly<Record<string, unknown>>;
  /** The home whose service this window reaches, and the service as a program and its arguments (`platform/programs.ts`). */
  readonly home: string;
  readonly service: readonly string[];
  /** The self-test's folder, while it runs: no dialogs then, no one is there to answer them. */
  readonly selftest: string | undefined;
  /** Answers the page's `bridge.call('<area>.<what>', …)`. */
  answer(name: string, how: (...args: unknown[]) => unknown): void;
  /** Tells the page (`bridge.on`). */
  tell(name: string, value: unknown): void;
  /** Brings the window to the front, made again if it is gone. */
  show(): void;
  /** Makes the window again in place of the one open: for a frame the system only gives a new one. */
  reopen(): void;
  /** Lets go of the service, and does not reach for it again: this process is about to leave. */
  letGo(): void;
}
