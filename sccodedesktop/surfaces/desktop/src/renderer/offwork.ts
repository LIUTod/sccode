/** The work itself (`offpage.ts` says when and where it is done). */

import { lineDiff } from '@sccode/session/linediff';

import { colouredLines } from './colour.ts';
import { fileOfDrawn, lighter, wallpaperOf } from './drawing.ts';
import type { OffKind, OffWork } from './offpage.ts';

type Given<K extends OffKind> = OffWork[K]['given'] | Promise<OffWork[K]['given']>;

const WORK: { readonly [K in OffKind]: (ask: OffWork[K]['ask']) => Given<K> } = {
  colour: ({ text, language }) => colouredLines(text, language)?.join('\n'),
  diff: ({ before, after }) => lineDiff(before, after),
  wallpaper: ({ picture }) => wallpaperOf(picture),
  drawn: ({ drawn, type }) => fileOfDrawn(drawn, type),
  lighter: ({ picture, size, heaviest }) => lighter(picture, size, heaviest),
};

export const answer = <K extends OffKind>(kind: K, ask: OffWork[K]['ask']): Given<K> => WORK[kind](ask);
