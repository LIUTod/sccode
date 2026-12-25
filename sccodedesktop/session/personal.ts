/**
 * The person's own instructions for every agent (`~/.agents/AGENTS.md`), for a face to show and change. How a session is
 * told them is `prompt.ts`'s (`instructionsFor`); here is the file as it is. Other programs read and write it as well:
 * it is written only over what the person had in front of them, as a file of a project is (`byhand.ts`).
 */

import { lstatSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { hashOf, identities, placesFor, readable, readRegular, real } from '@sccode/hands';

import { editing, type Edit, type Edited } from './byhand.ts';
import { SIDE_BYTES, sideOf, type FileSide } from './fileside.ts';
import { INSTRUCTIONS_CHARACTERS } from './prompt.ts';
import { editable } from './textbytes.ts';

export interface Personal {
  readonly path: string;
  /** What is in it; none: there is no such file. */
  readonly file?: FileSide & {
    /** Which contents these are, for text whose bytes would all come back when it is written again: it can be changed here. */
    readonly hash?: string;
  };
  /** Why it cannot be read. */
  readonly problem?: string;
  /** More characters than this are not told, all files of instructions together. */
  readonly most: number;
}

const placeOf = (user: string): string => join(user, '.agents', 'AGENTS.md');

/** The file by its real place, which a link of the person's may lead anywhere to, and what is kept shut. */
function whereOf(home: string, user: string) {
  const path = real(placeOf(user));
  const folder = dirname(path);
  return { path, folder, places: placesFor({ project: folder, home, user }) };
}

export function personalOf(home: string, user: string): Personal {
  const about = { path: placeOf(user), most: INSTRUCTIONS_CHARACTERS };
  try {
    const { path, places } = whereOf(home, user);
    if (!readable(path, places)) return { ...about, problem: 'it is kept out of reach' };
    const there = lstatSync(path, { throwIfNoEntry: false });
    if (there?.isFile() === true && there.size > SIDE_BYTES) return { ...about, file: { bytes: there.size, big: true } };
    const opened = readRegular(path, identities(places.unreadable), SIDE_BYTES);
    if (opened.kind === 'missing') return about;
    if (opened.kind === 'refused') return { ...about, problem: opened.why };
    const side = sideOf(opened.bytes, path);
    return { ...about, file: { ...side, ...(side.text !== undefined && editable(opened.bytes) ? { hash: hashOf(opened.bytes) } : {}) } };
  } catch (error) {
    return { ...about, problem: (error as Error).message };
  }
}

/** Its words as the person has them now, over the contents they were changed from (`Edit`): written, made with its folder when there is none; or why not. */
export async function savePersonal(home: string, user: string, { text, was }: Omit<Edit, 'path'>): Promise<Edited> {
  try {
    const { path, folder, places } = whereOf(home, user);
    return (await editing({ project: folder, folders: [], places }, { path, text, ...(was === undefined ? {} : { was }) })).edited;
  } catch (error) {
    return { why: 'refused', said: (error as Error).message };
  }
}
