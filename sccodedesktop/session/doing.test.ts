/** What a session is doing now, told as its record grows. */

import { describe, expect, it } from 'vitest';

import type { Fact, Line } from '@sccode/home/format';

import { follow } from './doing.ts';

type Draft = Fact extends infer F ? (F extends Fact ? Omit<F, 'at'> & { at?: string } : never) : never;
function record() {
  const lines: Line[] = [];
  const at = (n: number): string => new Date(Date.UTC(2026, 11, 17, 10, n)).toISOString();
  return { lines, add: (...facts: Draft[]): void => facts.forEach((fact) => lines.push({ at: at(lines.length), ...fact, line: lines.length } as Line)), at };
}
const todo = (id: string, states: string, ok = true): Draft[] => [
  { kind: 'call', id, tool: 'todo', args: { items: [...states].map((state, n) => ({ text: `item ${String(n + 1)}`, state: state === 'x' ? 'done' : state === '>' ? 'doing' : 'todo' })) } },
  { kind: 'result', call: id, ok },
];

describe('following a session', () => {
  it('its turn, since when, and the step it is at; a script\'s own calls are not steps; nothing once it ended', () => {
    const { lines, add, at } = record();
    const seen = follow();
    expect(seen(lines)).toEqual({});
    add({ kind: 'turn-start', n: 1, after: 0, by: 'schedule' }, { kind: 'call', id: 'c1.1', tool: 'read', args: { path: '/p/a.ts' } });
    expect(seen(lines)).toEqual({ turn: { n: 1, by: 'schedule', since: at(0) }, step: { tool: 'read', args: { path: '/p/a.ts' } } });
    add({ kind: 'result', call: 'c1.1', ok: true }, { kind: 'call', id: 'c1.2', tool: 'shell', args: { command: 'pnpm test' } }, { kind: 'call', id: 'c1.2.1', parent: 'c1.2', tool: 'web.fetch', args: {} });
    expect(seen(lines).step).toEqual({ tool: 'shell', args: { command: 'pnpm test' } });
    add({ kind: 'turn-end', n: 1, reason: 'done' });
    expect(seen(lines)).toEqual({});
  });

  it('the files its own hands changed in this turn, each once; the next turn begins with none', () => {
    const { lines, add } = record();
    const seen = follow();
    const wrote = (id: string, ...paths: string[]): Draft[] => [{ kind: 'call', id, tool: 'edit', args: {} }, { kind: 'result', call: id, ok: true, changed: paths.map((path) => ({ path, after: 'files/x' })) }];
    add({ kind: 'turn-start', n: 1, after: 0, by: 'person' });
    expect(seen(lines)).not.toHaveProperty('files');
    add(...wrote('c1.1', '/p/a.ts'), ...wrote('c1.2', '/p/b.ts', '/p/a.ts'));
    expect(seen(lines).files).toEqual(['/p/a.ts', '/p/b.ts']);
    add({ kind: 'turn-end', n: 1, reason: 'done' });
    expect(seen(lines)).not.toHaveProperty('files');
    add({ kind: 'turn-start', n: 2, after: 1, by: 'person' }, ...wrote('c2.1', '/p/c.ts'));
    expect(seen(lines).files).toEqual(['/p/c.ts']);
  });

  it('what a step holds is cut short: a file written is not told whole', () => {
    const { lines, add } = record();
    add({ kind: 'turn-start', n: 1, after: 0, by: 'person' }, { kind: 'call', id: 'c1.1', tool: 'write', args: { path: '/p/a.ts', content: 'x'.repeat(10_000), more: { deep: 1 } } });
    expect(follow()(lines).step).toEqual({ tool: 'write', args: { path: '/p/a.ts', content: `${'x'.repeat(199)}…` } });
  });

  it('its list: how many are done and the one it is at; refused, it is the one before; gone when all is done and a turn begins', () => {
    const { lines, add } = record();
    const seen = follow();
    add({ kind: 'turn-start', n: 1, after: 0, by: 'person' }, ...todo('c1.1', 'x>-'));
    expect(seen(lines).todo).toEqual({ done: 1, all: 3, now: 'item 2' });
    add(...todo('c1.2', 'xxx', false));
    expect(seen(lines).todo).toEqual({ done: 1, all: 3, now: 'item 2' });
    add({ kind: 'turn-end', n: 1, reason: 'done' }, { kind: 'turn-start', n: 2, after: 1, by: 'person' });
    expect(seen(lines).todo).toEqual({ done: 1, all: 3, now: 'item 2' });
    add(...todo('c2.1', 'xxx'));
    expect(seen(lines).todo).toEqual({ done: 3, all: 3 });
    add({ kind: 'turn-end', n: 2, reason: 'done' }, { kind: 'turn-start', n: 3, after: 2, by: 'person' });
    expect(seen(lines).todo).toBeUndefined();
    // Undone back to the first turn: its list stands again.
    add({ kind: 'turn-end', n: 3, reason: 'stopped' }, { kind: 'undo', to: 1, by: 'person' }, { kind: 'turn-start', n: 4, after: 1, by: 'person' });
    expect(seen(lines).todo).toEqual({ done: 1, all: 3, now: 'item 2' });
  });
});
