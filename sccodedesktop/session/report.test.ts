/** What happened while the person was away: the turns since, how they ended, and what waits on the person. */

import { describe, expect, it } from 'vitest';

import type { Fact, Line } from '@sccode/home/format';

import { endedBy } from './allowance.ts';
import { whileAway } from './report.ts';

type Draft = Fact extends infer F ? (F extends Fact ? Omit<F, 'at'> & { at: string } : never) : never;
const record = (...facts: Draft[]): Line[] => facts.map((fact, line) => ({ ...fact, line }) as Line);
const at = (hour: number, minute = 0): string => new Date(Date.UTC(2026, 11, 17, hour, minute)).toISOString();

describe('while away', () => {
  it('turns since the moment, how each ended, what it changed, and what was refused for want of a yes', () => {
    const lines = record(
      { kind: 'turn-start', at: at(18), n: 1, after: 0, by: 'person' },
      { kind: 'turn-end', at: at(18, 5), n: 1, reason: 'done' },
      { kind: 'turn-start', at: at(23), n: 2, after: 1, by: 'schedule' },
      { kind: 'call', at: at(23, 1), id: 'c2.1', tool: 'edit', args: { path: 'a.ts' } },
      { kind: 'gate', at: at(23, 1), call: 'c2.1', allow: true, by: 'rule', rule: 'writable' },
      { kind: 'result', at: at(23, 1), call: 'c2.1', ok: true, changed: [{ path: '/p/a.ts', after: 'files/x' }] },
      { kind: 'call', at: at(23, 2), id: 'c2.2', tool: 'shell', args: { command: 'git push' } },
      { kind: 'gate', at: at(23, 2), call: 'c2.2', allow: false, by: 'rule', rule: 'no-one-to-ask', note: "Needs the person's yes, and no one can be asked now: reaches beyond this computer: git push" },
      { kind: 'result', at: at(23, 2), call: 'c2.2', ok: false },
      { kind: 'turn-end', at: at(23, 9), n: 2, reason: 'budget' },
      { kind: 'turn-start', at: at(23, 30), n: 3, after: 2, by: 'schedule' },
    );
    expect(whileAway(lines, at(22))).toEqual({
      turns: [
        { n: 2, by: 'schedule', state: 'budget', started: at(23), ended: at(23, 9), changed: 1 },
        { n: 3, by: 'schedule', state: 'running', started: at(23, 30), changed: 0 },
      ],
      refused: [{ turn: 2, call: 'c2.2', tool: 'shell', args: { command: 'git push' }, why: 'reaches beyond this computer: git push' }],
      running: true,
    });
    // Ended by the day's limit for all scheduled tasks, not by its own budget.
    const limited = lines.flatMap((line) => (line.kind === 'turn-end' && line.n === 2 ? [{ kind: 'said', at: line.at, who: 'app', text: endedBy(300_000), line: 0 } as Line, line] : [line])).map((line, at) => ({ ...line, line: at }));
    expect(whileAway(limited, at(20)).turns.find((turn) => turn.n === 2)).toMatchObject({ state: 'budget', capped: true });
    expect(whileAway(lines, at(23, 40)).turns).toEqual([{ n: 3, by: 'schedule', state: 'running', started: at(23, 30), changed: 0 }]);
  });
});
