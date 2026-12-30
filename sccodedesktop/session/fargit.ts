/**
 * Git asked on a server. Every question goes there and back, so what is asked in one breath about one folder is one
 * command, whose answers are told apart by a mark of its own.
 */

import { randomBytes } from 'node:crypto';

import { FarError, given, quoted, type FarMachine } from '@sccode/hands';

import { LOOK, LOOK_ENV, type Round } from './gitlook.ts';

export interface Answered {
  /** Null: it was not over in time. */
  readonly code: number | null;
  readonly out: Buffer;
}
interface Question {
  readonly args: readonly string[];
  readonly input: string | undefined;
  readonly env: Readonly<Record<string, string>>;
  readonly answer: (its: Answered) => void;
  readonly fail: (error: unknown) => void;
}
export interface Asking {
  readonly input?: string;
  readonly env?: Readonly<Record<string, string>>;
  readonly round?: Round;
}

const GIT_MS = 15_000;
/** What is given for a question that is not answered. */
export const UNANSWERED: Answered = { code: null, out: Buffer.alloc(0) };

/** Refused when the server is not reached, or the connection ends before the answer: that is not "nothing is there". */
export function gitAsked(machine: FarMachine): (folder: string, args: readonly string[], more?: Asking) => Promise<Answered> {
  const waiting = new Map<string, Question[]>();
  const send = async (folder: string, its: readonly Question[]): Promise<void> => {
    const mark = randomBytes(12).toString('hex');
    const lines = its.map(({ args, input, env }) => {
      const command = [...Object.entries(env).map(([name, value]) => `${name}=${quoted(value)}`), 'git', ...[...LOOK, ...args].map(quoted)].join(' ');
      return `${input === undefined ? '' : given(input)}${command} 2>/dev/null${input === undefined ? ' </dev/null' : ''}\nprintf '\\n${mark} %s\\n' "$?"`;
    });
    const { code, out } = await machine.ask(lines.join('\n'), folder, { env: LOOK_ENV, ms: GIT_MS });
    let from = 0;
    for (const one of its) {
      const end = out.indexOf(`\n${mark} `, from);
      const line = end < 0 ? -1 : out.indexOf('\n', end + 1);
      if (line >= 0) {
        one.answer({ code: Number(out.subarray(end + mark.length + 2, line).toString('latin1')), out: out.subarray(from, end) });
        from = line + 1;
      } else if (code === undefined) one.fail(new FarError('gone', 'the connection ended'));
      else one.answer(UNANSWERED);
    }
  };
  return (folder, args, { input, env = {}, round } = {}) =>
    new Promise((done, fail) => {
      if (round?.ended !== undefined) return done(UNANSWERED);
      const mine: Question = { args, input, env, answer: (its) => done(round?.ended === undefined ? its : UNANSWERED), fail };
      const had = waiting.get(folder);
      if (had !== undefined) return void had.push(mine);
      const all = [mine];
      waiting.set(folder, all);
      setImmediate(() => {
        waiting.delete(folder);
        send(folder, all).catch((error: unknown) => all.forEach((one) => one.fail(error)));
      });
    });
}
