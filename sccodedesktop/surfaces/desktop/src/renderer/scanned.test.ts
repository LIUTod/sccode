import { describe, expect, it } from 'vitest';

import { commandsOn } from '@sccode/session/owncommands';

import { turnsThatChanged } from './changed.ts';
import { metersOf, purseOf } from './meters.ts';
import { commandsIn } from './ownrun.ts';
import { scanned } from './scanned.ts';
import { standInsIn } from './standin.ts';
import type { Line } from './store.ts';
import { switchesIn } from './switches.ts';
import { unseenIn } from './unseen.ts';

const line = (n: number, fact: object): Line => ({ line: n, at: '2026-12-20T00:00:00.000Z', ...fact }) as Line;
const said = (n: number): Line => line(n, { kind: 'said', who: 'person', text: String(n) });

describe('what is read out of a record line by line', () => {
  const read: number[] = [];
  const total = scanned(() => ({ n: 0 }), (seen, one) => {
    read.push(one.line);
    seen.n += 1;
  });

  it('goes on with the lines added, reading none again; asked again with the same lines, none at all', () => {
    let lines: readonly Line[] = [said(0), said(1), said(2)];
    expect(total(lines).n).toBe(3);
    expect(total(lines).n).toBe(3);
    lines = [...lines, said(3)];
    expect(total(lines).n).toBe(4);
    expect(read).toEqual([0, 1, 2, 3]);
  });

  it('begins again with other lines: fewer, or fetched anew', () => {
    const lines = [said(0), said(1), said(2)];
    expect(total(lines).n).toBe(3);
    expect(total(lines.slice(0, 1)).n).toBe(1);
    expect(total([lines[0]!, said(1), said(2)]).n).toBe(3);
    expect(total([]).n).toBe(0);
  });
});

/** A record with everything in it these look for, each kind more than once and in more than one order. */
const record: readonly Line[] = [
  { kind: 'session', id: 's' },
  { kind: 'set', what: 'model', to: 'main (large)' },
  { kind: 'snapshot', turn: 1, edge: 'start', tree: 'a' },
  { kind: 'turn-start', n: 1, after: 0, by: 'person' },
  { kind: 'said', who: 'person', text: 'x', parts: [{ type: 'image', path: 'files/1.png', name: 'one.png' }] },
  { kind: 'model', in: 10, out: 5, cacheRead: 100, ms: 900, firstMs: 300, unseen: [{ path: 'files/1.png', why: 'large' }] },
  { kind: 'said', who: 'agent', parts: [], model: 'main (large)' },
  { kind: 'result', call: 'c1', ok: true, changed: [{ path: '/p/a.ts' }, { path: '/p/b.ts' }] },
  { kind: 'set', what: 'budget', to: { tokens: 5000, from: 7 } },
  { kind: 'model', in: 10, out: 50, cacheRead: 100, ms: 1900, standIn: { error: 'gone' } },
  { kind: 'result', call: 'c2', ok: true, changed: [{ path: '/p/a.ts' }] },
  { kind: 'turn-end', n: 1, reason: 'done' },
  { kind: 'snapshot', turn: 1, edge: 'end', tree: 'b' },
  { kind: 'set', what: 'model', to: 'quick (fast)' },
  { kind: 'set', what: 'model', to: 'main (large)' },
  { kind: 'set', what: 'model', to: 'quick (fast)' },
  { kind: 'snapshot', turn: 2, edge: 'start', tree: 'b' },
  { kind: 'turn-start', n: 2, after: 1, by: 'person' },
  { kind: 'model', in: 7, out: 0, ms: 20, noStandIn: { why: 'pictures' } },
  { kind: 'forgot' },
  { kind: 'model', in: 7, out: 9, ms: 700, firstMs: 100 },
  { kind: 'turn-end', n: 2, reason: 'done' },
  { kind: 'snapshot', turn: 2, edge: 'end', tree: 'b' },
  { kind: 'made', turn: 2, files: ['/out/report.pdf'] },
  { kind: 'command', id: 'p1', command: 'npm run dev', cwd: '/p', by: 'person' },
  { kind: 'edit', by: 'person', changed: [{ path: '/p/a.ts', before: 'files/1', after: 'files/2' }] },
  { kind: 'turn-start', n: 3, after: 2, by: 'person' },
  { kind: 'set', what: 'budget', to: { tokens: 9000, from: 2 } },
  { kind: 'command', id: 'p2', command: 'npm test', cwd: '/p', by: 'person' },
  { kind: 'edit', by: 'person', changed: [{ path: '/p/c.ts', after: 'files/3' }] },
  { kind: 'result', call: 'c3', ok: true, changed: [{ path: '/p/c.ts' }] },
  { kind: 'command-end', id: 'p2', ok: false, text: '1 failed', ms: 3200 },
  { kind: 'model', in: 3, out: 3, cacheWrite: 4, ms: 60, firstMs: 10 },
  { kind: 'turn-end', n: 3, reason: 'done' },
  { kind: 'undo', to: 1 },
  { kind: 'command-end', id: 'p1', ok: true, text: 'stopped', ms: 90_000 },
  { kind: 'command', id: 'p3', command: 'git status', cwd: '/p', by: 'person' },
].map((fact, n) => line(n, fact));

describe('read line by line as they come, each says the same as read whole', () => {
  const each = {
    turnsThatChanged: (lines: readonly Line[]) => [...turnsThatChanged(lines, lines.length % 2 === 0)],
    metersOf: (lines: readonly Line[]) => metersOf(lines, 1000),
    purseOf,
    switchesIn: (lines: readonly Line[]) => [...switchesIn(lines)],
    unseenIn: (lines: readonly Line[]) => [...unseenIn(lines)],
    standInsIn: (lines: readonly Line[]) => [...standInsIn(lines)],
    commandsIn: (lines: readonly Line[]) => [...commandsIn(lines)],
  };
  for (const [name, of] of Object.entries(each))
    it(name, () => {
      let lines: readonly Line[] = [];
      for (const one of record) {
        lines = [...lines, one];
        const anew = lines.map((had) => ({ ...had })) as unknown as readonly Line[];
        expect(JSON.stringify(of(lines))).toBe(JSON.stringify(of(anew)));
      }
      expect(JSON.stringify(of(lines))).not.toBe(JSON.stringify(of([])));
    });
});

it('the commands the person ran: those the record tells of, each with the turn it was begun in; one that changed nothing stays the same object', () => {
  const at = record.findIndex((one) => one.kind === 'command' && one.id === 'p2');
  const before = [...commandsIn(record.slice(0, at + 1))];
  expect(before.map(({ id, turn, during, end }) => [id, turn, during, end?.text])).toEqual([['p1', 2, false, undefined], ['p2', 3, true, undefined]]);
  const after = [...commandsIn(record)];
  expect(after.map(({ id, turn, during, end }) => [id, turn, during, end?.text])).toEqual([['p1', 2, false, 'stopped'], ['p2', 3, true, '1 failed'], ['p3', 1, false, undefined]]);
  const more = [...commandsIn([...record, line(record.length, { kind: 'set', what: 'mode', to: 'trusted' })])];
  expect(more.every((one, n) => one === after[n])).toBe(true);
  // Those on the branch it stands on, as the model is told of them.
  expect(after.filter((one) => one.turn < 2)).toEqual(commandsOn(record));
});
