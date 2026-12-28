/**
 * Where the settings are open at (设置): the section in front, what is searched for, and the row to point out when
 * something elsewhere leads to it. The section is remembered between launches; `openSettings` is the way in from
 * anywhere in the window.
 */

import type { ReactNode } from 'react';

import { live } from '../live.ts';
import { morph } from '../motion.ts';
import { actions, getState } from '../store.ts';

export type SectionId = 'general' | 'look' | 'models' | 'permissions' | 'memory' | 'data' | 'about';
/** Pages of their own, each opened from a line of its section. */
export type PageId = SectionId | 'keys' | 'computer' | 'connect';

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
  /** Something is looked for through all of them: no section is in front while it is. */
  readonly finding: boolean;
  readonly query: string;
  /** The row to bring into view and point out, once. */
  readonly row?: string | undefined;
  /** Within the page in front: another one, by its own name, and the way back (`back` says where to); `side`: beside its name. */
  readonly inside?: { readonly name: string; readonly back: string; readonly run: () => void; readonly side?: ReactNode } | undefined;
}
export const nav = live<Nav>({ section: SECTIONS.includes(kept) ? (kept as SectionId) : 'general', finding: false, query: '' });

export function goTo(section: PageId, row?: string): void {
  nav.set({ section, finding: false, query: '', row, inside: undefined });
  if (!SECTIONS.includes(section)) return;
  try {
    localStorage.setItem(KEPT, section);
  } catch {
    // Not remembered: the settings open at the first section next time.
  }
}

/** Looks for these words through all sections; none, and the section left for it is in front again. */
export const find = (query: string): void => nav.set({ finding: query !== '', query });

/** Opens the settings, at a section and a row of it when they are given; open already, they go there. */
export function openSettings(section?: PageId, row?: string): void {
  if (section !== undefined) goTo(section, row);
  if (getState().panels[getState().active]?.tool !== 'settings') morph(() => actions.togglePanel('settings'), 'settings');
}

/** The first model, or one more: the services to choose from, in sight. */
export const openConnect = (): void => openSettings(getState().settings?.problem === undefined ? 'connect' : 'models');
