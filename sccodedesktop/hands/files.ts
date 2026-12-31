/**
 * `read`, `write`, `edit`. They exist for the person, not as the model's only way in: what a hand
 * changes, the person can see (before and after are kept) and take back (an undo puts the files back). Commands can
 * read and write files too; these are the ways that leave a trace.
 *
 * - `read` gives text with line numbers, a picture as a picture, a folder as its entries.
 * - `write` replaces an existing file only if this session has seen it as it is now, all of it: whether the person
 * changed it since is something only the program can know, and the person's work is a load-bearing wall.
 * - `edit` replaces text that appears exactly once (or everywhere, when asked); that is its own guard.
 *
 * What the model cannot see in what it reads, the program keeps for it: a file's `\r\n` line endings, its byte-order
 * mark, its permissions, the encoding it is written in (`encoding.ts`). The touching itself is `disk.ts`, or for a
 * project on a server `far/disk.ts`.
 */

import { readdirSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path';

import type { Change } from '@sccode/home/format';
import type { Hand, HandContext, HandResult } from '@sccode/kernel';

import { asThere, identities, oneAtATime, readRegular, writeReplacing, type Identity, type Opened } from './disk.ts';
import { FarError } from './far/sftp.ts';
import { bytesOf, sameAgain, textIn, type Written } from './encoding.ts';
import { toGate } from './gate.ts';
import { asWindows } from './gitbash.ts';
import { hashOf, keep, type Kept } from './keep.ts';
import type { Decision, Lock, Proposed } from './lock/lock.ts';
import { fromHome, real, writeVerdict } from './lock/places.ts';
import { firstOf } from './output.ts';

/** Where the files are. Every path but the one given to `at` is as `at` gave it back: this computer's, or one of it that stands for another machine's. */
export interface Disk {
  /** Where a path of the model's leads, links followed: what the lock judges and `Change` names. */
  at(path: string): string | Promise<string>;
  /** The same as the model knows it. */
  named(path: string): string;
  /** The names in a folder, those of folders with a `/`; `file` when it is none, undefined when nothing is there. */
  entries(path: string): readonly string[] | 'file' | undefined | Promise<readonly string[] | 'file' | undefined>;
  open(path: string, limit: number): Opened | Promise<Opened>;
  /** Puts `contents` in the place of what is there; why not, when it could not be done. */
  replace(path: string, contents: Buffer, old: { readonly mode: number } | undefined, decision: Decision): Promise<string | undefined>;
}

/** This computer's disk, for a session in `project`. */
export function ownDisk({ lock, project }: Pick<FilesSetup, 'lock' | 'project'>): Disk {
  /** The hidden files as they were when the session began, and as they are now: renaming them does not unhide them. */
  const hiddenAtStart = identities(lock.places.unreadable);
  const hidden = (): Identity[] => [...hiddenAtStart, ...identities(lock.places.unreadable)];
  return {
    at: (path) => real(asThere(resolve(project, asWindows(fromHome(path))))),
    named: (path) => path,
    entries(path) {
      try {
        if (!statSync(path).isDirectory()) return 'file';
      } catch {
        return undefined;
      }
      return readdirSync(path, { withFileTypes: true }).map((entry) => (entry.isDirectory() ? `${entry.name}/` : entry.name));
    },
    open: (path, limit) => readRegular(path, hidden(), limit),
    replace: (path, contents, old, decision) => writeReplacing(path, contents, { confinement: lock.confinement, within: decision.within ?? lock.places, ...(old === undefined ? {} : { mode: old.mode }) }),
  };
}

export interface FilesSetup {
  readonly lock: Lock;
  /** What relative paths are relative to. */
  readonly project: string;
  /** Where the files are; this computer's disk by default. */
  readonly disk?: Disk;
  /** The session's `files/`: earlier versions and pictures are kept here. */
  readonly files: string;
  /** Whether this whole text is in front of the model already: printed by a command, say. */
  readonly shown?: (text: string) => boolean;
}

export const READ_LINES = 2000;
/** Of the text itself, in UTF-8: bytes stand for tokens about the same in every language, characters do not. What is read stays in every request after it. */
export const READ_TEXT = 50 * 1024;
export const LINE_CHARACTERS = 2000;
/** Larger files are not loaded whole. */
export const READ_BYTES = 64 * 1024 * 1024;
const FOLDER_ENTRIES = 1000;
/** So many names like one that is not there are said. */
const NEAR = 5;
/** A name to tell it by: without its ending, capitals and signs. */
const stemOf = (name: string): string => name.replace(/\/$/, '').replace(/(?!^)\..*$/, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/**
 * The largest picture handed to the model: the smallest limit among the model services, 5 MB as base64, a third more
 * than the file. The model side sends no larger one (`model/pictures.ts`, the same number).
 */
export const PICTURE_BYTES = 3_750_000;

const PICTURES: readonly { readonly mime: string; readonly ext: string; readonly magic: (bytes: Uint8Array) => boolean }[] = [
  { mime: 'image/png', ext: '.png', magic: (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 },
  { mime: 'image/jpeg', ext: '.jpg', magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: 'image/gif', ext: '.gif', magic: (b) => b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38 },
  { mime: 'image/webp', ext: '.webp', magic: (b) => String.fromCharCode(...b.subarray(0, 4)) === 'RIFF' && String.fromCharCode(...b.subarray(8, 12)) === 'WEBP' },
];

/** Numbered lines, as `cat -n` writes them. */
const numbered = (lines: readonly string[], first: number): string => lines.map((line, i) => `${String(first + i).padStart(6)}\t${line}`).join('\n');
const linesOf = (text: string): string[] => {
  const lines = text.split(/\r?\n/);
  if (lines.at(-1) === '') lines.pop();
  return lines;
};
const lineAt = (text: string, index: number): number => text.slice(0, index).split('\n').length;
const lineCount = (text: string): string => {
  const n = linesOf(text).length;
  return `${String(n)} line${n === 1 ? '' : 's'}`;
};

const BOM = '\ufeff';

/** A file's text, what it is written in, and whether most of its lines end with \r\n: the last two the model does not see. */
interface Text extends Written {
  readonly text: string;
  readonly crlf: boolean;
}
function decode(bytes: Uint8Array): Text | undefined {
  const read = textIn(bytes);
  return read === undefined ? undefined : { ...read, crlf: (read.text.match(/\r\n/g)?.length ?? 0) > (read.text.match(/(?<!\r)\n/g)?.length ?? 0) };
}
/** The text as the bytes of a file written as `written`, or why it cannot be. */
function encode(text: string, written: Written, path: string): Buffer | string {
  const bytes = bytesOf(text, written);
  return Buffer.isBuffer(bytes) ? bytes : `${path} is written in ${named(written)}, which has no ${bytes.cannot}`;
}
const named = (written: Written): string => written.encoding.toUpperCase();
const UTF8: Written = { encoding: 'utf-8', bom: false };

/** The largest text shown to the person who is asked about a change: past it, only the file is named. */
const PROPOSED_BYTES = 2 * 1024 * 1024;

/** How many of the places a text is in are named: a bracket is in a long file thousands of times. */
const PLACES_NAMED = 20;

/** What an edit makes of a text, and where; or why it cannot be made. */
function edited(decoded: Text, path: string, args: { readonly old_string: string; readonly new_string: string; readonly replace_all?: unknown }): { readonly next: string; readonly at: number; readonly count: number; readonly replacement: string } | string {
  const text = decoded.text;
  // The model reads lines without their endings, so the text is looked for without them. What is not replaced keeps its
  // own; what is put in takes that of the line it begins on, or, on a last line without one, of the line before.
  const flat = text.replace(/\r\n/g, '\n');
  const plain = (part: string): string => part.replace(/\r\n/g, '\n');
  /** Where each \r\n ends in the text looked through. */
  const returns = [...text.matchAll(/\r\n/g)].map(({ index }, before) => index - before);
  const returned = new Set(returns);
  const endingAt = (index: number): string | undefined => {
    const next = flat.indexOf('\n', index);
    const line = next === -1 ? flat.lastIndexOf('\n') : next;
    return line === -1 ? undefined : returned.has(line) ? '\r\n' : '\n';
  };
  const target = plain(args.old_string);
  if (target === plain(args.new_string)) return 'Not changed: old_string and new_string differ only in line endings, and those of a file are kept.';
  const found: number[] = [];
  for (let i = flat.indexOf(target); i !== -1; i = flat.indexOf(target, i + target.length)) found.push(i);
  if (found.length === 0) return `Not changed: old_string is not in ${path}.${nearly(text, args.old_string)}`;
  if (found.length > 1 && args.replace_all !== true) {
    return `Not changed: old_string appears ${String(found.length)} times in ${path} (lines ${found.slice(0, PLACES_NAMED).map((i) => String(lineAt(flat, i))).join(', ')}${found.length > PLACES_NAMED ? ', …' : ''}).`;
  }
  const places = args.replace_all === true ? found : found.slice(0, 1);
  const put = places.map((i) => ((ending) => (ending === undefined ? args.new_string : plain(args.new_string).replace(/\n/g, ending)))(endingAt(i)));
  let next = '';
  let from = 0;
  let at = 0;
  let passed = 0;
  /** The same place in the text as it is: one more for each \r before it. */
  const own = (index: number): number => {
    while (passed < returns.length && returns[passed]! < index) passed += 1;
    return index + passed;
  };
  for (const [n, i] of places.entries()) {
    next += text.slice(from, own(i));
    if (n === 0) at = next.length;
    next += put[n]!;
    from = own(i + target.length);
  }
  return { next: next + text.slice(from), at, count: places.length, replacement: put[0]! };
}

/** An edit's file as it will be: its text, and its bytes, those of what is not changed as they were; or why not. */
function remade(bytes: Buffer, path: string, args: Parameters<typeof edited>[2]): { readonly was: Text; readonly made: Exclude<ReturnType<typeof edited>, string>; readonly contents: Buffer } | string {
  const was = decode(bytes);
  if (was === undefined) return `Not changed: ${path} is not text in an encoding known here.`;
  const made = edited(was, path, args);
  if (typeof made === 'string') return made;
  if (!sameAgain(bytes, was)) return `Not changed: ${path} is written in ${named(was)}, and writing it again would change other bytes of it too.`;
  const contents = encode(made.next, was, path);
  return typeof contents === 'string' ? `Not changed: ${contents}.` : { was, made, contents };
}

/** Lines from one to another, both counted. */
type Lines = readonly [number, number];

/** The same lines, in order, those that touch as one. */
function together(all: readonly Lines[]): Lines[] {
  const out: Lines[] = [];
  for (const [from, to] of [...all].sort((a, b) => a[0] - b[0])) {
    const last = out.at(-1);
    if (last !== undefined && from <= last[1] + 1) out[out.length - 1] = [last[0], Math.max(last[1], to)];
    else out.push([from, to]);
  }
  return out;
}

/**
 * `forget`: what was read so far is no longer in front of the model (set aside with a handoff, or undone). A file is
 * replaced whole only once it was read again, or where its text still is (`shown`).
 */
export function fileHands(setup: FilesSetup): { read: Hand; write: Hand; edit: Hand; forget(): void } {
  /** What this session last saw of each file it read or wrote: the content's hash, and which lines, when not all. */
  const seen = new Map<string, { readonly hash: string; readonly lines?: readonly Lines[] }>();
  /** Those it saw before `forget`. */
  const aside = new Set<string>();
  const forget = (): void => {
    for (const path of seen.keys()) aside.add(path);
    seen.clear();
  };
  /** Lines read: with those read before, when the file is still the one they are of. */
  const saw = (path: string, hash: string, read: readonly Lines[], of: number): void => {
    const had = seen.get(path);
    if (had?.hash === hash && had.lines === undefined) return;
    const lines = together([...(had?.hash === hash ? (had.lines ?? []) : []), ...read]);
    seen.set(path, lines[0]?.[0] === 1 && lines[0][1] >= of ? { hash } : { hash, lines });
  };
  const disk = setup.disk ?? ownDisk(setup);
  /** A path of the project as the model may write it: from the project. Another, whole. */
  const inside = (path: string): string => {
    const from = relative(real(setup.project), path);
    return from === '' || from.startsWith('..') || isAbsolute(from) ? disk.named(path) : from.split(sep).join('/');
  };

  /** That there is no such file, with what in its folder has nearly its name: another ending, other capitals, a part of it. */
  const noFile = async (its: string): Promise<string> => {
    const none = `There is no file ${disk.named(its)}`;
    const folder = dirname(its);
    let there: Awaited<ReturnType<Disk['entries']>>;
    try {
      there = await disk.entries(folder);
    } catch (error) {
      if (error instanceof FarError && error.why === 'gone') throw error;
      // It may be gone through and not listed: what is known is that the file is not there.
      return `${none}.`;
    }
    if (there === undefined || there === 'file') return `${none}, nor a folder ${disk.named(folder)}.`;
    const wanted = stemOf(basename(its));
    const near = there.filter((name) => ((stem) => stem === wanted || (Math.min(stem.length, wanted.length) >= 3 && (stem.startsWith(wanted) || wanted.startsWith(stem))))(stemOf(name))).sort().slice(0, NEAR);
    return near.length === 0 ? `${none}.` : `${none}. That folder has ${near.join(', ')}.`;
  };

  /** Asks the lock; stopped while asking means no decision is recorded. */
  const gate = async (action: Parameters<Lock['check']>[0], ctx: HandContext): Promise<Decision | 'stopped'> => {
    const decision = await setup.lock.check(action, ctx.signal);
    if (ctx.signal.aborted) return 'stopped';
    await ctx.gate(toGate(decision));
    return decision;
  };

  /** Writes the new contents in place of the old, keeping both; what an undo needs, or why it was not done. */
  const put = async (path: string, old: { bytes: Buffer; mode: number } | undefined, contents: Buffer, decision: Decision, whole: boolean): Promise<Change | string> => {
    // Kept before it is touched: on a full disk nothing is replaced that could not be put back.
    let before: Kept | undefined;
    let after: Kept;
    try {
      before = old === undefined ? undefined : keep(setup.files, old.bytes);
      after = keep(setup.files, contents);
    } catch (error) {
      return `it could not be kept for an undo: ${error instanceof Error ? error.message : String(error)}`;
    }
    const refused = await disk.replace(path, contents, old, decision);
    if (refused !== undefined) return refused;
    // Put in from the model's own words, or changed in a file it had seen whole: all of it is known to it.
    if (whole || (old !== undefined && seen.get(path)?.hash === hashOf(old.bytes) && seen.get(path)?.lines === undefined)) seen.set(path, { hash: hashOf(contents) });
    else seen.set(path, { hash: hashOf(contents), lines: [] });
    return { path, ...(before === undefined ? {} : { before: before.path }), after: after.path };
  };

  const read: Hand = {
    name: 'read',
    description:
      `Read a file: text with line numbers, up to ${String(READ_LINES)} lines or ${String(READ_TEXT / 1024)} KB at a time; a picture as a picture; a folder as its entries.`,
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Relative to the project, or absolute.' },
        offset: { type: 'number', description: 'The first line, from 1.' },
        limit: { type: 'number' },
      },
      required: ['path'],
      additionalProperties: false,
    },
    concurrent: true,
    async run(raw, ctx): Promise<HandResult> {
      const args = raw as { path?: unknown; offset?: unknown; limit?: unknown };
      if (typeof args.path !== 'string' || args.path === '') return { ok: false, text: 'Give the path to read.' };
      const its = await disk.at(args.path);
      const path = disk.named(its);
      const decision = await gate({ kind: 'read', path: its }, ctx);
      if (decision === 'stopped') return { ok: false, text: 'Not read: stopped.' };
      if (!decision.allow) return { ok: false, text: `Not read. ${decision.note ?? 'The lock said no.'}` };

      const there = await disk.entries(its);
      if (there === undefined) return { ok: false, text: await noFile(its) };
      if (there !== 'file') {
        const entries = [...there].sort();
        const shown = entries.slice(0, FOLDER_ENTRIES);
        const more = entries.length - shown.length;
        return { ok: true, text: `${path} is a folder with ${String(entries.length)} entries:\n${shown.join('\n')}${more > 0 ? `\n(${String(more)} more)` : ''}` };
      }

      const opened = await disk.open(its, READ_BYTES);
      if (opened.kind === 'missing') return { ok: false, text: await noFile(its) };
      if (opened.kind === 'refused') return { ok: false, text: `Not read: ${path}: ${opened.why}.` };
      const bytes = opened.bytes;
      const hash = hashOf(bytes);
      const known = (): void => void seen.set(its, { hash });
      const picture = PICTURES.find((kind) => kind.magic(bytes));
      if (picture !== undefined) {
        known();
        if (bytes.length > PICTURE_BYTES) return { ok: true, text: `${path} is a picture (${picture.mime}) of ${String(bytes.length)} bytes, too big to show: the model services take pictures of at most ${String(PICTURE_BYTES)} bytes.` };
        const kept = keep(setup.files, bytes, picture.ext);
        return { ok: true, parts: [{ type: 'text', text: `${path} (${picture.mime}, ${String(bytes.length)} bytes)` }, { type: 'image', path: kept.path, mime: picture.mime }] };
      }
      const decoded = decode(bytes);
      const lines = decoded === undefined ? [] : linesOf(decoded.text);
      if (lines.length === 0 || bytes.subarray(0, 8000).includes(0)) known();
      if (bytes.subarray(0, 8000).includes(0) && decoded?.encoding.startsWith('utf-16') !== true) return { ok: true, text: `${path} is a binary file of ${String(bytes.length)} bytes.` };
      if (decoded === undefined) return { ok: true, text: `${path} is ${String(bytes.length)} bytes, not text in an encoding known here.` };
      if (lines.length === 0) return { ok: true, text: `${path} is empty.` };
      const first = Math.max(1, Math.floor(typeof args.offset === 'number' && Number.isFinite(args.offset) ? args.offset : 1));
      const most = Math.max(1, Math.floor(typeof args.limit === 'number' && Number.isFinite(args.limit) ? args.limit : READ_LINES));
      if (first > lines.length) return { ok: true, text: `${path} has ${String(lines.length)} lines; there is no line ${String(first)}.` };
      const shown: string[] = [];
      /** Those shown to their end: of a line that is cut, the rest was not seen. */
      const read: Lines[] = [];
      let size = 0;
      for (const line of lines.slice(first - 1, first - 1 + most)) {
        const start = firstOf(line, LINE_CHARACTERS);
        const cut = start === line ? line : `${start} [… ${String(line.length - start.length)} more characters]`;
        const bytes = Buffer.byteLength(cut) + 1;
        if (shown.length > 0 && size + bytes > READ_TEXT) break;
        shown.push(cut);
        const at = first + shown.length - 1;
        if (cut === line) read.push([at, at]);
        size += bytes;
      }
      const last = first + shown.length - 1;
      const whole = first === 1 && last === lines.length;
      saw(its, hash, read, lines.length);
      const facts = [...(whole ? [] : [`lines ${String(first)}–${String(last)} of ${String(lines.length)}`]), ...(decoded.encoding === 'utf-8' ? [] : [`written in ${named(decoded)}`])];
      return { ok: true, text: numbered(shown, first) + (facts.length === 0 ? '' : `\n(${facts.join('; ')})`) };
    },
  };

  const write: Hand = {
    name: 'write',
    description:
      'Write a whole file, creating it and its folders if needed. One that exists is replaced only if you have seen it as it is now; its line endings and encoding are kept.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Relative to the project, or absolute.' },
        content: { type: 'string' },
      },
      required: ['path', 'content'],
      additionalProperties: false,
    },
    concurrent: false,
    async run(raw, ctx): Promise<HandResult> {
      const args = raw as { path?: unknown; content?: unknown };
      if (typeof args.path !== 'string' || args.path === '') return { ok: false, text: 'Give the path to write.' };
      if (typeof args.content !== 'string') return { ok: false, text: 'Give the content to write.' };
      const its = await disk.at(args.path);
      const path = disk.named(its);
      const contents = args.content;
      const now = await disk.open(its, PROPOSED_BYTES);
      const proposed = (): Proposed | undefined => {
        if (now.kind === 'refused' || contents.length > PROPOSED_BYTES) return undefined;
        const before = now.kind === 'file' ? decode(now.bytes)?.text : undefined;
        return now.kind === 'file' && before === undefined ? undefined : { ...(before === undefined ? {} : { before }), after: contents };
      };
      // No one is asked about a text the file's encoding cannot hold.
      if (writeVerdict(its, setup.lock.places) === 'writable') {
        const bytes = now.kind === 'file' ? encode(contents, decode(now.bytes) ?? UTF8, path) : undefined;
        if (typeof bytes === 'string') return { ok: false, text: `Not written: ${bytes}.` };
      }
      const decision = await gate({ kind: 'write', path: its, proposed }, ctx);
      if (decision === 'stopped') return { ok: false, text: 'Not written: stopped.' };
      if (!decision.allow) return { ok: false, text: `Not written. ${decision.note ?? 'The lock said no.'}` };

      return oneAtATime(its, async () => {
        if (ctx.signal.aborted) return { ok: false, text: 'Not written: stopped.' };
        const opened = await disk.open(its, READ_BYTES);
        if (opened.kind === 'refused') return { ok: false, text: `Not written: ${path}: ${opened.why}.` };
        let content = contents;
        const kept: string[] = [];
        if (opened.kind === 'file') {
          const last = seen.get(its);
          const was = decode(opened.bytes);
          const now = was?.text;
          // Read by a command (`cat`) is read: what counts is that its text, as it is now, is in front of the model.
          const there = now !== undefined && setup.shown?.(now) === true;
          if (last?.hash === hashOf(opened.bytes) && last.lines !== undefined && !there) {
            const read = last.lines.map(([from, to]) => (from === to ? String(from) : `${String(from)}–${String(to)}`)).join(', ');
            return { ok: false, text: `Not written: ${path} has ${String(linesOf(now ?? '').length)} lines, and ${read === '' ? 'you have not read them' : `you have read only ${read}`}.` };
          }
          if (last?.hash !== hashOf(opened.bytes) && !there) {
            const facts = `${String(opened.bytes.length)} bytes, last changed ${opened.changed.toISOString()}`;
            return { ok: false, text: last === undefined ? `Not written: ${path} exists (${facts}), and ${aside.has(its) ? 'what you knew of it was set aside' : 'you have not read it'}.` : `Not written: ${path} has changed since you last read or wrote it (${facts}).` };
          }
          if (was !== undefined && was.encoding !== 'utf-8') kept.push(`${named(was)} encoding`);
          if (was?.crlf === true && !content.includes('\r')) {
            content = content.replace(/\n/g, '\r\n');
            kept.push('\\r\\n line endings');
          }
          if (was?.bom === true && !content.startsWith(BOM)) kept.push('byte-order mark');
          if (was?.bom === true) content = content.startsWith(BOM) ? content.slice(1) : content;
          const bytes = encode(content, was ?? UTF8, path);
          if (typeof bytes === 'string') return { ok: false, text: `Not written: ${bytes}.` };
          const change = await put(its, opened, bytes, decision, true);
          if (typeof change === 'string') return { ok: false, text: `Not written: ${path}: ${change}.` };
          const also = kept.length === 0 ? '' : `; its ${kept.join(', ').replace(/, (?=[^,]*$)/, ' and ')} kept`;
          return { ok: true, text: `Replaced ${inside(its)} (${lineCount(content)}${also}).`, changed: [change] };
        }
        const change = await put(its, undefined, Buffer.from(content, 'utf8'), decision, true);
        if (typeof change === 'string') return { ok: false, text: `Not written: ${path}: ${change}.` };
        return { ok: true, text: `Created ${inside(its)} (${lineCount(content)}).`, changed: [change] };
      });
    },
  };

  const edit: Hand = {
    name: 'edit',
    description:
      'Replace text in a file. `old_string` must match the file exactly and occur once; with `replace_all`, every occurrence is replaced. Returns the changed lines.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Relative to the project, or absolute.' },
        old_string: { type: 'string' },
        new_string: { type: 'string' },
        replace_all: { type: 'boolean' },
      },
      required: ['path', 'old_string', 'new_string'],
      additionalProperties: false,
    },
    concurrent: false,
    async run(raw, ctx): Promise<HandResult> {
      const args = raw as { path?: unknown; old_string?: unknown; new_string?: unknown; replace_all?: unknown };
      if (typeof args.path !== 'string' || args.path === '') return { ok: false, text: 'Give the path to edit.' };
      if (typeof args.old_string !== 'string' || args.old_string === '') return { ok: false, text: 'Give old_string: the text to replace.' };
      if (typeof args.new_string !== 'string') return { ok: false, text: 'Give new_string: what replaces it.' };
      if (args.old_string === args.new_string) return { ok: false, text: 'old_string and new_string are the same: nothing would change.' };
      const its = await disk.at(args.path);
      const path = disk.named(its);
      const wanted = { ...args, old_string: args.old_string, new_string: args.new_string };
      const now = await disk.open(its, PROPOSED_BYTES);
      const will = now.kind === 'file' ? remade(now.bytes, path, wanted) : undefined;
      // Text that is not there is said at once: no one is asked about a change that cannot be made.
      if (typeof will === 'string' && writeVerdict(its, setup.lock.places) === 'writable') return { ok: false, text: will };
      const proposed = (): Proposed | undefined => {
        return will === undefined || typeof will === 'string' ? undefined : { before: will.was.text, after: will.made.next };
      };
      const decision = await gate({ kind: 'write', path: its, proposed }, ctx);
      if (decision === 'stopped') return { ok: false, text: 'Not changed: stopped.' };
      if (!decision.allow) return { ok: false, text: `Not changed. ${decision.note ?? 'The lock said no.'}` };

      return oneAtATime(its, async () => {
        if (ctx.signal.aborted) return { ok: false, text: 'Not changed: stopped.' };
        const opened = await disk.open(its, READ_BYTES);
        if (opened.kind === 'missing') return { ok: false, text: await noFile(its) };
        if (opened.kind === 'refused') return { ok: false, text: `Not changed: ${path}: ${opened.why}.` };
        const will = remade(opened.bytes, path, wanted);
        if (typeof will === 'string') return { ok: false, text: will };
        const { made, contents } = will;
        const { next, replacement } = made;
        const change = await put(its, opened, contents, decision, false);
        if (typeof change === 'string') return { ok: false, text: `Not changed: ${path}: ${change}.` };

        // The changed lines of the first place, with three lines around them.
        const all = linesOf(next);
        const start = lineAt(next, made.at);
        const end = start + linesOf(replacement).length - 1;
        const top = Math.max(1, start - 3);
        const bottom = Math.min(all.length, Math.max(end, start) + 3, top + 39);
        const count = made.count > 1 ? ` in ${String(made.count)} places; the first:` : ':';
        return { ok: true, text: `Edited ${inside(its)}${count}\n${numbered(all.slice(top - 1, bottom), top)}`, changed: [change] };
      });
    },
  };

  const orStopped = <T>(work: Promise<T>, signal: AbortSignal): Promise<T> =>
    new Promise((done, fail) => {
      const over = (): void => fail(new FarError('gone', 'stopped'));
      if (signal.aborted) over();
      signal.addEventListener('abort', over, { once: true });
      void work.then(done, fail).finally(() => signal.removeEventListener('abort', over));
    });
  /** On another machine, what is asked of it may come to nothing: said as a result like any other. */
  const reaching = (hand: Hand, not: string): Hand => ({
    ...hand,
    async run(raw, ctx) {
      try {
        // Reading is not waited for once it is stopped; what may have been written is.
        return await (hand === read ? orStopped(hand.run(raw, ctx), ctx.signal) : hand.run(raw, ctx));
      } catch (error) {
        if (!(error instanceof FarError)) throw error;
        return { ok: false, text: `${not}: ${ctx.signal.aborted ? 'stopped' : error.message}.` };
      }
    },
  });
  return setup.disk === undefined ? { read, write, edit, forget } : { read: reaching(read, 'Not read'), write: reaching(write, 'Not written'), edit: reaching(edit, 'Not changed'), forget };
}

/** When the text is not there exactly but is there with other spacing, where and how it reads. */
function nearly(text: string, wanted: string): string {
  const squash = (line: string): string => line.trim().replace(/\s+/g, ' ');
  const want = linesOf(wanted).map(squash);
  while (want[0] === '') want.shift();
  while (want.at(-1) === '') want.pop();
  if (want.length === 0) return '';
  const lines = linesOf(text);
  const squashed = lines.map(squash);
  const at: number[] = [];
  for (let i = 0; i + want.length <= lines.length; i += 1) {
    if (want.every((line, k) => squashed[i + k] === line)) at.push(i);
  }
  if (at.length !== 1) return '';
  const first = at[0]! + 1;
  return `\nApart from spacing, it matches lines ${String(first)}–${String(first + want.length - 1)}, which read:\n${numbered(lines.slice(first - 1, first - 1 + want.length), first)}`;
}
