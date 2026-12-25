/** The tabs' keys, and the rail's, as this system writes them: in the list of keys (`settings/input.tsx`) and beside what does the same. */

export interface TabKeys {
  readonly new: string;
  readonly close: string;
  readonly reopen: string;
  readonly back: string;
  readonly forth: string;
}
export const tabKeys = (platform: string): TabKeys =>
  platform === 'darwin' ? { new: '⌘T', close: '⌘W', reopen: '⌘⇧T', back: '⌃Tab', forth: '⌃⇧Tab' } : { new: 'Ctrl+T', close: 'Ctrl+W', reopen: 'Ctrl+Shift+T', back: 'Ctrl+Tab', forth: 'Ctrl+Shift+Tab' };

/** Control and Tab, the same on every system: ⌘Tab and Alt+Tab are the systems' own. */
export const isSwitch = (event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey'>): boolean => event.key === 'Tab' && event.ctrlKey && !event.metaKey && !event.altKey;
export const isReopen = (event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>, platform: string): boolean =>
  event.key.toLowerCase() === 't' && event.shiftKey && !event.altKey && (platform === 'darwin' ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey);

export interface RailKey {
  readonly shown: string;
  /** As `aria-keyshortcuts` has it. */
  readonly said: string;
}
/** The keys of the rail's buttons, those that have one: the workbench is the first of the pages ⌘1…9 go to. */
export const railKeys = (platform: string): { readonly bench: RailKey; readonly sessions: RailKey; readonly settings: RailKey } => {
  const key = (name: string): RailKey => (platform === 'darwin' ? { shown: `⌘${name}`, said: `Meta+${name}` } : { shown: `Ctrl+${name}`, said: `Control+${name}` });
  return { bench: key('1'), sessions: key('K'), settings: key(',') };
};
