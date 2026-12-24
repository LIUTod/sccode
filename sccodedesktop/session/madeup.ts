/**
 * A home with a life made up, for the window's self-test (`surfaces/desktop/selftest-seed/growth.mjs`): records, notes
 * and skills written the way sccode writes them, and what follows from them (trials begun and judged, a skill set
 * aside) done by the host's own code, under a clock of its own. Nothing in the product uses it.
 */

import { appendFileSync, existsSync, mkdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import type { Fact } from '@sccode/home/format';
import { localZone, openHistory, openHome, openWriter, sessionFolder, type History, type Home } from '@sccode/home/store';
import type { Model } from '@sccode/kernel';

import { writtenIn } from './aside.ts';
import { growth } from './requests/growth.ts';
import { APP_SEED, type Session } from './session.ts';

export interface MadeUp {
  readonly home: Home;
  readonly history: History;
  /** Moves its clock; what is kept in the history from then on carries that moment. */
  to(at: Date): void;
  /** What the model answers the next time it is asked for a new seed. */
  answer(draft: { readonly seed: string; readonly lines: readonly { readonly line: string; readonly notes: readonly number[] }[]; readonly why: string } | { readonly seed: null; readonly why: string }): void;
  /** The person writes the seed themselves, at that moment; the host's beat after it sees it. */
  edit(at: Date, seed: string): Promise<void>;
  /** The host's beat after a turn ended, at that moment. */
  beat(at: Date): Promise<void>;
  /** A session of the person's, a turn every four minutes; `bad`: turns they stopped; `use`, `write`: turns that read or wrote `skill`; `run`: turns that ran its script, and what it printed (with its exit code when it failed); `back`: the turn they went back to at the end. */
  session(id: string, from: Date, turns: readonly string[], did?: { readonly bad?: readonly number[]; readonly skill?: string; readonly use?: readonly number[]; readonly write?: readonly number[]; readonly run?: Readonly<Record<number, string>>; readonly back?: number }): string;
  /** A skill as the agent left it in a turn (`<session>#<turn>`): its files, or none when it was removed. */
  skill(at: Date, name: string, files: Readonly<Record<string, string>> | null, from: string): Promise<void>;
  /** A note as `remember` writes it, `from` being `<session>#<turn>`. */
  note(at: Date, file: string, kind: string, text: string, said: string, from: string): Promise<void>;
  close(): void;
}

const day = (at: Date): string => `${String(at.getFullYear())}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;

export function madeUp(root: string, project: string, began: Date): MadeUp {
  let clock = began;
  const now = (): Date => clock;
  // Git dates what it keeps by these.
  const dated = ['GIT_AUTHOR_DATE', 'GIT_COMMITTER_DATE'] as const;
  const to = (at: Date): void => {
    clock = at;
    for (const name of dated) process.env[name] = at.toISOString();
  };
  to(began);
  const home = openHome(root, APP_SEED);
  utimesSync(home.seed, began, began);
  const history = openHistory(home);
  const answers: object[] = [];
  const model: Model = {
    ask: async () => ({ said: [{ type: 'text', text: JSON.stringify(answers.shift()) ?? '' }], calls: [], cost: { in: 2100, out: 240 }, finish: 'end' }),
  };
  const area = growth({ home, setup: { timeZone: localZone() }, history, now, tell: () => undefined, sessions: () => [], model: () => ({ name: 'main', model }), confinement: { working: true } });
  return {
    home,
    history,
    to,
    answer: (draft) => void answers.push(draft),
    async edit(at, seed) {
      to(at);
      writeFileSync(home.seed, seed);
      utimesSync(home.seed, at, at);
      await area.beat!(at);
    },
    async beat(at) {
      to(at);
      area.heard!({} as Session, { kind: 'turn', running: false });
      await area.beat!(at);
    },
    session(id, from, turns, { bad = [], skill = '', use = [], write = [], run = {}, back } = {}) {
      const at = (minutes: number): string => new Date(from.getTime() + minutes * 60_000).toISOString();
      const file = join(home.skills, skill, 'SKILL.md');
      const writer = openWriter(home, id, { kind: 'session', at: at(0), format: 1, id, project, app: 'selftest', parent: null, from: null } as Fact);
      turns.forEach((words, k) => {
        const n = k + 1;
        const start = k * 4 + 1;
        writer.append({ kind: 'turn-start', at: at(start), n, after: k, by: 'person' });
        writer.append({ kind: 'said', at: at(start), who: 'person', text: words });
        if (use.includes(n)) writer.append({ kind: 'call', at: at(start + 1), id: `c${String(n)}.1`, tool: 'read', args: { path: file } });
        if (write.includes(n)) writer.append({ kind: 'call', at: at(start + 1), id: `c${String(n)}.1`, tool: 'write', args: { path: file, content: '' } });
        const printed = run[n];
        if (printed !== undefined) {
          writer.append({ kind: 'call', at: at(start + 1), id: `c${String(n)}.2`, tool: 'shell', args: { command: join(home.skills, skill, 'run.sh') } });
          writer.append({ kind: 'result', at: at(start + 1), call: `c${String(n)}.2`, ok: !printed.includes('(exit code '), text: printed });
        }
        writer.append({ kind: 'model', at: at(start + 1), in: 5200, out: 640 });
        writer.append({ kind: 'said', at: at(start + 2), who: 'agent', text: '已完成。' });
        writer.append({ kind: 'turn-end', at: at(start + 3), n, ...(bad.includes(n) ? { reason: 'stopped' as const, by: 'person' as const } : { reason: 'done' as const }) });
      });
      if (back !== undefined) writer.append({ kind: 'undo', at: at(turns.length * 4), to: back, by: 'person' });
      writer.close();
      // As old as what is in it: how long a session has been quiet goes by when its record was last written.
      const ended = new Date(from.getTime() + turns.length * 4 * 60_000);
      utimesSync(sessionFolder(home, id).records, ended, ended);
      return id;
    },
    async skill(at, name, files, from) {
      to(at);
      const folder = join(home.skills, name);
      if (files === null) rmSync(folder, { recursive: true });
      else {
        mkdirSync(folder, { recursive: true });
        for (const [file, text] of Object.entries(files)) writeFileSync(join(folder, file), text);
      }
      const [session = '', turn] = from.split('#');
      await history.keep(writtenIn(Number(turn), session));
    },
    async note(at, file, kind, text, said, from) {
      to(at);
      const path = join(home.notes, file);
      mkdirSync(dirname(path), { recursive: true });
      if (!existsSync(path)) writeFileSync(path, '');
      appendFileSync(path, `- ${day(at)} · ${kind} · ${text} · said "${said}" · from ${from}\n`);
      await history.keep(`remember (${kind}): ${text}`);
    },
    close() {
      area.close!();
      for (const name of dated) delete process.env[name];
    },
  };
}
