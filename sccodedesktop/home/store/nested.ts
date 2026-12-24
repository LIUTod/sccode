/**
 * Repositories inside a folder that `git add` is asked to keep. Git looks into each one it knows by running itself
 * there, under that repository's own settings, and those may name programs (`filter.<name>.clean`): whoever may write
 * in the folder would have them run by whoever keeps it. Nothing of such a repository is kept but which commit it is
 * at, so `add` is told to pass by them.
 */

import { existsSync } from 'node:fs';
import { join } from 'node:path';

/** What git is asked for them: every file it knows, with its kind. */
export const STAGED: readonly string[] = ['ls-files', '--stage', '-z'];
/** The repositories in what `STAGED` printed. */
export const linksIn = (printed: string): string[] => printed.split('\0').flatMap((entry) => (entry.startsWith('160000 ') ? [entry.slice(entry.indexOf('\t') + 1)] : []));
/** Those still there: one that became plain files is not among them. */
export const nestedOf = (folder: string, links: Iterable<string>): string[] => [...links].filter((path) => existsSync(join(folder, path, '.git')));
/** For the end of an `add`'s paths. */
export const passingBy = (nested: readonly string[]): string[] => nested.map((path) => `:(exclude,literal)${path}`);
