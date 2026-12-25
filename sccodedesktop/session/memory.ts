/**
 * The hand that remembers: a note kept by the agent as it works. What may be kept, and where, is
 * `notes.ts`; what was said is found again by `recall.ts`.
 */

import { NOTE_KINDS, type Line } from '@sccode/home/format';
import type { History, Home } from '@sccode/home/store';
import type { Places } from '@sccode/hands';
import type { Hand, HandResult } from '@sccode/kernel';

import { checkNote, keepNote, NOTE_CHARACTERS, notesFileOf, type About } from './notes.ts';

export interface MemorySetup {
  readonly home: Home;
  readonly project: string;
  readonly session: string;
  /** This session's record, as it stands. */
  readonly lines: () => readonly Line[];
  /** Today's date as the person's calendar has it: `2026-12-17`. */
  readonly today: () => string;
  readonly history?: History;
  /** The lock's places: the files a fact about the project rests on are read as the read hand would read them. */
  readonly places?: Places;
  /** Done once what was in the home before the turn is kept, or once the signal ends the wait: a note is a change of its own. */
  readonly ready?: (signal: AbortSignal) => Promise<void>;
}

/** The note a call of `remember` wrote, by what came back; empty when it wrote none. */
export const notedIn = (result: string): string => (result.startsWith('Noted in ') ? result.slice(result.indexOf('\n') + 1) : '');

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
      const checked = checkNote(raw, { home: setup.home, project: setup.project, session: setup.session, lines: setup.lines(), today: setup.today(), ...(setup.places === undefined ? {} : { places: setup.places }) });
      if ('why' in checked) return { ok: false, text: `Not kept: ${checked.why}` };
      const { note } = checked;
      const file = notesFileOf(setup.home, checked.about, setup.project);
      const kept = keepNote(file, note, (['person', 'together', 'project'] as const).map((about: About) => notesFileOf(setup.home, about, setup.project)));
      if ('already' in kept) return { ok: true, text: `Already noted in ${kept.in}${kept.already.text === note.text ? '.' : `: ${kept.already.text}`}` };
      await setup.history?.keep(`remember (${note.kind}): ${note.text}`);
      return { ok: true, text: `Noted in ${file}:\n${kept.line}` };
    },
  };
}
