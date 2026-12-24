/** Which turns used a skill, which wrote it, and when the ones that used it went clearly worse. */

import { describe, expect, it } from 'vitest';

import type { Line } from '@sccode/home/format';

import { brokenSince, byChance, clearlyWorse, LEAST_USES, noLongerWorks, skillTouches, type RanIn } from './skills.ts';

const at = '2026-12-01T09:00:00.000Z';
/** A record of one turn per list of calls. */
function record(...turns: { tool: string; args: unknown; parent?: string }[][]): Line[] {
  const facts: object[] = [{ kind: 'session', at, format: 1, id: 's1', project: '/p', app: 'test', parent: null, from: null }];
  turns.forEach((calls, k) => {
    facts.push({ kind: 'turn-start', at, n: k + 1, after: k, by: 'person' });
    calls.forEach((call, c) => facts.push({ kind: 'call', at, id: `c${String(k + 1)}.${String(c)}`, ...call }));
    facts.push({ kind: 'turn-end', at, n: k + 1, reason: 'done' });
  });
  return facts.map((fact, line) => ({ ...fact, line })) as unknown as Line[];
}
const touched = (...turns: { tool: string; args: unknown }[][]) => [...skillTouches(record(...turns), '.sccode/skills/')].map(([turn, { used, wrote }]) => ({ turn, used: [...used], wrote: [...wrote] }));

describe('the turns that used a skill', () => {
  it('its SKILL.md read, or a script of its run, by any hand', () => {
    expect(
      touched(
        [{ tool: 'read', args: { path: '/Users/me/.sccode/skills/release notes/SKILL.md' } }],
        [{ tool: 'shell', args: { command: 'python3 ~/.sccode/skills/tidy/run.py --all | tail' } }],
        [{ tool: 'python', args: { code: 'import subprocess\nsubprocess.run(["/Users/me/.sccode/skills/tidy/run.sh"])' } }],
        [{ tool: 'shell', args: { command: 'type C:\\Users\\王小明\\.sccode\\skills\\tidy\\SKILL.md' } }],
      ),
    ).toEqual([
      { turn: 1, used: ['release notes'], wrote: [] },
      { turn: 2, used: ['tidy'], wrote: [] },
      { turn: 3, used: ['tidy'], wrote: [] },
      { turn: 4, used: ['tidy'], wrote: [] },
    ]);
  });

  it('not one that only looked at the folder, read another file, or a project\'s own skills', () => {
    expect(
      touched([
        { tool: 'shell', args: { command: 'ls ~/.sccode/skills/tidy/' } },
        { tool: 'read', args: { path: '/Users/me/.sccode/skills/tidy/notes.txt' } },
        { tool: 'read', args: { path: '/work/app/skills/tidy/SKILL.md' } },
        { tool: 'shell', args: { command: 'cd ~/.sccode/skills/tidy && ./run.sh' } },
      ]),
    ).toEqual([]);
  });

  it('writing it is not using it: a turn that does both says nothing about how it goes', () => {
    expect(
      touched(
        [{ tool: 'write', args: { path: '/Users/me/.sccode/skills/tidy/SKILL.md', content: 'x' } }, { tool: 'shell', args: { command: 'sh /Users/me/.sccode/skills/tidy/run.sh' } }],
        [{ tool: 'shell', args: { command: "cat > ~/.sccode/skills/draw/SKILL.md <<'EOF'\n---\nEOF" } }],
      ),
    ).toEqual([
      { turn: 1, used: [], wrote: ['tidy'] },
      { turn: 2, used: [], wrote: ['draw'] },
    ]);
  });
});

describe('clearly worse', () => {
  it('how often luck alone would do it', () => {
    expect(byChance(0, 8, 0.1)).toBe(1);
    expect(byChance(1, 1, 0.25)).toBeCloseTo(0.25, 10);
    expect(byChance(3, 8, 0.1)).toBeCloseTo(0.0381, 3);
    expect(byChance(4, 8, 0.1)).toBeCloseTo(0.005, 3);
  });

  it('not before enough uses, not for one or two bad turns, not when the others go as badly', () => {
    expect(clearlyWorse({ turns: LEAST_USES - 1, bad: 7 }, { turns: 40, bad: 2 })).toBe(false);
    expect(clearlyWorse({ turns: 8, bad: 2 }, { turns: 40, bad: 0 })).toBe(false);
    expect(clearlyWorse({ turns: 8, bad: 4 }, { turns: 40, bad: 16 })).toBe(false);
    expect(clearlyWorse({ turns: 8, bad: 3 }, { turns: 40, bad: 4 })).toBe(false);
    expect(clearlyWorse({ turns: 8, bad: 4 }, { turns: 40, bad: 4 })).toBe(true);
    // Nothing to compare with says nothing.
    expect(clearlyWorse({ turns: 8, bad: 6 }, { turns: 3, bad: 0 })).toBe(false);
  });
});

describe('scripts that no longer work', () => {
  /** `x` broke, `?` failed, `.` worked, one a turn; a space begins the next day. */
  const turns = (text: string): RanIn[] => text.split(' ').flatMap((day, k) => [...day].map((mark) => ({ day: `2026-12-0${String(k + 1)}`, went: mark === 'x' ? 'broke' as const : mark === '?' ? 'failed' as const : 'worked' as const })));

  it('three turns in a row, whatever the errors say, while it has never worked', () => {
    expect(noLongerWorks(turns('xx'))).toBe(false);
    expect(noLongerWorks(turns('xxx'))).toBe(true);
    expect(noLongerWorks(turns('x?x'))).toBe(true);
    expect(noLongerWorks(turns(''))).toBe(false);
  });

  it('one that has worked: only by errors of its own, and not within one day', () => {
    expect(noLongerWorks(turns('.xxxxx'))).toBe(false);
    expect(noLongerWorks(turns('..xx x'))).toBe(true);
    expect(noLongerWorks(turns('. ??? ???'))).toBe(false);
    expect(noLongerWorks(turns('.xx .x'))).toBe(false);
    expect(brokenSince(turns('.xx? x')).length).toBe(3);
  });
});
