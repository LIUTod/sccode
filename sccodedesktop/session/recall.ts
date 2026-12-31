/**
 * Recalling: the notes that hold the words looked for; what was said in earlier sessions, found through the index of
 * the home's records (`home/store/search.ts`); and a turn of one read in full. This session's own record is looked
 * through as it stands, and only the part a handoff set aside: the rest is in front of the model. The notes are read
 * afresh: one kept a moment ago is found, one there was no room to tell of, and one let go since.
 *
 * Words find what was said in the same words. Where nothing holds them all, a model is asked which of the project's
 * sessions say it in others, or in another language (`meant.ts`), as it is when a session begins.
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { readNote, type Line } from '@sccode/home/format';
import { ECHOES, matches, readRecord, saying, sessionFolder, snippetOf, wanted, type Home, type Search, type SearchHit, type Wanted } from '@sccode/home/store';
import type { Hand, HandResult } from '@sccode/kernel';
import { firstOf, KEEP_HEAD, KEEP_TAIL, lastOf } from '@sccode/hands';

import type { Earlier } from './found.ts';
import { formerly } from './foldersknown.ts';
import { turnsOf } from './notes.ts';
import { notesOf, stripComments } from './prompt.ts';
import { transcript } from './transcript.ts';

const HITS = 20;
const NOTES = 8;
/** Of the closest, when no turn holds every word: a few, since they are only near. */
const CLOSE_HITS = 5;
/** How long it waits for records not read yet: the first reading of a large home goes on longer, and that is said. */
const WAIT_MS = 5000;

/** Of what a call came to, in a turn read again: its first and last lines, each no longer than this. A long turn comes back as a long output does, its start and its end. */
const HEAD_LINES = 4;
const TAIL_LINES = 4;
const LINE = 300;

const CLOSEST = 'Nothing holds all of these words; the closest:\n';
const MEANT = 'Nothing holds all of these words. Sessions that say it in others, as a model read them:\n';
const CLOSEST_TOO = 'The closest by words:\n';

export interface RecallSetup {
  readonly home: Home;
  readonly project: string;
  /** This session: its record is already in front of the model. */
  readonly session: string;
  /** This session's record, as it stands. */
  readonly lines: () => readonly Line[];
  readonly search: Search;
  /** The project's sessions that are about these words, as a model reads them; only by their words when absent. */
  readonly meant?: (search: Search, text: string, where: { readonly project: readonly string[]; readonly session: string }, signal: AbortSignal) => Promise<readonly Earlier[]>;
}

/** What this session set aside that holds every word, the latest turn first, as the index would give it; a result set aside from among the last steps too. */
function setAside(lines: readonly Line[], query: string): { readonly turn: number; readonly at: string; readonly who: string; readonly text: string }[] {
  const looked = wanted(query);
  const last = lines.findLast((line) => line.kind === 'forgot');
  const keep = last?.keep_from ?? 0;
  const without = new Set(last?.without?.map(({ call }) => call));
  const turns = turnsOf(lines);
  const echoes = new Set(lines.flatMap((line) => (line.kind === 'call' && ECHOES.has(line.tool) ? [line.id] : [])));
  const found = new Map<number, { met: Set<number>; best: number; at: string; who: string; text: string }>();
  for (const line of lines) {
    const what = (line.line >= keep && !(line.kind === 'result' && without.has(line.call))) || (line.kind === 'result' && echoes.has(line.call)) ? undefined : saying(line);
    const turn = turns.get(line.line) ?? 0;
    if (what === undefined || turn === 0) continue;
    const here = matches(what.text, looked);
    if (here.length === 0) continue;
    const held = new Set(here.map((one) => one.of));
    const had = found.get(turn) ?? { met: new Set<number>(), best: 0, at: line.at, who: '', text: '' };
    for (const of of held) had.met.add(of);
    if (held.size > had.best) Object.assign(had, { best: held.size, who: what.who === 'p' ? 'person' : what.who === 'a' ? 'agent' : 'tool', text: snippetOf(what.text, here).text });
    found.set(turn, had);
  }
  return [...found].filter(([, { met }]) => met.size === looked.length && looked.length > 0).map(([turn, { at, who, text }]) => ({ turn, at, who, text })).reverse();
}

const ABOUT = { person: 'the person', self: 'how you work together', project: 'this project' } as const;

/** What a line of the notes says, without what only holds it together: its words, those it rests on, its files. */
function saidIn(line: string): string {
  const note = readNote(line);
  return note === undefined ? line : [note.text, note.quote ?? '', ...(note.files ?? []).map((file) => file.path)].join('\n');
}

/**
 * The notes that hold every word (the closest, when none does), the newest first and those let go last, under the file
 * each stands in, as that file has it. `near`: none holds them all.
 */
function noted(home: Home, project: string, looked: readonly Wanted[], everywhere: boolean): { readonly text: string; readonly near: boolean } | undefined {
  const files: { readonly path: string; readonly head: string; readonly text: string; readonly given?: string; readonly gone?: true }[] = notesOf(home, project).map(({ key, file, shown }) => ({
    path: file.path,
    head: `In the notes about ${ABOUT[key]} (${file.path}), which ${key === 'project' ? 'each session in it' : 'every session'} is told as it begins:`,
    text: file.text,
    given: shown,
  }));
  const folder = join(home.notes, 'projects');
  const own = files.map((file) => file.path);
  for (const name of everywhere && existsSync(folder) ? readdirSync(folder).sort() : []) {
    const path = join(folder, name);
    if (name.endsWith('.md') && !own.includes(path)) files.push({ path, head: `In the notes about another project (${path}):`, text: readFileSync(path, 'utf8') });
  }
  const retired = join(home.notes, 'retired.md');
  if (existsSync(retired)) files.push({ path: retired, head: `In ${retired}, let go since and told to no session:`, text: readFileSync(retired, 'utf8').split('\n').filter((line) => readNote(line)?.deleted === undefined).join('\n'), gone: true });

  const all = files.flatMap(({ text, given, gone }, file) => {
    const told = given?.split('\n');
    return stripComments(text).split('\n').flatMap((line, place) => {
      const met = new Set(matches(saidIn(line), looked).map((one) => one.of)).size;
      if (met * 2 < looked.length || met === 0) return [];
      // As the model is given it, with what became of its files; a line there was no room for is in the file alone.
      const shown = told?.find((one) => one === line || one.startsWith(`${line} · its file `));
      return [{ file, place, met, gone: gone === true, date: readNote(line)?.date ?? '9', line: shown ?? (told === undefined ? line : `${line} · not told at the start: there are more notes than fit`) }];
    });
  });
  const most = Math.max(...all.map((one) => one.met));
  const found = all.filter((one) => one.met === most).sort((a, b) => Number(a.gone) - Number(b.gone) || b.date.localeCompare(a.date) || b.place - a.place);
  if (found.length === 0) return undefined;
  const near = most < looked.length;
  const kept = found.slice(0, near ? CLOSE_HITS : NOTES);
  const out = files.flatMap(({ head }, file) => ((its) => (its.length === 0 ? [] : [head, ...its.map((one) => one.line)]))(kept.filter((one) => one.file === file)));
  if (!near && found.length > kept.length) out.push(`(${String(found.length - kept.length)} more notes hold these words; say more words to narrow it)`);
  return { text: out.join('\n'), near };
}

const day = (at: string): string => at.slice(0, 10);
/** One hit as the model reads it: where, when, in whose session, and the words around what was found. */
function told(hit: SearchHit, everywhere: boolean): string {
  const about = [
    `${hit.session}#${String(hit.turn)}`,
    day(hit.at),
    ...(everywhere ? [hit.project] : []),
    ...(hit.undone === true ? ['undone since'] : []),
    // What the session is called says what it was about, unless that is the words found.
    ...(hit.member !== undefined ? [`member ${hit.member.name} of the session "${hit.title}"`] : hit.title !== '' && !(hit.turn <= 1 && hit.who === 'person' && hit.title === hit.began) ? [`in the session "${hit.title}"`] : []),
  ];
  return `${about.join(' · ')}\n  ${hit.who}: ${hit.snippet.text}`;
}

export function recallHand(setup: RecallSetup): Hand {
  return {
    name: 'recall',
    description:
      'Search your notes, the records of earlier sessions, and the parts of this one removed at a handoff. With query: the notes and turns that contain all its words, the person\'s own and the newest first. With session and turn: that turn, a long one by its start and end.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Words that must all appear; "between quotes", together.' },
        everywhere: { type: 'boolean', description: 'In every project\'s sessions, not only this one\'s.' },
        session: { type: 'string', description: 'A session id.' },
        turn: { type: 'number' },
      },
      additionalProperties: false,
    },
    concurrent: true,
    async run(raw, { signal }): Promise<HandResult> {
      const args = raw as { query?: unknown; everywhere?: unknown; session?: unknown; turn?: unknown };
      if (typeof args.session === 'string' && typeof args.turn === 'number') return readTurn(setup.home, args.session, args.turn);
      if (typeof args.query !== 'string' || wanted(args.query).length === 0) return { ok: false, text: 'Give words to look for, or a session and a turn to read.' };
      const { query } = args;
      const everywhere = args.everywhere === true;
      const notes = noted(setup.home, setup.project, wanted(query), everywhere);
      await Promise.race([setup.search.refresh(), new Promise((done) => setTimeout(done, WAIT_MS).unref())]);
      const state = setup.search.state();
      if (state.problem !== undefined) {
        const why = `Earlier sessions cannot be searched now: ${state.problem}.`;
        return notes === undefined ? { ok: false, text: `${why} Nothing found for "${query}" in the notes.` } : { ok: true, text: `${notes.near ? CLOSEST : ''}${notes.text}\n\n${why}` };
      }
      const own = setAside(setup.lines(), query).slice(0, HITS).map((hit) => `${setup.session}#${String(hit.turn)} · ${day(hit.at)} · this session, set aside\n  ${hit.who}: ${hit.text}`);
      const project = [setup.project, ...formerly(setup.home, setup.project)];
      const found = setup.search.find(query, { ...(everywhere ? {} : { project }), except: setup.session, limit: HITS, any: true });
      // What holds every word, wherever it is, is better than what is only close elsewhere.
      const whole = own.length > 0 || notes?.near === false || (found.close !== true && found.hits.length > 0);
      const meant = whole || everywhere || setup.meant === undefined ? [] : await setup.meant(setup.search, query, { project, session: setup.session }, signal).catch((): readonly Earlier[] => []);
      const inOthers = meant.map((one) => `${one.session}#${String(one.turn)} · ${one.day}\n  ${one.who}: ${one.text}`).join('\n');
      const hits = (found.close !== true ? found.hits : whole ? [] : found.hits.slice(0, CLOSE_HITS)).filter((hit) => !meant.some((one) => one.session === hit.session && one.turn === hit.turn));
      const said = [...own, ...hits.map((hit) => told(hit, everywhere))].slice(0, HITS);
      const inNotes = notes === undefined || (whole && notes.near) ? undefined : notes.text;
      const more = state.reading ? `\n(earlier records are still being read, ${String(state.read)} of ${String(state.of)}: there may be more later)` : '';
      if (said.length === 0 && inNotes === undefined && inOthers !== '') return { ok: true, text: `${MEANT}${inOthers}${more}` };
      if (said.length === 0 && inNotes === undefined) return { ok: true, text: `Nothing found for "${query}"${everywhere ? ' in the notes or any session' : ' in the notes, this project\'s earlier sessions or what this one set aside'}.${more}` };
      const turns = said.length === 0 ? [] : [`${inNotes === undefined ? '' : 'In the records of sessions:\n'}${said.join('\n')}${said.length >= HITS ? `\n(the first ${String(HITS)}; say more words to narrow it)` : ''}`];
      return { ok: true, text: `${whole ? '' : inOthers === '' ? CLOSEST : `${MEANT}${inOthers}\n\n${CLOSEST_TOO}`}${[...(inNotes === undefined ? [] : [inNotes]), ...turns].join('\n\n')}${more}` };
    },
  };
}

/** One turn of an earlier session, as it reads; one the person has undone since is read on its own branch. */
function readTurn(home: Home, session: string, n: number): HandResult {
  if (!/^[\w-]+$/.test(session) || !existsSync(sessionFolder(home, session).records)) return { ok: false, text: `There is no session ${session}.` };
  const turn = transcript(readRecord(sessionFolder(home, session)).lines, n).turns.at(-1);
  if (turn === undefined || turn.n !== n) return { ok: false, text: `Session ${session} has no turn ${String(n)}.` };
  const out: string[] = [`${session}#${String(n)} · ${turn.started.slice(0, 16).replace('T', ' ')} · ${turn.state}`];
  for (const item of turn.items) {
    if (item.kind === 'words') out.push(`${item.who}: ${item.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n')}`);
    else if (item.kind === 'handoff') out.push(`(working memory was set aside here)`);
    else if (item.kind === 'work')
      for (const call of item.calls) {
        const lines = (call.result?.text ?? '').trimEnd().split('\n').map((line) => (line.length > LINE ? `${firstOf(line, LINE)} …` : line));
        // What went wrong stands at the end of what a command printed.
        const shown = lines.length <= HEAD_LINES + TAIL_LINES + 1 ? lines : [...lines.slice(0, HEAD_LINES), `(${String(lines.length - HEAD_LINES - TAIL_LINES)} more lines)`, ...lines.slice(-TAIL_LINES)];
        out.push(`▸ ${call.tool} ${JSON.stringify(call.args).slice(0, 200)}\n  ${call.result === undefined ? (turn.state === 'running' ? '… still running' : '… no result') : call.result.ok ? '✓' : '✗'} ${shown.join('\n    ')}`);
      }
  }
  const text = out.join('\n');
  if (text.length <= KEEP_HEAD + KEEP_TAIL) return { ok: true, text };
  const [head, tail] = [firstOf(text, KEEP_HEAD), lastOf(text, KEEP_TAIL)];
  return { ok: true, text: `${head}\n\n[… ${String(text.length - head.length - tail.length)} characters in between; the whole record is ${sessionFolder(home, session).records} …]\n\n${tail}` };
}
