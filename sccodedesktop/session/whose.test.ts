/** Whose a change was, told from when the file was written and what of the session's ran then. */

import { describe, expect, it } from 'vitest';

import type { Line } from '@sccode/home/format';

import { runsIn, whose } from './whose.ts';

const SECOND = 1000;
const T0 = Date.parse('2026-01-01T10:00:00.000Z');
const at = (seconds: number): string => new Date(T0 + seconds * SECOND).toISOString();
/** Lines with the second each was written at. */
const record = (...facts: (readonly [number, object])[]): Line[] => facts.map(([second, fact], n) => ({ ...fact, line: n + 1, at: at(second) }) as unknown as Line);
const shell = (id: string, command: string, args: object = {}) => ({ kind: 'call', id, tool: 'shell', args: { command, ...args } });
const allowed = (call: string) => ({ kind: 'gate', call, allow: true, by: 'person' });
const result = (call: string, text = '') => ({ kind: 'result', call, ok: true, text });

const window = { from: T0, to: T0 + 600 * SECOND };
const NOW = T0 + 600 * SECOND;
const asked = (lines: Line[], second: number | undefined, names: readonly string[] = ['new.md'], jobs: Parameters<typeof runsIn>[0][number]['jobs'] = []) => whose({ ...(second === undefined ? {} : { written: { from: T0 + second * SECOND, to: T0 + second * SECOND } }), names, window }, runsIn([{ lines, jobs }], NOW));

describe('whose a change was', () => {
  const short = record([0, { kind: 'turn-start', n: 1 }], [10, shell('c1.1', 'make thing')], [11, result('c1.1')], [600, { kind: 'turn-end', n: 1 }]);
  const long = record([0, { kind: 'turn-start', n: 1 }], [10, shell('c1.1', 'npm test')], [100, result('c1.1', 'wrote report/new.md')], [600, { kind: 'turn-end', n: 1 }]);

  it('in the moment of a short command, its own; outside every one, not the session\'s', () => {
    expect(asked(short, 10.5)).toBe('ours');
    expect(asked(short, 9)).toBe('others');
    expect(asked(short, 12)).toBe('others');
  });

  it('while a long one ran: its own when it names the file, in what it was given or printed; else it cannot be told', () => {
    expect(asked(long, 50)).toBe('ours');
    expect(asked(long, 50, ['other.md'])).toBe('unclear');
    // Part of a longer name is not the name.
    expect(asked(long, 50, ['w.md'])).toBe('unclear');
    // A folder made then, named: what is in it.
    expect(asked(long, 50, ['a.txt', 'report'])).toBe('ours');
  });

  it('what it waited for the person to allow is no time it ran', () => {
    const waited = record([0, { kind: 'turn-start', n: 1 }], [10, shell('c1.1', 'npm test')], [200, allowed('c1.1')], [201, result('c1.1')]);
    expect(asked(waited, 100)).toBe('others');
    expect(asked(waited, 200.5)).toBe('ours');
    const refused = record([0, { kind: 'turn-start', n: 1 }], [10, shell('c1.1', 'npm test')], [200, { ...allowed('c1.1'), allow: false }], [201, result('c1.1')]);
    expect(asked(refused, 200.5)).toBe('others');
  });

  it('a background command runs until its own end; what it prints of a file is not that it made it', () => {
    const lines = record([0, { kind: 'turn-start', n: 1 }], [10, shell('c1.1', 'tsc --watch', { background: true })], [11, result('c1.1', 'Running in the background as job c1.1. new.md: 1 error')]);
    const job = (ended?: number) => [{ id: 'c1.1', ...(ended === undefined ? {} : { ended: { at: at(ended) } }) }];
    expect(asked(lines, 300, ['new.md'], job())).toBe('unclear');
    expect(asked(lines, 300, ['new.md'], job(200))).toBe('others');
    expect(asked(lines, 10.5, ['new.md'], job(200))).toBe('unclear');
  });

  it('what a command left running with & has no known end; nor has a terminal', () => {
    expect(asked(record([10, shell('c1.1', 'npm run dev > dev.log 2>&1 &')], [11, result('c1.1')]), 300)).toBe('unclear');
    expect(asked(record([10, shell('c1.1', 'a && b; curl "http://x/?a=1&b=2" 2>&1')], [11, result('c1.1')]), 300)).toBe('others');
    expect(asked(record([10, shell('c1.1', 'python x.py')], [11, result('c1.1', '(the shell exited; something it started is still running, and what it prints from now on is not collected)')]), 300)).toBe('unclear');
    // Followed until it ended: what was written after that is not its.
    const followed = record([10, shell('c1.1', 'npm run dev > dev.log 2>&1 &')], [11, result('c1.1')]);
    expect(asked(followed, 300, ['new.md'], [{ id: 'c1.1', moved: 'left' }])).toBe('unclear');
    expect(asked(followed, 300, ['new.md'], [{ id: 'c1.1', moved: 'left', ended: { at: at(200) } }])).toBe('others');
    expect(asked(followed, 10.5, ['new.md'], [{ id: 'c1.1', moved: 'left', ended: { at: at(200) } }])).toBe('ours');
    expect(asked(record([10, { kind: 'call', id: 'c1.1.1', parent: 'c1.1', tool: 'terminal.open', args: { command: 'npm run dev' } }], [11, result('c1.1.1')]), 300)).toBe('unclear');
  });

  it('the hands that write only what they record do not count; the person\'s own commands do', () => {
    expect(asked(record([10, { kind: 'call', id: 'c1.1', tool: 'write', args: { path: 'x' } }], [20, result('c1.1')]), 15)).toBe('others');
    expect(asked(record([10, { kind: 'command', id: 'p1', command: 'make new.md' }], [100, { kind: 'command-end', id: 'p1', ok: true }]), 50)).toBe('ours');
  });

  it('when its time does not tell: by all that ran in those turns', () => {
    expect(asked(short, undefined)).toBe('ours');
    expect(asked(long, undefined)).toBe('ours');
    expect(asked(long, undefined, ['other.md'])).toBe('unclear');
    expect(asked(record([0, { kind: 'turn-start', n: 1 }]), undefined)).toBe('others');
  });

  it('a call not ended runs still, and one cut off with sccode until it was opened again', () => {
    expect(asked(record([10, shell('c1.1', 'npm test')]), 300)).toBe('unclear');
  });
});
