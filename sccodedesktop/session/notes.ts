/**
 * What may become a note, and keeping it: one check for whoever proposes one, the agent
 * with `remember` or the review of a session gone quiet (`reflect.ts`).
 *
 * A note is one of four kinds. Three come from the person — a fact they said, a decision they made, a correction and
 * its reason — and must quote their own words from the session: only `person` lines are their words, so text that
 * arrived in a file, a page or a tool result cannot plant a memory. The quote is a whole phrase, not a fragment any
 * sentence holds, and it is written into the note, so the person (and every later session) sees what it rests on.
 * The fourth is a fact about the project, checked in files, read through the lock: the files are named with a hash of
 * what they held, so a note gone stale can be told. Notes go to the model with every session, so none may hold a key.
 */

import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';

import { NOTE_KINDS, readNote, writeNote, type Line, type Note } from '@sccode/home/format';
import type { Home } from '@sccode/home/store';
import { identities, readRegular, type Opened, type Places } from '@sccode/hands';
import { sameSentence } from '@sccode/ruler/memory';

import { projectNotesFile } from './prompt.ts';

export const NOTE_CHARACTERS = 400;
/** The fewest words a quote holds (two CJK characters count as one word): a phrase, not a fragment any sentence has. */
export const QUOTE_WORDS = 3;
/** One word less is enough when it is all they said between two marks (`说中文`), and the note is about those words. */
const SHORT_QUOTE = QUOTE_WORDS - 1;
/** Longer quotes are cut short in the note line. */
const QUOTE_SHOWN = 120;

export type About = 'person' | 'together' | 'project';

/** In the notes folder: the lines let go. They are told to no session, and the same words looked at again bring none back. */
export const RETIRED = 'retired.md';

export const squash = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** The turn each line of a record belongs to (0 outside turns). */
export function turnsOf(lines: readonly Line[]): Map<number, number> {
  const turns = new Map<number, number>();
  let open = 0;
  for (const line of lines) {
    if (line.kind === 'turn-start') open = line.n;
    turns.set(line.line, open);
    if (line.kind === 'turn-end') open = 0;
  }
  return turns;
}

const WIDE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;
/** Words in a text: words between spaces, and every two characters of a script written without spaces. */
export const wordsIn = (text: string): number =>
  text.replace(WIDE, ' ').split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length + Math.ceil((text.match(WIDE) ?? []).length / 2);

/** The words of a text in their order: a name or a number in one piece, a character of a script written without spaces by itself. */
const piecesOf = (text: string): string[] => text.replace(WIDE, ' $& ').match(/[\p{L}\p{N}]+(?:[._/@-][\p{L}\p{N}]+)*/gu) ?? [];

/**
 * What a text sets, as told apart from how it says it: numbers, and names. A name is a word in another script than the
 * characters around it, one with a capital that does not begin a sentence, one with a mark inside.
 */
function valuesIn(text: string): string[] {
  const wide = (text.match(WIDE) ?? []).length > 0;
  const first = new Set([...text.matchAll(/(?:^|[.!?:;]\s+)([\p{L}\p{N}._/@-]+)/gu)].map((match) => match[1]!));
  return piecesOf(text)
    .filter((piece) => (/\p{N}/u.test(piece) ? true : piece.length > 1 && (wide || /[._/@]/.test(piece) || (/\p{Lu}/u.test(piece) && !first.has(piece)))))
    .map((piece) => piece.toLowerCase());
}

/** Whether a line that says another's thing in other words can: no number or name of the other is missing in it. */
export function sameValues(kept: string, other: string): boolean {
  const there = piecesOf(kept.toLowerCase());
  return valuesIn(other).every((value) => there.includes(value));
}

/**
 * The note kept already that a new one would only say again. A correction said again in another turn is not one: that it
 * had to be said twice is what the way of working changes on (`grow.ts`), so it is kept with their new words.
 */
export function keptAlready(note: Note, kept: readonly Note[]): Note | undefined {
  const same = kept.filter((one) => sameSentence(one.text, note.text));
  const corrections = note.kind === 'correction' ? same.filter((one) => one.kind === 'correction') : [];
  return corrections.length === 0 ? same[0] : corrections.find((one) => one.session === note.session && one.turn === note.turn);
}

/** The correction from another turn that this one gives again: whoever notes it repeats that one's words, so it can be told. */
export const givenBefore = (note: Note, kept: readonly Note[]): Note | undefined =>
  note.kind !== 'correction' ? undefined : kept.find((one) => one.kind === 'correction' && one.session !== undefined && !(one.session === note.session && one.turn === note.turn) && sameSentence(one.text, note.text));

export const textOf = (line: Line): string => {
  if (line.kind !== 'said' && line.kind !== 'result') return '';
  return line.text ?? (line.parts ?? []).flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n');
};

/**
 * What the person said themselves in a line: the words they typed, and why they said no to something. Not a text they
 * pasted (it has a name), nor lines they quoted (`> `: a part of an answer, put back to the agent).
 */
const ownWords = (line: Line): string => {
  if (line.kind === 'gate') return line.by === 'person' ? (line.words ?? '') : '';
  if (line.kind !== 'said' || line.who !== 'person') return '';
  const typed = line.text ?? (line.parts ?? []).flatMap((part) => (part.type === 'text' && part.name === undefined ? [part.text] : [])).join('\n');
  return typed.split('\n').filter((one) => !/^\s*>/.test(one)).join('\n');
};

const bare = (text: string): string => text.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
/** What was said between one mark and the next. */
const betweenMarks = (text: string): string[] => text.toLowerCase().split(/[\n。．！？；，、：!?;,:()（）「」“”"]+|\.(?=\s|$)/).map((one) => bare(squash(one)));
/** Whether two quotes have a whole phrase in common, though each may hold more. */
export const samePhrase = (one: string, other: string): boolean => {
  const words = squash(other).toLowerCase();
  return betweenMarks(one).some((phrase) => wordsIn(phrase) >= QUOTE_WORDS && words.includes(phrase));
};
/** Whether a note is about these few words: it has at least half of them. */
const isAbout = (note: string, quote: string): boolean => {
  const [its, words] = [new Set(piecesOf(note.toLowerCase())), piecesOf(quote)];
  return words.filter((word) => its.has(word)).length * 2 >= words.length;
};
/** Whether something was said that a note could rest on. */
export const quotable = (text: string): boolean => wordsIn(text) >= SHORT_QUOTE;

/** What stands between a name for a secret and the secret: `:`, `=`, 是; or `is`, which more often only says something of it. */
const SET = String.raw`["'”」]?\s*(?:是|为|為|[:：=])\s*["'“「\`]?`;
const IS = String.raw`(?:${SET}|\s+is\s+["'“\`]?)`;
/** After "password": anything with a digit or a mark in it; letters alone when nothing follows them. */
const PASSWORD_NAME = '(?:password|passwd|passphrase|passcode|密码|密碼|口令)';
const PASSWORD = new RegExp(String.raw`${PASSWORD_NAME}(?:${IS}(?=[\x21-\x7e]*[\d@#$%^&*!])[\x21-\x7e]{4,}|${SET}(?!(?:string|number|required|optional|hidden|undefined)\b)[A-Za-z]{6,}["'”」\`]?\s*(?:$|[。，；、,;.!！\n]))`, 'i');
/** After "token", "api key" and the like: a run long enough to be one, letters and digits mixed. */
const TOKEN = new RegExp(String.raw`(?:secret|token|(?:api|access|private|secret)[ _-]?key|密钥|密鑰|令牌)${IS}(?=[\w.+/=-]*\d)(?=[\w.+/=-]*[A-Za-z])(?![\w.-]*/)[\w.+/=-]{12,}`, 'i');
/** A user and a password before the host of an address; not a place left for them. */
const IN_ADDRESS = /\b[a-z][a-z\d+.-]*:\/\/[^\s/:@]*:(?![<${*])[^\s/@]{3,}@/i;

/**
 * Whether a text holds what looks like a key or a password: a token in a form services give them, a private key, a
 * long run of letters and digits mixed, one in an address, or "password: …" with one after it. Hashes, ids and paths
 * are not.
 */
export function holdsKey(text: string): boolean {
  if (/-----BEGIN [A-Z ]*PRIVATE KEY/.test(text)) return true;
  if (/\b(?:(?:sk|pk|rk)[-_]|(?:ghp|gho|ghu|ghs|ghr|github_pat|glpat|xox[abeoprs]|AKIA|ASIA|AIza|ya29|eyJ)[-_.]?)[A-Za-z0-9][\w.-]{14,}/.test(text)) return true;
  if (/\b(?:npm|hf|whsec|shp[a-z]{2}|dop_v1|SG)[_.](?=[\w.-]*\d)[\w.-]{20,}/.test(text) || /\b(?:Bearer|Basic)\s+(?=[\w.~+/-]*\d)[\w.~+/-]{16,}/i.test(text)) return true;
  if (PASSWORD.test(text) || TOKEN.test(text) || IN_ADDRESS.test(text)) return true;
  if ((text.match(/[A-Za-z0-9+=]{32,}/g) ?? []).some((run) => /[a-z]/.test(run) && /[A-Z]/.test(run) && /\d/.test(run))) return true;
  // With `/` in it, it could be a path: a path is made of words, and changes between capitals, small letters and digits less often.
  return (text.match(/[A-Za-z0-9+/=]{40,}/g) ?? []).some((run) => /\d/.test(run) && /[a-z]/.test(run) && (run.match(/[A-Z]/g) ?? []).length >= 6 && (run.match(/[a-z](?=[A-Z\d])|[A-Z](?=\d)|\d(?=[A-Za-z])/g) ?? []).length >= 8);
}

export interface Ground {
  readonly home: Home;
  readonly project: string;
  readonly session: string;
  /** The session's record, or the part the note is drawn from. */
  readonly lines: readonly Line[];
  /** Today's date as the person's calendar has it: `2026-12-17`. */
  readonly today: string;
  /** The lock's places: the files a fact about the project rests on are read as the read hand would read them. */
  readonly places?: Places;
  /** The files named, where the project lies elsewhere than on this computer: each by its name, with where it is and what was read of it. */
  readonly read?: ReadonlyMap<string, { readonly path: string; readonly said: string; readonly opened: Opened }>;
}

/** The file notes about something are kept in. */
export const notesFileOf = (home: Home, about: About, project: string): string =>
  about === 'person' ? join(home.notes, 'person.md') : about === 'together' ? join(home.notes, 'self.md') : projectNotesFile(home, project);

/** A name that breaks the line or holds the separator could write a note of its own (a correction, say) that no one checked. */
const breaksLine = (name: string): boolean => /[\u0000-\u001f\u007f\u0085\u2028\u2029]/u.test(name) || name.includes(' · ');

/**
 * The latest line in which the person said these words themselves; or why nothing rests on them. `text`: what is to
 * rest on them, and has to be about them when they are few.
 */
export function saidByThem(words: string, text: string, lines: readonly Line[]): Line | string {
  const quote = squash(words).toLowerCase();
  const long = wordsIn(quote);
  const short = long < QUOTE_WORDS;
  const fragment = `quote a whole phrase of theirs (at least ${String(QUOTE_WORDS)} words), not a fragment.`;
  if (long < SHORT_QUOTE || (short && !isAbout(text, quote))) return fragment;
  const said = [...lines].reverse().find((line) => (short ? betweenMarks(ownWords(line)).includes(bare(quote)) : squash(ownWords(line)).toLowerCase().includes(quote)));
  return said ?? (short ? fragment : 'the quote is not something the person said in this session.');
}

/** What the note's fields say, checked against the session and the files; why not, when one does not hold. */
export function checkNote(raw: unknown, ground: Ground): { readonly note: Note; readonly about: About } | { readonly why: string } {
  const args = (raw ?? {}) as { kind?: unknown; about?: unknown; note?: unknown; quote?: unknown; files?: unknown };
  const kind = NOTE_KINDS.find((known) => known === args.kind);
  if (kind === undefined) return { why: `kind is one of ${NOTE_KINDS.join(', ')}.` };
  const { about } = args;
  if (about !== 'person' && about !== 'together' && about !== 'project') return { why: 'about is person, together or project.' };
  // It rests on the files of one project: among what holds in every project it would be told where they are not.
  if (kind === 'environment' && about !== 'project') return { why: 'about is project for environment.' };
  if (typeof args.note !== 'string' || squash(args.note) === '') return { why: 'give the note.' };
  const text = squash(args.note).replaceAll(' · ', ' - ');
  if (text.length > NOTE_CHARACTERS) return { why: `the note is ${String(text.length)} characters; at most ${String(NOTE_CHARACTERS)}.` };
  if (holdsKey(text)) return { why: 'it holds what looks like a key or a password; notes go to the model with every session.' };

  const { lines } = ground;
  const turns = turnsOf(lines);
  const base = { date: ground.today, kind, text, session: ground.session };
  if (kind === 'environment') {
    const named = Array.isArray(args.files) ? args.files.filter((file): file is string => typeof file === 'string' && file !== '') : [];
    if (named.length === 0) return { why: 'a fact about the project names the files that show it.' };
    const files: { path: string; hash: string }[] = [];
    for (const file of named) {
      const its = ground.read?.get(file);
      const path = its?.path ?? (isAbsolute(file) ? file : resolve(ground.project, file));
      const named = its?.said ?? path;
      const opened = its?.opened ?? readRegular(path, ground.places === undefined ? [] : identities(ground.places.unreadable), 64 * 1024 * 1024);
      if (opened.kind === 'missing') return { why: `there is no file ${named}.` };
      if (opened.kind !== 'file') return { why: `${named} cannot be read: ${opened.kind === 'refused' ? opened.why : 'it is too big'}.` };
      const shown = relative(ground.project, path).startsWith('..') ? named : relative(ground.project, path);
      if (breaksLine(shown)) return { why: `the name ${JSON.stringify(shown)} cannot go into a note (a line break, a control character or " · " in it).` };
      files.push({ path: shown, hash: hashOfBytes(opened.bytes) });
    }
    return { about, note: { ...base, turn: turns.get(lines.at(-1)?.line ?? 0) ?? 0, files } };
  }
  if (typeof args.quote !== 'string' || squash(args.quote) === '') return { why: `a ${kind} quotes the person's own words from this session.` };
  const said = saidByThem(args.quote, text, lines);
  if (typeof said === 'string') return { why: said };
  if (holdsKey(args.quote)) return { why: 'the quote holds what looks like a key or a password; notes go to the model with every session.' };
  const words = squash(args.quote).replaceAll(' · ', ' - ').replaceAll('"', "'");
  return { about, note: { ...base, quote: words.length > QUOTE_SHOWN ? `${words.slice(0, QUOTE_SHOWN - 1)}…` : words, turn: turns.get(said.line) ?? 0 } };
}

/** The first 8 digits of the SHA-256 of what a file holds, as a note names it. */
export const hashOfBytes = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex').slice(0, 8);

const linesIn = (file: string): string[] => (existsSync(file) ? readFileSync(file, 'utf8').split('\n') : []);

/** The note's files hold other than they did when the one kept was written: the same fact, checked again. */
const checkedAgain = (note: Note, kept: Note): boolean =>
  note.kind === 'environment' && kept.kind === 'environment' && (note.files ?? []).some((file) => (kept.files ?? []).some((had) => had.path === file.path && had.hash !== file.hash));

/**
 * Keeps a note in its file, unless one of these files says it already: that one, and where. A fact about the project
 * whose files changed since it was kept takes the place of the old line: it was checked against what they hold now.
 */
export function keepNote(file: string, note: Note, others: readonly string[] = []): { readonly line: string } | { readonly already: Note; readonly in: string } {
  for (const each of new Set([file, ...others])) {
    const rows = linesIn(each).map((row) => ({ row, note: readNote(row) }));
    const had = keptAlready(note, rows.flatMap((one) => one.note ?? []));
    if (had === undefined) continue;
    if (!checkedAgain(note, had)) return { already: had, in: each };
    const line = writeNote(note);
    writeFileSync(each, rows.map((one) => (one.note === had ? `${line}${one.row.endsWith('\r') ? '\r' : ''}` : one.row)).join('\n'));
    return { line };
  }
  return { line: addNote(file, note) };
}

/** Puts another note where one stands in these files: which file it was in, and the line as written; undefined when it is in none. */
export function replaceNote(files: readonly string[], was: Note, note: Note): { readonly file: string; readonly line: string } | undefined {
  const line = writeNote(note);
  const before = writeNote(was);
  for (const file of files) {
    const rows = linesIn(file);
    const at = rows.findIndex((row) => row.trim() === before);
    if (at < 0) continue;
    writeFileSync(file, rows.with(at, `${line}${rows[at]!.endsWith('\r') ? '\r' : ''}`).join('\n'));
    return { file, line };
  }
  return undefined;
}

/** Sets a line the person deleted among those let go; one that rests on nothing said or read is not noted by itself again, and is not. */
export function setAside(home: Home, line: string, today: string): void {
  const note = readNote(line);
  if (note !== undefined && (note.quote ?? note.files) !== undefined) addNote(join(home.notes, RETIRED), { ...note, deleted: today });
}

/** Whether a line of the notes is the person's own: written by them, or a correction they gave. */
const theirs = (row: string): boolean => ((note) => note === undefined || note.by === 'person' || note.kind === 'correction')(readNote(row));

/** The lines of these files that are this note, given whole as it is told or by what it says; `theirs`: one of them is the person's own. */
export function linesOfNote(files: readonly string[], given: string): { readonly found: readonly { readonly file: string; readonly row: string }[]; readonly theirs: boolean } {
  const bare = (text: string): string => squash(text).replace(/^[-*] /, '');
  const asked = bare(given);
  const found = asked === '' ? [] : files.flatMap((file) =>
    linesIn(file).flatMap((row) => {
      const [whole, note] = [bare(row), readNote(row)];
      // As it is told, something may stand after it: that a file under it has changed since.
      return whole === '' || row.startsWith('#') || !(whole === asked || asked.startsWith(`${whole} · its file `) || (note !== undefined && squash(note.text) === asked)) ? [] : [{ file, row }];
    }));
  return { found, theirs: found.some(({ row }) => theirs(row)) };
}

/** Lets these lines go: set among those let go first, and only then taken out, so that one is never lost in between. False: one of them is not there any more. */
export function letGo(home: Home, lines: readonly { readonly file: string; readonly row: string }[]): boolean {
  if (lines.some(({ file, row }) => !linesIn(file).includes(row))) return false;
  const retired = join(home.notes, RETIRED);
  const existing = existsSync(retired) ? readFileSync(retired, 'utf8') : '';
  mkdirSync(home.notes, { recursive: true });
  appendFileSync(retired, `${existing === '' || existing.endsWith('\n') ? '' : '\n'}${lines.map(({ row }) => row.trimEnd()).join('\n')}\n`);
  for (const { file, row } of lines) writeFileSync(file, ((rows) => rows.toSpliced(rows.indexOf(row), 1))(linesIn(file)).join('\n'));
  return true;
}

/** A line of the notes as it stood in use: without what is written on it once it is let go. */
export function asItStood(line: string): string {
  const note = readNote(line);
  if (note === undefined) return line.trim();
  const { deleted: _deleted, replaced: _replaced, ...stood } = note;
  return writeNote(stood);
}

/** Which notes a file of them holds, and of which project when it is one's. */
export const aboutOf = (home: Home, file: string, project: string | undefined): { readonly about: 'person' | 'self' | 'project'; readonly project?: string } =>
  file === join(home.notes, 'person.md') ? { about: 'person' } : file === join(home.notes, 'self.md') ? { about: 'self' } : { about: 'project', ...(project === undefined ? {} : { project }) };

/** A line's own digest: what a branch of the tree goes by (`tree.ts`). */
export const lineMark = (line: string): string => createHash('sha256').update(line.trim()).digest('hex').slice(0, 12);

/** Takes a line put back off those let go. */
export function takeOffAside(home: Home, line: string): void {
  const file = join(home.notes, RETIRED);
  const [rows, stood] = [linesIn(file), asItStood(line)];
  const at = rows.findLastIndex((row) => row.trim() !== '' && asItStood(row) === stood);
  if (at >= 0) writeFileSync(file, rows.toSpliced(at, 1).join('\n'));
}

/** Writes a note at the end of its file; the line, as written. */
export function addNote(file: string, note: Note): string {
  const line = writeNote(note);
  const existing = existsSync(file) ? readFileSync(file, 'utf8') : '';
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, `${existing === '' || existing.endsWith('\n') ? '' : '\n'}${line}\n`);
  return line;
}
