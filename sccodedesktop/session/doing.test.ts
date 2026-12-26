/** What a session is doing now, told as its record grows. */

import { describe, expect, it } from 'vitest';

import type { Fact, Line } from '@sccode/home/format';

import { membersIn } from './crew.ts';
import { follow } from './doing.ts';
import { went } from './went.ts';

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
    expect(seen(lines)).toMatchObject({ turn: { n: 1, by: 'schedule', since: at(0) }, step: { tool: 'read', args: { path: '/p/a.ts' } } });
    add({ kind: 'result', call: 'c1.1', ok: true }, { kind: 'call', id: 'c1.2', tool: 'shell', args: { command: 'pnpm test' } }, { kind: 'call', id: 'c1.2.1', parent: 'c1.2', tool: 'web.fetch', args: {} });
    expect(seen(lines).step).toEqual({ tool: 'shell', args: { command: 'pnpm test' } });
    add({ kind: 'turn-end', n: 1, reason: 'done' });
    expect(seen(lines)).toEqual({});
  });

  it('the latest three of all it reached for, in the order they began, each with how it ended', () => {
    const { lines, add } = record();
    const seen = follow();
    const call = (id: string, tool: string, args: object): Draft => ({ kind: 'call', id, tool, args });
    add({ kind: 'turn-start', n: 1, after: 0, by: 'person' }, call('a', 'read', { path: '/p/a.ts' }), { kind: 'result', call: 'a', ok: true }, call('b', 'shell', { command: 'pnpm test' }), { kind: 'result', call: 'b', ok: false }, ...todo('t', '>'), call('c', 'read', { path: '/p/b.ts' }), call('d', 'edit', { path: '/p/b.ts' }));
    expect(seen(lines).lately).toEqual([{ id: 'b', tool: 'shell', args: { command: 'pnpm test' }, ok: false }, { id: 'c', tool: 'read', args: { path: '/p/b.ts' } }, { id: 'd', tool: 'edit', args: { path: '/p/b.ts' } }]);
    add({ kind: 'turn-end', n: 1, reason: 'done' }, { kind: 'turn-start', n: 2, after: 1, by: 'person' });
    expect(seen(lines)).not.toHaveProperty('lately');
  });

  it('one that still runs is told on while others that began after it have ended', () => {
    const { lines, add } = record();
    const seen = follow();
    const ran = (id: string): Draft[] => [{ kind: 'call', id, tool: 'shell', args: { command: id } }, { kind: 'result', call: id, ok: true }];
    add({ kind: 'turn-start', n: 1, after: 0, by: 'person' }, { kind: 'call', id: 'long', tool: 'shell', args: { command: 'sleep 60' } }, ...['a', 'b', 'c', 'd'].flatMap(ran));
    expect([seen(lines).lately, seen(lines).did?.commands?.lately].map((steps) => steps?.map((one) => one.id))).toEqual([['long', 'c', 'd'], ['long', 'c', 'd']]);
    add({ kind: 'result', call: 'long', ok: true }, ...ran('e'));
    expect(seen(lines).lately?.map((one) => one.id)).toEqual(['c', 'd', 'e']);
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

  it('what it reaches for in this turn, by kind: how often each was done and the latest three, a script\'s own among them; what stays with the agent is not in it', () => {
    const { lines, add } = record();
    const seen = follow();
    const call = (id: string, tool: string, args: object, parent?: string): Draft => ({ kind: 'call', id, tool, args, ...(parent === undefined ? {} : { parent }) });
    add({ kind: 'turn-start', n: 1, after: 0, by: 'person' }, call('c1.1', 'read', { path: '/p/a.ts' }), { kind: 'result', call: 'c1.1', ok: true }, call('c1.2', 'read', { path: '/p/b.ts' }), { kind: 'result', call: 'c1.2', ok: false });
    expect(seen(lines).did).toEqual({ files: { counts: { read: 2 }, lately: [{ id: 'c1.1', tool: 'read', args: { path: '/p/a.ts' }, ok: true }, { id: 'c1.2', tool: 'read', args: { path: '/p/b.ts' }, ok: false }] } });
    add(call('c1.3', 'edit', { path: '/p/a.ts' }), call('c1.4', 'read', { path: '/p/c.ts' }), call('c1.5', 'python', { code: 'x' }), call('c1.5.1', 'browser.open', { url: 'http://localhost' }, 'c1.5'), call('c1.6', 'mcp.tracker.find', {}), call('c1.7', 'member', { task: 'x' }), ...todo('c1.8', '>'));
    const { did } = seen(lines);
    expect(Object.keys(did!)).toEqual(['files', 'commands', 'web', 'services']);
    expect(did!.files).toMatchObject({ counts: { read: 3, edit: 1 }, lately: [{ id: 'c1.2' }, { id: 'c1.3' }, { id: 'c1.4' }] });
    expect(did!.files!.lately.at(-1)).not.toHaveProperty('ok');
    expect(did!.web!.counts).toEqual({ fetch: 1 });
    // What was given out before a line was added is not changed by it.
    add({ kind: 'result', call: 'c1.4', ok: true });
    expect(did!.files!.lately.at(-1)).not.toHaveProperty('ok');
    expect(seen(lines).did!.files!.lately.at(-1)).toHaveProperty('ok', true);
    add({ kind: 'turn-end', n: 1, reason: 'done' }, { kind: 'turn-start', n: 2, after: 1, by: 'person' });
    expect(seen(lines)).not.toHaveProperty('did');
  });

  it('the tokens of its own questions in this turn: read anew, from the cache, written; those of a question asked again too', () => {
    const { lines, add } = record();
    const seen = follow();
    add({ kind: 'turn-start', n: 1, after: 0, by: 'person' });
    expect(seen(lines)).not.toHaveProperty('used');
    add({ kind: 'model', model: 'm', ms: 1, in: 100, cacheRead: 900, cacheWrite: 50, out: 20 } as Draft, { kind: 'model', model: 'm', ms: 1, in: 10, cacheRead: 1000, out: 5, before: { tries: 1, ms: 1, why: 'overloaded', in: 7, out: 1 } } as Draft);
    expect(seen(lines).used).toEqual({ read: 167, cached: 1900, written: 26 });
    add({ kind: 'turn-end', n: 1, reason: 'done' }, { kind: 'turn-start', n: 2, after: 1, by: 'person' }, { kind: 'model', model: 'm', ms: 1, in: 3 } as Draft);
    expect(seen(lines).used).toEqual({ read: 3, cached: 0, written: 0 });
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

describe('how a turn went', () => {
  const said = (text: string): Draft => ({ kind: 'said', who: 'agent', text, model: 'main (m)' }) as Draft;
  it('its time, end, reaches, tokens and last words; none while one runs, or before any', () => {
    const { lines, add, at } = record();
    expect(went(lines, [])).toBeUndefined();
    add({ kind: 'turn-start', n: 1, after: 0, by: 'person' }, { kind: 'model', model: 'm', ms: 1, in: 500 } as Draft, { kind: 'turn-end', n: 1, reason: 'stopped' });
    add({ kind: 'turn-start', n: 2, after: 1, by: 'person' }, said('I look first.'), { kind: 'call', id: 'c2.1', tool: 'shell', args: { command: 'pnpm test' } }, { kind: 'result', call: 'c2.1', ok: true }, { kind: 'model', model: 'm', ms: 1, in: 10, out: 2 } as Draft, said('**Fixed.** All pass.'));
    expect(went(lines, [])).toBeUndefined();
    add({ kind: 'turn-end', n: 2, reason: 'done' });
    expect(went(lines, [])).toEqual({
      turn: { n: 2, by: 'person', since: at(3) },
      over: at(9),
      state: 'done',
      did: { commands: { counts: { run: 1 }, lately: [{ id: 'c2.1', tool: 'shell', args: { command: 'pnpm test' }, ok: true }] } },
      used: { read: 10, cached: 0, written: 2 },
      said: 'Fixed. All pass.',
    });
  });

  it('the members that worked in it, with what each used meanwhile; one of an earlier turn is not among them', () => {
    const { lines, add, at } = record();
    add({ kind: 'turn-start', n: 1, after: 0, by: 'person' }, { kind: 'turn-end', n: 1, reason: 'done' });
    for (let n = 0; n < 8; n += 1) add({ kind: 'model', model: 'm', ms: 1 } as Draft);
    lines.splice(2);
    lines.push({ kind: 'turn-start', n: 2, after: 1, by: 'person', at: at(10), line: 2 } as Line, { kind: 'turn-end', n: 2, reason: 'done', at: at(20), line: 3 } as Line);
    const its = (name: string, from: number): Line[] =>
      [
        { kind: 'session', project: '/p', parent: { session: 's', call: 'c1', name } },
        { kind: 'said', who: 'lead', text: `the ${name}\nmore` },
        { kind: 'turn-start', n: 1, after: 0, by: 'lead' },
        { kind: 'model', model: 'm', ms: 1, in: 30, out: 3 },
        { kind: 'result', call: 'x', ok: true, changed: [{ path: '/p/src/a.ts', after: 'files/1' }] },
        said('Done with it.'),
        { kind: 'turn-end', n: 1, reason: 'done' },
      ].map((line, n) => ({ ...line, at: at(from + n), line: n }) as unknown as Line);
    const found = went(lines, membersIn('/p', [{ session: 'm-early', lines: its('early', 0) }, { session: 'm-ui', lines: its('ui', 11) }, { session: 'none', lines: [] }]))!;
    expect(found.members).toEqual([expect.objectContaining({ session: 'm-ui', name: 'ui', task: 'the ui\nmore', working: false, ended: 'done', tokens: 33, edited: ['src/a.ts'], last: 'Done with it.', model: 'main' })]);
    expect(found.spent).toEqual({ 'm-ui': 33 });
  });
});
