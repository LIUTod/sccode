/**
 * Learning by itself: its switches, and what of the person's never goes to the web from it.
 */

import { readSettings, type Home } from '@sccode/home/store';

import { hidingOf, MARK } from './private.ts';

/**
 * Tokens it may spend in a day of the person's, without a number of theirs. A turn of work takes some twenty to sixty
 * thousand; a way tried on two earlier tasks, each done twice without it and twice with it, is eight of them. So this
 * is one way looked into and tried, a day. A first number: what a redo really takes is still to be measured.
 */
export const DAY_TOKENS = 400_000;

export interface LearningSettings {
  /** It begins by itself. */
  readonly on: boolean;
  /** It may look at pages of the web. */
  readonly web: boolean;
  readonly cap: number;
}

/** The switches as they stand. While the settings cannot be read, nothing is begun: the person may have turned it off. */
export function learningSettings(home: Home): LearningSettings {
  try {
    const { learning } = readSettings(home);
    return { on: learning?.on !== false, web: learning?.web === true, cap: learning?.cap ?? DAY_TOKENS };
  } catch {
    return { on: false, web: false, cap: DAY_TOKENS };
  }
}

/** An address of mail; not the one repositories are fetched from (`git@…`), nor a package with its version. */
const MAIL = /(?<![\w.+-])(?!git@)[\w.+-]{1,64}@(?!\d+\.\d)(?:[\w-]{1,63}\.){1,8}[A-Za-z]{2,24}(?![\w-])/i;
/** As it reads once an address is taken apart; what is no code of a character stays. */
const plain = (text: string): string =>
  text.replace(/(?:%[\dA-Fa-f]{2})+/g, (codes) => {
    try {
      return decodeURIComponent(codes);
    } catch {
      return codes;
    }
  });
/** Whether a folder's path says whose or what it is: `/root` and `/app` are the same on many computers. */
const says = (folder: string): boolean => {
  const [first, ...rest] = folder.split(/[\\/]+/).filter((part) => part !== '');
  return first !== undefined && rest.length > 0;
};

/**
 * What of the person's stands in a text that is to go to the web, each kind in words: told by its form, as an export
 * tells it (`private.ts`). The name of a project or of an account is a word like any other and is not told; what is
 * the project's code is not either. `folders`: the project's and the person's.
 */
export function privateIn(text: string, { folders, keys }: { readonly folders: readonly string[]; readonly keys: readonly string[] }): string[] {
  // Without a folder of theirs a name is marked only where it is that of someone's folder.
  const hidden = hidingOf({ keys })(text);
  const read = plain(text);
  const path = hidden.includes(MARK.name) || folders.filter(says).some((folder) => ((hide) => [text, read].some((one) => hide(one).includes(MARK.folder)))(hidingOf({ folder })));
  return [
    ...(path ? ["a path of the project or of a person's folder"] : []),
    ...(MAIL.test(read) ? ['an email address'] : []),
    ...(hidden.includes(MARK.key) ? ['a key or a password'] : []),
    ...(hidden.includes(MARK.link) ? ['a link that signs someone in'] : []),
  ];
}
