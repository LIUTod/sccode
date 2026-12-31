/**
 * The hands that remember and let go: a note kept by the agent as it works, and one taken out that no longer holds.
 * What may be kept, and where, is `notes.ts`; what was said is found again by `recall.ts`.
 */

import { NOTE_KINDS, readNote, type Line } from '@sccode/home/format';
import { keepGrowth, ownChange, type History, type Home } from '@sccode/home/store';
import { toGate, type Disk, type Lock, type Opened, type Places } from '@sccode/hands';
import type { Hand, HandResult } from '@sccode/kernel';

import { copyAt } from './copies.ts';
import { aboutOf, checkNote, holdsKey, keepNote, letGo, linesOfNote, NOTE_CHARACTERS, notesFileOf, squash, type About } from './notes.ts';

export interface MemorySetup {
  readonly home: Home;
  readonly project: string;
  readonly session: string;
  /** This session's record, as it stands. */
  readonly lines: () => readonly Line[];
  /** Today's date as the person's calendar has it: `2026-12-17`. */
  readonly today: () => string;
  readonly history?: History;
  readonly now?: () => Date;
  /** The lock's places: the files a fact about the project rests on are read as the read hand would read them. */
  readonly places?: Places;
  /** Where they are read, when the project is not on this computer. */
  readonly disk?: Disk;
  /** Done once what was in the home before the turn is kept, or once the signal ends the wait: a note is a change of its own. */
  readonly ready?: (signal: AbortSignal) => Promise<void>;
  /** Why no note is written or let go of now. */
  readonly shut?: () => string | undefined;
}

/** What the files a note names hold, for a project that lies elsewhere. */
async function readFrom(disk: Disk | undefined, raw: unknown): Promise<Pick<Parameters<typeof checkNote>[1], 'read'>> {
  const { files } = (raw ?? {}) as { readonly files?: unknown };
  if (disk === undefined || !Array.isArray(files)) return {};
  const read = new Map<string, { path: string; said: string; opened: Opened }>();
  for (const file of files) {
    if (typeof file !== 'string' || file === '') continue;
    try {
      const path = await disk.at(file);
      read.set(file, { path, said: disk.named(path), opened: await disk.open(path, 64 * 1024 * 1024) });
    } catch (error) {
      read.set(file, { path: file, said: file, opened: { kind: 'refused', why: error instanceof Error ? error.message : String(error) } });
    }
  }
  return { read };
}
/** The files of notes a session is told of. */
const filesOf = ({ home, project }: Pick<MemorySetup, 'home' | 'project'>): string[] => (['person', 'together', 'project'] as const).map((about: About) => notesFileOf(home, about, project));

/** The note a call of `remember` wrote, by what came back; empty when it wrote none. */
export const notedIn = (result: string): string => (result.startsWith('Noted in ') ? result.slice(result.indexOf('\n') + 1) : '');
/** The lines a call of `note.drop` took out, by what came back. */
export const droppedIn = (result: string): string[] => (result.startsWith('Let go: ') ? result.split('\n').slice(1) : []);

export function rememberHand(setup: MemorySetup): Hand {
  return {
    name: 'remember',
    description:
      'Keep a note that every later session will see: what the person told you (fact), decided (decision) or corrected (correction, with its reason), quoting their own words; or what you found out about this project (environment), naming the files that show it. They can read and delete every note.',
    parameters: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: [...NOTE_KINDS] },
        about: { type: 'string', enum: ['person', 'together', 'project'], description: 'together: how you and they work.' },
        note: { type: 'string', description: `One line, at most ${String(NOTE_CHARACTERS)} characters.` },
        quote: { type: 'string', description: 'Their words, exactly as said in this session: for all but environment.' },
        files: { type: 'array', items: { type: 'string' }, description: 'For environment.' },
      },
      required: ['kind', 'about', 'note'],
      additionalProperties: false,
    },
    concurrent: false,
    async run(raw, ctx): Promise<HandResult> {
      await setup.ready?.(ctx.signal);
      if (ctx.signal.aborted) return { ok: false, text: 'Not kept: stopped before it began.' };
      const shut = setup.shut?.();
      if (shut !== undefined) return { ok: false, text: `Not kept: ${shut}` };
      const checked = checkNote(raw, { ...(await readFrom(setup.disk, raw)), home: setup.home, project: setup.project, session: setup.session, lines: setup.lines(), today: setup.today(), ...(setup.places === undefined ? {} : { places: setup.places }) });
      if ('why' in checked) return { ok: false, text: `Not kept: ${checked.why}` };
      const { note } = checked;
      const file = notesFileOf(setup.home, checked.about, setup.project);
      const kept = keepNote(file, note, filesOf(setup));
      if ('already' in kept) return { ok: true, text: `Already noted in ${kept.in}${kept.already.text === note.text ? '.' : `: ${kept.already.text}`}` };
      await setup.history?.keep(`remember (${note.kind}): ${note.text}`);
      return { ok: true, text: `Noted in ${file}:\n${kept.line}` };
    },
  };
}

/**
 * Lets a note go. Which one no longer holds is the model's to judge: it has the project in front of it. What the person
 * wrote, or corrected it in, is theirs: they are asked. Nothing is lost by it: the line goes where tidying puts those it
 * retires, and the history takes the change back.
 */
export function dropHand(setup: Pick<MemorySetup, 'home' | 'project' | 'history' | 'now' | 'ready' | 'shut'> & { readonly lock: Lock }): Hand {
  return {
    name: 'note.drop',
    description: 'Take out a note that no longer holds. The person sees it and can put it back; one they wrote, or a correction of theirs, goes only with their yes.',
    parameters: {
      type: 'object',
      properties: { note: { type: 'string', description: 'What it says, word for word.' }, why: { type: 'string', description: 'What shows that it no longer holds, in a line.' } },
      required: ['note', 'why'],
      additionalProperties: false,
    },
    concurrent: false,
    async run(raw, ctx): Promise<HandResult> {
      const { note, why } = raw as { note?: unknown; why?: unknown };
      if (typeof note !== 'string' || squash(note) === '') return { ok: false, text: 'Not dropped: give the note.' };
      if (typeof why !== 'string' || squash(why) === '') return { ok: false, text: 'Not dropped: say why.' };
      const shut = setup.shut?.();
      if (shut !== undefined) return { ok: false, text: `Not dropped: ${shut}` };
      const { found, theirs } = linesOfNote(filesOf(setup), note);
      if (found.length === 0) return { ok: false, text: 'Not dropped: no note told in this project says this word for word; recall shows them as they stand.' };
      const text = readNote(found[0]!.row)?.text ?? found[0]!.row.replace(/^[-*] /, '');
      const decision = await setup.lock.check({ kind: 'note', text, theirs }, ctx.signal);
      await ctx.gate(toGate(decision));
      if (!decision.allow) return { ok: false, text: `Not dropped: ${decision.note ?? 'The lock said no.'}` };
      await setup.ready?.(ctx.signal);
      if (ctx.signal.aborted) return { ok: false, text: 'Not dropped: stopped before it began.' };
      // What changed by hand and was not kept yet is a change of its own: taking this one back leaves it.
      const { made } = await ownChange(setup.history, 'changes found before a note was let go', () => letGo(setup.home, found), (went) => (went ? `note.drop (${readNote(found[0]!.row)?.kind ?? 'note'}): ${text} (${squash(why)})` : undefined));
      const at = (setup.now?.() ?? new Date()).toISOString();
      if (made) for (const { file, row } of found) if (!holdsKey(row)) keepGrowth(setup.home, { kind: 'cut', at, of: 'note', by: 'agent', line: row.trim(), ...aboutOf(setup.home, file, copyAt(setup.home, setup.project)?.of ?? setup.project), ...(holdsKey(why) ? {} : { why: squash(why) }) });
      return made ? { ok: true, text: `Let go: no later session is told it.\n${found.map(({ row }) => row.trimEnd()).join('\n')}` } : { ok: false, text: 'Not dropped: it was changed meanwhile.' };
    },
  };
}
