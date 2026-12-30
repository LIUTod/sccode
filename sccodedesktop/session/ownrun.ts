/**
 * Commands the person runs from the input themselves (`!npm test`), in their own shell and in the project. They are the
 * person's own act, as in a terminal of theirs: nothing is asked, no mode refuses them and nothing shuts them in. They
 * run beside the turns, for as long as they take, until they end, the person stops them, or the session closes. Each is
 * two lines of the record, and a fact for the model (`owncommands.ts`).
 */

import { personsCommand, type Environment, type ShellSetup, type Way } from '@sccode/hands';
import { Unsure, type CommandEndFact, type CommandFact, type Line } from '@sccode/home/format';

export interface OwnRuns {
  /** Runs one; its name in the record. */
  run(command: string): string;
  /** The person stops one, with everything it started; false when it is not running. */
  stop(id: string): boolean;
  /** What one that runs has printed so far, its end; undefined when it is not running. */
  printed(id: string): string | undefined;
  /** Ends them all, their ends in the record. */
  close(): Promise<void>;
}

type Draft<F> = F extends { readonly at: string } ? Omit<F, 'at'> : never;

/** How much of what a running one has printed is held for the model. */
const HELD = 4000;

export function openOwnRuns(setup: {
  readonly project: string;
  readonly files: string;
  readonly shell: string;
  readonly env?: Environment;
  /** The project lies on a server, and so its commands run there. */
  readonly far?: ShellSetup['far'];
  /** How the servers the session is joined to are reached. */
  readonly way?: () => Way | undefined;
  readonly lines: () => readonly Line[];
  readonly write: (fact: Draft<CommandFact> | Draft<CommandEndFact>) => void;
  /** An end the record could not take: it is written when it can be. */
  readonly owed: (fact: Draft<CommandEndFact>) => void;
  /** What one prints, as it comes. */
  readonly heard: (id: string, text: string) => void;
}): OwnRuns {
  const running = new Map<string, { readonly controller: AbortController; by: 'person' | 'app'; printed: string; readonly ended: Promise<void> }>();
  let last = setup.lines().reduce((most, line) => (line.kind === 'command' ? Math.max(most, Number(line.id.slice(1)) || 0) : most), 0);

  const stop = (id: string, by: 'person' | 'app'): boolean => {
    const one = running.get(id);
    if (one === undefined || one.controller.signal.aborted) return false;
    one.by = by;
    one.controller.abort();
    return true;
  };

  const over = (end: Draft<CommandEndFact>): void => {
    try {
      setup.write(end);
    } catch {
      // The record cannot be written now (a full disk, or taken over).
      setup.owed(end);
    }
  };
  const couldNot = (error: unknown): string => `(could not run: ${error instanceof Error ? error.message : String(error)})`;

  return {
    run(command) {
      const id = `p${String((last += 1))}`;
      try {
        setup.write({ kind: 'command', id, command, cwd: setup.project, by: 'person' });
      } catch (error) {
        // In the record all the same, and not run: without an end it would stand there as running.
        if (error instanceof Unsure) over({ kind: 'command-end', id, ok: false, text: couldNot(error) });
        throw error;
      }
      const began = Date.now();
      const controller = new AbortController();
      const ended = personsCommand(command, {
        cwd: setup.project,
        files: setup.files,
        shell: setup.shell,
        ...(setup.env === undefined ? {} : { env: setup.env }),
        ...(setup.far === undefined ? {} : { far: setup.far }),
        way: setup.way?.(),
        name: id,
        signal: controller.signal,
        live(text) {
          const one = running.get(id);
          if (one !== undefined) one.printed = (one.printed + text).slice(-HELD);
          setup.heard(id, text);
        },
      })
        .catch((error: unknown) => ({ ok: false, text: couldNot(error), file: undefined }))
        .then((result) => {
          const by = controller.signal.aborted ? running.get(id)?.by : undefined;
          over({ kind: 'command-end', id, ok: result.ok, ...(result.text === undefined ? {} : { text: result.text }), ...(result.file === undefined ? {} : { file: result.file }), ms: Date.now() - began, ...(by === undefined ? {} : { stopped: by }) });
          // Only now: what is missing in the record is written before this end, and one that does not run is taken there for lost.
          running.delete(id);
        });
      running.set(id, { controller, by: 'person', printed: '', ended });
      return id;
    },
    stop: (id) => stop(id, 'person'),
    printed: (id) => running.get(id)?.printed,
    async close() {
      const all = [...running];
      for (const [id] of all) stop(id, 'app');
      await Promise.all(all.map(([, one]) => one.ended));
    },
  };
}
