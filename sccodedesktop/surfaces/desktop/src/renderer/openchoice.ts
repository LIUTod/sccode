/** Which of the person's editors a press opens a file in (`openers.ts`). */

export interface Opener {
  readonly id: string;
  readonly name: string;
  readonly kind: 'editor' | 'terminal';
  /** Takes files only. */
  readonly files?: true;
}
export interface FileAt {
  readonly project: string;
  /** Within the project, with `/`; empty: the project's own folder. */
  readonly path: string;
  readonly line?: number | undefined;
}

/** Those that take a folder as well as a file. */
export const forFolders = (all: readonly Opener[]): readonly Opener[] => all.filter((one) => one.files !== true);

/** The editor a press opens: the one last chosen, else the first there is; none when the system's own was chosen or there is none. */
export const favourite = (all: readonly Opener[], chosen: string): Opener | undefined => (chosen === 'system' ? undefined : ((editors) => editors.find((one) => one.id === chosen) ?? editors[0])(all.filter((one) => one.kind === 'editor')));
