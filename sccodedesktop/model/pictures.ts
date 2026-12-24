/**
 * Which pictures of a conversation go with a question, and what is said in place of those that do not.
 * Every picture in the record would go with every question: with one the service refuses among them, or one too
 * many, no later question would be answered.
 *
 * Not sent: to a model that takes none; one the service refused; one too large, in no format the services take, or gone
 * from the disk; and all but the newest. The newest are counted so that the same ones go with question after question:
 * the start of the request stays as it was, and a service's cache holds, until the next step of them is left out.
 */

import { closeSync, openSync, readFileSync, readSync, statSync } from 'node:fs';
import { basename } from 'node:path';

import type { Message, Part, Unseen } from '@sccode/home/format';

import { APIStatusError, isContextOverflowStatusError, isRequestTooLargeError } from './wire/errors.ts';
import type { ContentPart } from './wire/message.ts';

/** How many go with one question, unless its service says fewer. */
export const MOST_PICTURES = 20;
/** What they may weigh together: as base64 a third more, and the strictest protocol takes 20 MB in a request. */
export const MOST_BYTES = 14 * 1024 * 1024;
/** What one may weigh: the strictest service takes 5 MB of base64. */
export const PICTURE_BYTES = 3_750_000;

type Picture = Extract<Part, { type: 'image' }>;
type Why = Unseen['why'] | 'older';

/** A question's pictures: which go, and what stands for the others. */
export interface Prepared {
  readonly sent: readonly Picture[];
  /** Those that do not go, each with why; the older ones, left out for the newest, are not named. */
  readonly unseen: readonly Unseen[];
  contentOf(picture: Picture): ContentPart;
  /** Left out only to see whether the service answers without them, and what it said with them. */
  readonly trial?: { readonly without: readonly Picture[]; readonly said: string; readonly about: boolean };
}

/** What is known of how one connection takes pictures: what its settings say, and what its service answered since. */
export interface Sight {
  /** Undefined: not known. */
  takes(): boolean | undefined;
  prepare(messages: readonly Message[]): Prepared;
  /** After a refusal that may be about the pictures: the same question with fewer of them; undefined when it is not, or there are none left to leave out. */
  lesser(messages: readonly Message[], prepared: Prepared, error: unknown, said: string): Prepared | undefined;
  /** The service took these. */
  took(prepared: Prepared): void;
}

const FORMATS: readonly (readonly [mime: string, is: (start: Buffer) => boolean])[] = [
  ['image/png', (b) => b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))],
  ['image/jpeg', (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ['image/gif', (b) => b.toString('latin1', 0, 4) === 'GIF8'],
  ['image/webp', (b) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP'],
];

/** An address, sent as it is. Two letters at least: one before a colon is a drive. */
const isAddress = (path: string): boolean => /^[a-z][a-z\d+.-]+:/i.test(path);

/** What it weighs and is, by its first bytes: the ending of a name may say another format, and a service refuses that. */
function lookedAt(path: string): { readonly bytes: number; readonly mime: string } | 'gone' | 'format' {
  try {
    const bytes = statSync(path).size;
    const start = Buffer.alloc(12);
    const file = openSync(path, 'r');
    try {
      readSync(file, start, 0, 12, 0);
    } finally {
      closeSync(file);
    }
    const mime = FORMATS.find(([, is]) => is(start))?.[0];
    return mime === undefined ? 'format' : { bytes, mime };
  } catch {
    return 'gone';
  }
}

/** The first of them that goes: past the most, down to half of it, so the next several change nothing before them. What came with the same words as the newest stays while it fits. */
export function firstSent(pictures: readonly { readonly message: number; readonly bytes: number }[], most: number, mostBytes: number): number {
  let from = 0;
  let count = 0;
  let weight = 0;
  for (const [at, { message, bytes }] of pictures.entries()) {
    count += 1;
    weight += bytes;
    if (count <= most && weight <= mostBytes) continue;
    while (from < at && (count > most || weight > mostBytes || ((count > most / 2 || weight > mostBytes / 2) && pictures[from]!.message !== message))) {
      count -= 1;
      weight -= pictures[from]!.bytes;
      from += 1;
    }
  }
  return from;
}

const ABOUT = /image|picture|vision|visual|multi-?modal|pixels?\b|图片|图像|视觉|多模态/i;
/** The model takes none, rather than something being wrong with these. */
const NONE = /not support|unsupported|does ?n[o']t (?:accept|take|have)|only support|text[- ]only|unknown variant|no endpoints|cannot (?:read|process|accept|see)|not (?:a )?(?:vision|multi-?modal)|不支持|不具备|仅支持文本/i;
const TOO_MANY = /too many (?:images|pictures|media|parts)|(?:number|count) of (?:images|pictures)|image count|图片(?:数量|数|过多)|张数/i;
const LIMIT = [/too many images[^0-9]*\d+\s*>\s*(\d+)/i, /(?:at most|maximum(?: of)?|max(?:imum)?|up to|limit(?: of| is)?|最多)\s*(\d+)\s*(?:images?|pictures?|张)/i];

/** Whether a refusal may be the pictures' doing: it says so, or it is a refusal of the request with pictures the service has not taken before. */
function mayBeAbout(error: unknown, words: string, unproven: boolean): boolean {
  // Told inside a stream already open, it has no status.
  if (!(error instanceof APIStatusError)) return ABOUT.test(words);
  if ([401, 402, 403, 407, 408, 429].includes(error.statusCode)) return false;
  if (ABOUT.test(words)) return true;
  return unproven && [400, 415, 422].includes(error.statusCode) && !isContextOverflowStatusError(error.statusCode, error.message);
}

const weightOf = (look: ReturnType<typeof lookedAt>): number => (typeof look === 'string' ? 0 : look.bytes);
const megabytes = (bytes: number): string => `${(bytes / 1_000_000).toFixed(1)} MB`;

export function openSight(says?: boolean): Sight {
  /** The service takes none, in its words or by having refused several and taken none. */
  let none = false;
  let strikes = 0;
  let most = MOST_PICTURES;
  let mostBytes = MOST_BYTES;
  /** By path: what is kept is named by its contents. */
  const taken = new Set<string>();
  const refused = new Map<string, string>();
  const looks = new Map<string, { readonly bytes: number; readonly mime: string } | 'format'>();
  const look = (path: string): ReturnType<typeof lookedAt> => {
    if (isAddress(path)) return { bytes: 0, mime: '' };
    const had = looks.get(path);
    if (had !== undefined) return had;
    const now = lookedAt(path);
    if (now !== 'gone') looks.set(path, now);
    return now;
  };

  const prepare = (messages: readonly Message[], trial?: Prepared['trial']): Prepared => {
    const pictures = messages.flatMap((message, at) => message.parts.flatMap((part) => (part.type === 'image' ? [{ part, message: at }] : [])));
    const why = new Map<Picture, Why>();
    const going: { readonly part: Picture; readonly message: number; readonly bytes: number }[] = [];
    for (const { part, message } of pictures) {
      const its = look(part.path);
      if (none || says === false) why.set(part, 'model');
      else if (refused.has(part.path) || trial?.without.some((one) => one.path === part.path) === true) why.set(part, 'refused');
      else if (typeof its === 'string') why.set(part, its);
      else if (its.bytes > PICTURE_BYTES) why.set(part, 'large');
      else going.push({ part, message, bytes: its.bytes });
    }
    const from = firstSent(going, most, mostBytes);
    for (const { part } of going.slice(0, from)) why.set(part, 'older');
    const words = (part: Picture, not: Why): string => {
      const its = look(part.path);
      switch (not) {
        case 'model':
          return 'this model takes no pictures';
        case 'refused':
          return `the model service refused it (${(refused.get(part.path) ?? trial?.said ?? '').slice(0, 200)})`;
        case 'large':
          return `${typeof its === 'string' ? '' : `${megabytes(its.bytes)}; `}the model services take at most ${megabytes(PICTURE_BYTES)}`;
        case 'gone':
          return 'the file is not there any more';
        case 'format':
          return 'it is not a PNG, JPEG, GIF or WebP file';
        case 'older':
          return 'only the newest pictures of the conversation go with a question';
      }
    };
    const standsFor = (part: Picture, not: Why): string => `(picture "${part.name ?? basename(part.path)}": ${part.path}; not sent: ${words(part, not)})`;
    const named = new Map<string, Unseen>();
    for (const { part } of pictures) {
      const not = why.get(part);
      if (not !== undefined && not !== 'older') named.set(part.path, { path: part.path, why: not });
    }
    return {
      sent: going.slice(from).map(({ part }) => part),
      unseen: [...named.values()],
      ...(trial === undefined ? {} : { trial }),
      contentOf(part) {
        const not = why.get(part);
        if (not !== undefined) return { type: 'text', text: standsFor(part, not) };
        if (isAddress(part.path)) return { type: 'image_url', imageUrl: { url: part.path } };
        const its = look(part.path);
        try {
          return { type: 'image_url', imageUrl: { url: `data:${typeof its === 'string' ? '' : its.mime};base64,${readFileSync(part.path).toString('base64')}` } };
        } catch {
          looks.delete(part.path);
          return { type: 'text', text: standsFor(part, 'gone') };
        }
      },
    };
  };

  return {
    takes: () => (none ? false : (says ?? (taken.size > 0 ? true : undefined))),
    prepare: (messages) => prepare(messages),
    lesser(messages, prepared, error, said) {
      const { sent } = prepared;
      if (sent.length === 0) return undefined;
      const words = error instanceof Error ? `${error.message} ${said}` : said;
      const unproven = sent.filter((one) => !taken.has(one.path));
      const heavy = isRequestTooLargeError(error);
      if (!heavy && !mayBeAbout(error, words, unproven.length > 0)) return undefined;
      const limit = LIMIT.map((one) => Number(one.exec(words)?.[1] ?? Number.NaN)).find((n) => Number.isInteger(n) && n > 0 && n < sent.length);
      if (limit !== undefined || (!heavy && sent.length > 1 && TOO_MANY.test(words))) most = limit ?? sent.length - 1;
      else if (heavy) mostBytes = Math.floor(sent.reduce((sum, one) => sum + weightOf(look(one.path)), 0) / 2);
      const fewer = prepare(messages, prepared.trial);
      if (fewer.sent.length < sent.length) return fewer;
      // Those it has not taken before; when it has taken all of them, or refuses the others too, all.
      const tried = prepared.trial?.without ?? [];
      const without = unproven.length > 0 && tried.length === 0 ? unproven : sent;
      return prepare(messages, { without: [...tried, ...without], said: prepared.trial?.said ?? said, about: prepared.trial?.about ?? ABOUT.test(words) });
    },
    took({ sent, trial }) {
      for (const { path } of sent) taken.add(path);
      if (trial === undefined) return;
      for (const { path } of trial.without) refused.set(path, trial.said);
      if (taken.size > 0) return;
      strikes += 1;
      none = strikes > 1 || (trial.about && NONE.test(trial.said));
    },
  };
}

