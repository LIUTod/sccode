/**
 * Where the settings are open at (设置): the section in front, what is searched for, and the row to point out when
 * something elsewhere leads to it. The section is remembered between launches; `openSettings` is the way in from
 * anywhere in the window.
 */

import { live } from '../live.ts';
import { morph } from '../motion.ts';
import { actions, getState } from '../store.ts';

export type SectionId = 'general' | 'look' | 'models' | 'permissions' | 'memory' | 'data' | 'about';
/** Pages of their own, each opened from a line of its section. */
export type PageId = SectionId | 'keys' | 'import' | 'computer';

const KEPT = 'sccode.settings';
const kept = (() => {
  try {
    return localStorage.getItem(KEPT) ?? '';
  } catch {
    return '';
  }
})();
const SECTIONS: readonly string[] = ['general', 'look', 'models', 'permissions', 'memory', 'data', 'about'] satisfies SectionId[];

export interface Nav {
  readonly section: PageId;
  /** The search is open, above the page; no section is chosen while it is. */
  readonly finding: boolean;
  readonly query: string;
  /** The row to bring into view and point out, once. */
  readonly row?: string | undefined;
}
export const nav = live<Nav>({ section: SECTIONS.includes(kept) ? (kept as SectionId) : 'general', finding: false, query: '' });

export function goTo(section: PageId, row?: string): void {
  nav.set({ section, finding: false, query: '', row });
  if (!SECTIONS.includes(section)) return;
  try {
    localStorage.setItem(KEPT, section);
  } catch {
    // Not remembered: the settings open at the first section next time.
  }
}

/** Opens the search, or closes it: the section left for it is in front again. */
export const find = (open: boolean): void => nav.set({ finding: open, query: '' });

/** Opens the settings, at a section and a row of it when they are given; open already, they go there. */
export function openSettings(section?: PageId, row?: string): void {
  if (section !== undefined) goTo(section, row);
  if (getState().panels[getState().active]?.tool !== 'settings') morph(() => actions.togglePanel('settings'), 'settings');
}

/** The first model, or one more: the services to choose from, in sight. */
export const openConnect = (): void => openSettings('models', 'connect');
