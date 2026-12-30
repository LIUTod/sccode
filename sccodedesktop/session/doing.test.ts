/** What a session is doing now, told as its record grows. */

import { describe, expect, it } from 'vitest';

import type { Fact, Line, Part } from '@sccode/home/format';

import { membersIn } from './crew.ts';
import { metersFrom } from './meters.ts';
import { follow } from './doing.ts';
import type { NextGoal } from './goal.ts';
import type { PersonSaid } from './personsaid.ts';
import { went } from './went.ts';

type Draft = Fact extends infer F ? (F extends Fact ? Omit<F, 'at'> & { at?: string } : never) : never;
function record() {
  const lines: Line[] = [];
  const at = (n: number): string => new Date(Date.UTC(2026, 11, 17, 10, n)).toISOString();
  return { lines, add: (...facts: Draft[]): void => facts.forEach((fact) => lines.push({ at: at(lines.length), ...fact, line: lines.length } as Line)), at };
}
const itemsAs = (states: string) => [...states].map((state, n) => ({ text: `item ${String(n + 1)}`, state: state === 'x' ? 'done' : state === '>' ? 'doing' : 'todo' }));
const todo = (id: string, states: string, ok = true): Draft[] => [
  { kind: 'call', id, tool: 'todo', args: { items: itemsAs(states) } },
  { kind: 'result', call: id, ok },
];

describe('following a session', () => {
  it('its turn, since when, and the step it is at; a script\'s own calls are not steps; nothing once it ended', () => {
    const { lines, add, at } = record();
    const seen = follow();
    expect(seen(lines)).toEqual({ answers: expect.any(Object) as unknown });
    add({ kind: 'turn-start', n: 1, after: 0, by: 'schedule' }, { kind: 'call', id: 'c1.1', tool: 'read', args: { path: '/p/a.ts' } });
    expect(seen(lines)).toMatchObject({ turn: { n: 1, by: 'schedule', since: at(0) }, step: { tool: 'read', args: { path: '/p/a.ts' } } });
    add({ kind: 'result', call: 'c1.1', ok: true }, { kind: 'call', id: 'c1.2', tool: 'shell', args: { command: 'pnpm test' } }, { kind: 'call', id: 'c1.2.1', parent: 'c1.2', tool: 'web.fetch', args: {} });
    expect(seen(lines).step).toEqual({ tool: 'shell', args: { command: 'pnpm test' } });
    add({ kind: 'turn-end', n: 1, reason: 'done' });
    expect(seen(lines)).toEqual({ answers: expect.any(Object) as unknown });
  });

  it('its meters, with how soon and how fast its latest answers came, and by which model; one that waited longest ago goes first', () => {
    const { lines, add, at } = record();
    const seen = follow();
    add({ kind: 'turn-start', n: 1, after: 0, by: 'person' });
    expect(seen(lines)).not.toHaveProperty('told');
    add({ kind: 'model', asked: 'main (big-1)', in: 1000, cacheRead: 9000, out: 100, firstMs: 500, ms: 2500 }, { kind: 'model', asked: 'main (big-1)', in: 500, cacheRead: 10_000, out: 300, firstMs: 700, ms: 2700 });
    expect(seen(lines).told).toEqual({ model: 'main', waits: [[Date.parse(at(1)), 500], [Date.parse(at(2)), 700]], speeds: [50, 150] });
    expect(metersFrom(seen(lines).answers, 20_000)).toMatchObject({ context: { used: 10_800, window: 20_000 }, firstMs: 700, speed: 100, hit: 19_000 / 20_500 });
    // Another stood in for it: that one was waited for.
    add({ kind: 'model', standIn: { by: 'side', of: 'main' }, out: 10, firstMs: 900, ms: 1000 });
    expect(seen(lines).told?.model).toBe('side');
    add(...Array.from({ length: 40 }, (): Draft => ({ kind: 'model', asked: 'main (big-1)', in: 1, out: 10, firstMs: 300, ms: 1300 })));
    expect([seen(lines).told?.waits.length, seen(lines).told?.speeds.length]).toEqual([20, 27]);
  });

  it('the latest five of all it reached for, in the order they began, each with how it ended', () => {
    const { lines, add, at } = record();
    const seen = follow();
    const call = (id: string, tool: string, args: object): Draft => ({ kind: 'call', id, tool, args });
    add({ kind: 'turn-start', n: 1, after: 0, by: 'person' }, call('a', 'read', { path: '/p/a.ts' }), { kind: 'result', call: 'a', ok: true }, call('b', 'shell', { command: 'pnpm test' }), { kind: 'result', call: 'b', ok: false }, ...todo('t', '>'), call('c', 'read', { path: '/p/b.ts' }), call('d', 'edit', { path: '/p/b.ts' }));
    expect(seen(lines).lately).toEqual([{ id: 'a', tool: 'read', args: { path: '/p/a.ts' }, began: at(1), ok: true }, { id: 'b', tool: 'shell', args: { command: 'pnpm test' }, began: at(3), ok: false }, { id: 'c', tool: 'read', args: { path: '/p/b.ts' }, began: at(7) }, { id: 'd', tool: 'edit', args: { path: '/p/b.ts' }, began: at(8) }]);
    add(call('e', 'read', { path: '/p/c.ts' }), call('f', 'read', { path: '/p/d.ts' }));
    // One that has ended goes before those that still run.
    expect(seen(lines).lately?.map((one) => one.id)).toEqual(['b', 'c', 'd', 'e', 'f']);
    add({ kind: 'turn-end', n: 1, reason: 'done' }, { kind: 'turn-start', n: 2, after: 1, by: 'person' });
    expect(seen(lines)).not.toHaveProperty('lately');
  });

  it('each since when the lock let it through, how long it took, and what it came to in numbers: lines read, changed, results found', () => {
    const { lines, add, at } = record();
    const seen = follow();
    const done = (id: string, tool: string, args: object, text: string, more: object = {}): Draft[] => [{ kind: 'call', id, tool, args }, { kind: 'result', call: id, ok: true, text, ms: 1500, ...more } as Draft];
    add({ kind: 'turn-start', n: 1, after: 0, by: 'person' }, { kind: 'call', id: 'a', tool: 'shell', args: { command: 'pnpm i' } });
    expect(seen(lines).lately).toEqual([{ id: 'a', tool: 'shell', args: { command: 'pnpm i' }, began: at(1) }]);
    add({ kind: 'gate', call: 'a', allow: true, by: 'person' }, { kind: 'result', call: 'a', ok: true, text: 'Running in the background as job j1. ', ms: 40, job: true });
    expect(seen(lines).lately).toEqual([{ id: 'a', tool: 'shell', args: { command: 'pnpm i' }, began: at(2), ok: true, ms: 40, job: true }]);
    const came = (...facts: Draft[]): unknown => (add(...facts), seen(lines).lately!.at(-1)!.came);
    const long = `${'x'.repeat(300)}\n`;
    expect(came(...done('b', 'read', { path: '/p/a.ts' }, '     1\tone\n     2\ttwo'))).toEqual({ lines: 2 });
    expect(came(...done('c', 'read', { path: '/p/a.ts' }, '    10\tone\n\n(lines 10–59 of 400)'))).toEqual({ lines: 50 });
    // By what it was given whole, though what is told of that is cut short.
    expect(came(...done('d', 'edit', { path: '/p/a.ts', old_string: `${long}b`, new_string: `${long}c\nd` }, 'Changed.'))).toEqual({ added: 2, removed: 1 });
    expect(came(...done('e', 'write', { path: '/p/b.ts', content: 'one\ntwo\n' }, 'Created /p/b.ts'))).toEqual({ added: 2, removed: 0 });
    expect(came(...done('f', 'web.search', { query: 'x' }, '1. A\n   https://a.example/\n   About it.\n2. B\n   https://b.example/'))).toEqual({ found: 2 });
    expect(came(...done('g', 'mcp.team.list', {}, 'none'))).toBeUndefined();
    expect(came({ kind: 'call', id: 'h', tool: 'read', args: { path: '/p/none' } }, { kind: 'result', call: 'h', ok: false, text: '     1\tno' })).toBeUndefined();
    expect(seen(lines).did!.services!.lately).toEqual([{ id: 'g', tool: 'mcp.team.list', args: {}, began: expect.any(String), ok: true, ms: 1500 }]);
  });

  it('one that still runs is told on while others that began after it have ended', () => {
    const { lines, add } = record();
    const seen = follow();
    const ran = (id: string): Draft[] => [{ kind: 'call', id, tool: 'shell', args: { command: id } }, { kind: 'result', call: id, ok: true }];
    add({ kind: 'turn-start', n: 1, after: 0, by: 'person' }, { kind: 'call', id: 'long', tool: 'shell', args: { command: 'sleep 60' } }, ...['a', 'b', 'c', 'd', 'e'].flatMap(ran));
    expect([seen(lines).lately, seen(lines).did?.commands?.lately].map((steps) => steps?.map((one) => one.id))).toEqual([['long', 'b', 'c', 'd', 'e'], ['long', 'd', 'e']]);
    add({ kind: 'result', call: 'long', ok: true }, ...ran('f'));
    expect(seen(lines).lately?.map((one) => one.id)).toEqual(['b', 'c', 'd', 'e', 'f']);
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
    expect(seen(lines).did).toMatchObject({ files: { counts: { read: 2 }, lately: [{ id: 'c1.1', tool: 'read', args: { path: '/p/a.ts' }, ok: true }, { id: 'c1.2', tool: 'read', args: { path: '/p/b.ts' }, ok: false }] } });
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

  it('a long command is told from what it does on, a member\'s too: what comes before that would be all there is room for', () => {
    const { lines, add } = record();
    const command = `set -eu\nSHOP=${'/work'.repeat(60)}\ncd "$SHOP"\npnpm test --run`;
    add({ kind: 'turn-start', n: 1, after: 0, by: 'person' }, { kind: 'call', id: 'c1.1', tool: 'shell', args: { command } }, { kind: 'call', id: 'c1.2', tool: 'shell', args: { command: 'set -eu\npnpm lint' } });
    expect(follow()(lines).lately?.map((one) => one.args)).toEqual([{ command: 'pnpm test --run' }, { command: 'set -eu\npnpm lint' }]);
    const head = { kind: 'session', format: 1, id: 'm', project: '/p', app: 'x', parent: { session: 's', call: 'c1', name: 'api' }, from: null } as unknown as Draft;
    const its = record();
    its.add(head, ...lines.map(({ at: _at, line: _line, ...fact }) => fact as Draft));
    expect(membersIn('/p', [{ session: 'm', lines: its.lines }])[0]!.view.lately.map((one) => one.args)).toEqual([{ command: 'pnpm test --run' }, { command: 'set -eu\npnpm lint' }]);
  });

  it('its list: how many are done and the one it is at; refused, it is the one before; gone when all is done and a turn begins', () => {
    const { lines, add } = record();
    const seen = follow();
    add({ kind: 'turn-start', n: 1, after: 0, by: 'person' }, ...todo('c1.1', 'x>-'));
    expect(seen(lines).todo).toEqual({ done: 1, all: 3, now: 'item 2', near: itemsAs('x>-') });
    add(...todo('c1.2', 'xxx', false));
    expect(seen(lines).todo).toEqual({ done: 1, all: 3, now: 'item 2', near: itemsAs('x>-') });
    add({ kind: 'turn-end', n: 1, reason: 'done' }, { kind: 'turn-start', n: 2, after: 1, by: 'person' });
    expect(seen(lines).todo).toEqual({ done: 1, all: 3, now: 'item 2', near: itemsAs('x>-') });
    add(...todo('c2.0', 'xxxx>-----'));
    // Of a long one those around the one it is at.
    expect(seen(lines).todo?.near).toEqual(itemsAs('xxxx>-----').slice(2, 8));
    add(...todo('c2.1', 'xxx'));
    expect(seen(lines).todo).toEqual({ done: 3, all: 3, near: itemsAs('xxx') });
    add({ kind: 'turn-end', n: 2, reason: 'done' }, { kind: 'turn-start', n: 3, after: 2, by: 'person' });
    expect(seen(lines).todo).toBeUndefined();
    // Undone back to the first turn: its list stands again.
    add({ kind: 'turn-end', n: 3, reason: 'stopped' }, { kind: 'undo', to: 1, by: 'person' }, { kind: 'turn-start', n: 4, after: 1, by: 'person' });
    expect(seen(lines).todo).toEqual({ done: 1, all: 3, now: 'item 2', near: itemsAs('x>-') });
  });
});

describe('what the person said last', () => {
  const said = (text: string, ...parts: Part[]): Draft => (parts.length === 0 ? { kind: 'said', who: 'person', text } : { kind: 'said', who: 'person', parts: [...(text === '' ? [] : [{ type: 'text' as const, text }]), ...parts] });
  const picture: Part = { type: 'image', path: 'files/a.png' };
  const turn = (n: number, after: number, ...facts: Draft[]): Draft[] => [{ kind: 'turn-start', n, after, by: 'person' }, ...facts, { kind: 'turn-end', n, reason: 'done' }];
  const last = (...facts: Draft[]): PersonSaid | undefined => {
    const { lines, add } = record();
    add(...facts);
    expect(went(lines, [])?.person).toEqual(follow()(lines).person);
    return follow()(lines).person;
  };

  it('in one line, without what it quotes, and no more of it than is shown', () => {
    expect(last(...turn(1, 0))).toBeUndefined();
    expect(last(...turn(1, 0, said('first'), { kind: 'said', who: 'app', text: 'news' }, { kind: 'said', who: 'agent', text: 'ok', model: 'm' } as Draft))).toEqual({ text: 'first' });
    expect(last(...turn(1, 0, said('> an answer\n>\n> of three lines\n\nfix  it\nplease')))).toEqual({ text: 'fix it please' });
    // Nothing but a quote: it is what was sent.
    expect(last(...turn(1, 0, said('> an answer')))?.text).toBe('> an answer');
    const long = last(...turn(1, 0, said('word '.repeat(100_000))))!.text;
    expect([long.length, long.endsWith('…')]).toEqual([200, true]);
  });

  it('how much went with it: pictures, files and pasted texts; what an @ name stands for is in the words', () => {
    const text = (name: string): Part => ({ type: 'text', name, text: 'x' });
    expect(last(...turn(1, 0, said('see these', picture, picture, { type: 'file', path: 'files/b.pdf' } as Part, text('pasted text'), text('@notes'))))).toEqual({ text: 'see these', pictures: 2, files: 2 });
    expect(last(...turn(1, 0, said('', picture)))).toEqual({ text: '', pictures: 1 });
  });

  it('a command of their own and a goal they set are; the model\'s goal, and a goal that goes on, are not', () => {
    const goal = (text: string, from: number, by: 'person' | 'app', state = 'active'): Draft => ({ kind: 'set', what: 'goal', to: { text, budget: { turns: 5 }, state, from }, by }) as Draft;
    expect(last(...turn(1, 0, said('one')), { kind: 'command', id: 'p1', command: 'pnpm test' } as Draft)).toEqual({ text: '!pnpm test' });
    expect(last(...turn(1, 0, said('one')), goal('all green', 3, 'person'))).toEqual({ text: 'all green' });
    expect(last(...turn(1, 0, said('one')), goal('all green', 3, 'person'), ...turn(2, 1, said('and the docs')), goal('all green', 3, 'person', 'paused'))).toEqual({ text: 'and the docs' });
    expect(last(...turn(1, 0, said('one'), { kind: 'call', id: 'c1', tool: 'goal.set', args: { goal: 'all green ', turns: 5 } }), goal('all green', 4, 'person'))).toEqual({ text: 'one' });
  });

  it('a goal set while a turn works is said then, not as it begins; one the model asked for is not', () => {
    const { lines, add } = record();
    const seen = follow();
    const next = (text: string, asked?: true): NextGoal => ({ text, budget: { turns: 5 }, ...(asked === undefined ? {} : { asked }) });
    add({ kind: 'turn-start', n: 1, after: 0, by: 'person' }, said('one'));
    expect(seen(lines, next('theirs', true)).person).toEqual({ text: 'one' });
    expect(seen(lines, next('all green')).person).toEqual({ text: 'all green' });
    add(said('two'));
    expect(seen(lines, next('all green')).person).toEqual({ text: 'two' });
    add({ kind: 'turn-end', n: 1, reason: 'done' }, { kind: 'set', what: 'goal', to: { text: 'all green', budget: { turns: 5 }, state: 'active', from: 4 }, by: 'person' } as Draft);
    expect(seen(lines).person).toEqual({ text: 'two' });
  });

  it('what was said in a turn undone is not the last any more', () => {
    expect(last(...turn(1, 0, said('one')), ...turn(2, 1, said('two')))).toEqual({ text: 'two' });
    expect(last(...turn(1, 0, said('one')), ...turn(2, 1, said('two')), { kind: 'undo', to: 1, by: 'person' })).toEqual({ text: 'one' });
    expect(last(...turn(1, 0, said('one')), ...turn(2, 1, said('two')), { kind: 'undo', to: 1, by: 'person' }, ...turn(3, 1, said('three')))).toEqual({ text: 'three' });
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
      did: { commands: { counts: { run: 1 }, lately: [{ id: 'c2.1', tool: 'shell', args: { command: 'pnpm test' }, began: at(5), ok: true }] } },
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
