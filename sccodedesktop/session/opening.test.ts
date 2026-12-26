/** A long session opened a part at a time: what the window gets at once, and that all of it together is the record. */

import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { writeLine, type Fact, type Line } from '@sccode/home/format';
import { sessionFolder } from '@sccode/home/store';
import type { Confinement } from '@sccode/hands';
import type { Model } from '@sccode/kernel';

import { openHost, type Host } from './host.ts';
import { LONG, Openings } from './opening.ts';
import type { Notice, Request, Response } from './protocol.ts';
import { until } from './testing.ts';
import { transcript } from './transcript.ts';

const made: string[] = [];
const hosts: Host[] = [];
afterAll(async () => {
  for (const host of hosts) await host.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const ID = '20261201T000000Z-0001';
const confinement: Confinement = { kind: 'none', working: true, wrap: (argv) => [...argv] };
const second = (n: number): string => new Date(Date.UTC(2026, 11, 1) + n * 1000).toISOString();

/** What a turn of a session writes; `room`: how much it read. */
function turn(n: number, after: number, room: number, over = true): Fact[] {
  const at = second(n * 10);
  return [
    { kind: 'turn-start', at, n, after, by: 'person' },
    { kind: 'said', at, who: 'person', text: `第 ${String(n)} 件` },
    { kind: 'call', at, id: `c${String(n)}`, tool: 'read', args: { path: 'a.ts' } },
    { kind: 'result', at, call: `c${String(n)}`, ok: true, text: '字'.repeat(room) },
    ...(over ? ([{ kind: 'said', at, who: 'agent', parts: [{ type: 'text', text: `做完第 ${String(n)} 件` }] }, { kind: 'turn-end', at, n, reason: 'done' }] as const) : []),
  ];
}
const turns = (count: number, room: number): Fact[] => Array.from({ length: count }, (_, at) => turn(at + 1, at, room)).flat();

function setup(facts: readonly Fact[], ending = '') {
  const root = mkdtempSync(join(tmpdir(), 'sccode-opening-'));
  made.push(root);
  const project = join(root, 'project');
  mkdirSync(project);
  const home = join(root, '.sccode');
  const folder = join(home, 'sessions', ID);
  mkdirSync(join(folder, 'files'), { recursive: true });
  const record = join(folder, 'records.jsonl');
  writeFileSync(record, `${[{ kind: 'session', at: second(0), format: 1, id: ID, project, app: 'sccode', parent: null, from: null } as Fact, ...facts].map(writeLine).join('')}${ending}`);
  const notices: Notice[] = [];
  const model: Model = { ask: async () => ({ said: [{ type: 'text', text: '好' }], calls: [], cost: { in: 1, out: 1 }, finish: 'end' }) };
  const host = openHost({ home, confinement, connect: () => ({ model }), env: process.env, timeZone: 'UTC' }, (notice) => notices.push(notice));
  hosts.push(host);
  let id = 0;
  const plain = async (request: Record<string, unknown>): Promise<Record<string, unknown>> => (await host.handle({ id: (id += 1), ...request } as Request)) as Response & Record<string, unknown>;
  const settled = plain({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
  const ask = async (request: Record<string, unknown>): Promise<Record<string, unknown>> => settled.then(() => plain(request));
  return { ask, record, project, notices };
}
type Ask = ReturnType<typeof setup>['ask'];

/** The record as a window puts it together from its parts. */
async function parts(ask: Ask): Promise<{ readonly lines: Line[]; readonly count: number }> {
  const lines: Line[] = [];
  for (let part = 0; ; part += 1) {
    const answer = await ask({ kind: 'record', session: ID, part });
    expect(answer['ok']).toBe(true);
    lines.push(...(answer['part'] as Line[]));
    if (answer['more'] !== true) return { lines, count: part + 1 };
  }
}
const glanceOf = (answer: Record<string, unknown>): { readonly project: string; readonly lines: readonly Line[] } => answer['glance'] as never;
const numbers = (lines: readonly Line[]): number[] => transcript(lines).turns.map((one) => one.n);

describe('a session with a long record', () => {
  it('its last turns come at once, as they are in the record, and the parts with what is left are the record', async () => {
    const { ask, project } = setup(turns(300, 5_000));
    const first = await ask({ kind: 'open', session: ID, inParts: true });
    const glance = glanceOf(first);
    expect(first['lines']).toBeUndefined();
    expect(glance.project).toBe(project);
    const seen = numbers(glance.lines);
    expect(seen.length).toBeGreaterThan(7);
    expect(seen.length).toBeLessThan(100);
    expect(seen.at(-1)).toBe(300);
    const { lines, count } = await parts(ask);
    expect(count).toBeGreaterThan(3);
    const last = await ask({ kind: 'open', session: ID, had: lines.length });
    expect(last).toMatchObject({ ok: true, session: ID, had: lines.length, running: false });
    const whole = [...lines, ...(last['lines'] as Line[])];
    const plain = await ask({ kind: 'open', session: ID });
    expect(plain['had']).toBeUndefined();
    expect(whole).toEqual(plain['lines']);
    // Each line where it stands in the record: what the window keeps by a line's number is the same for both.
    expect(glance.lines).toEqual((plain['lines'] as Line[]).slice(-glance.lines.length));
  });

  it('a short one, a new one and one that is not there are answered as ever', async () => {
    const { ask, project } = setup(turns(20, 100));
    expect(await ask({ kind: 'open', session: ID, inParts: true })).toMatchObject({ ok: true, session: ID, running: false });
    expect(((await ask({ kind: 'open', session: ID, inParts: true }))['lines'] as Line[]).length).toBe(121);
    expect((await ask({ kind: 'open', project, inParts: true }))['lines']).toBeDefined();
    expect(await ask({ kind: 'open', session: '20261201T000000Z-ffff', inParts: true })).toMatchObject({ ok: false });
    expect(await ask({ kind: 'record', session: '20261201T000000Z-ffff', part: 0 })).toMatchObject({ ok: false });
  });

  it('what is written while its parts are read comes with the last answer, once', async () => {
    const { ask, notices } = setup(turns(300, 5_000));
    // Another window has it open.
    await ask({ kind: 'open', session: ID });
    await ask({ kind: 'open', session: ID, inParts: true });
    await ask({ kind: 'record', session: ID, part: 0 });
    expect(await ask({ kind: 'send', session: ID, text: '再做一件' })).toMatchObject({ ok: true });
    expect(await until(() => notices.some((one) => one.notice === 'turn' && !one.running))).toBe(true);
    const { lines } = await parts(ask);
    const last = await ask({ kind: 'open', session: ID, had: lines.length });
    const whole = [...lines, ...(last['lines'] as Line[])];
    expect(whole.map((one) => one.line)).toEqual(whole.map((_, at) => at));
    expect(numbers(whole)).toHaveLength(301);
    expect(whole).toEqual((await ask({ kind: 'open', session: ID }))['lines']);
  });

  it('what a crash left of its last line is passed over, and it is opened and mended as ever', async () => {
    const { ask } = setup([...turns(299, 5_000), ...turn(300, 299, 5_000, false)], '{"kind":"said","at":"2026-12');
    await ask({ kind: 'open', session: ID, inParts: true });
    const { lines } = await parts(ask);
    const last = await ask({ kind: 'open', session: ID, had: lines.length });
    const whole = [...lines, ...(last['lines'] as Line[])];
    expect(whole).toEqual((await ask({ kind: 'open', session: ID }))['lines']);
    expect(transcript(whole).turns.at(-1)).toMatchObject({ n: 300, state: 'lost' });
  });
});

describe('what is shown of it at first', () => {
  const seen = async (facts: readonly Fact[]): Promise<number[]> => {
    const { ask } = setup(facts);
    const answer = await ask({ kind: 'open', session: ID, inParts: true });
    expect(answer['lines']).toBeUndefined();
    return numbers(glanceOf(answer).lines);
  };

  it('nothing while its last turn is not over: how it stands is not known yet', async () => {
    expect(await seen([...turns(300, 5_000), ...turn(301, 300, 10, false)])).toEqual([]);
  });

  it('nothing where it stands at a turn further back than what was read', async () => {
    expect(await seen([...turns(300, 5_000), { kind: 'undo', at: second(4000), to: 3, by: 'person', restored: [] } as Fact])).toEqual([]);
  });

  it('the turns it stands on, without those taken back', async () => {
    const shown = await seen([...turns(300, 5_000), { kind: 'undo', at: second(4000), to: 298, by: 'person', restored: [] } as Fact, ...turn(301, 298, 10)]);
    expect(shown.slice(-3)).toEqual([297, 298, 301]);
  });

  it('of a last turn that is long itself, that turn', async () => {
    expect(await seen([...turns(100, 5_000), ...turn(101, 100, 400_000)])).toContain(101);
  });
});

it('the record growing between two parts changes neither', async () => {
  const { ask, record } = setup(turns(300, 5_000));
  await ask({ kind: 'open', session: ID, inParts: true });
  const first = await ask({ kind: 'record', session: ID, part: 0 });
  appendFileSync(record, turn(301, 300, 10).map(writeLine).join(''));
  const { lines } = await parts(ask);
  expect(lines.slice(0, (first['part'] as Line[]).length)).toEqual(first['part']);
  const last = await ask({ kind: 'open', session: ID, had: lines.length });
  expect([...lines, ...(last['lines'] as Line[])]).toEqual((await ask({ kind: 'open', session: ID }))['lines']);
});

it('what was read before others wrote to it is not what it is opened with, nor what is shown of it the next time', () => {
  const { record } = setup(turns(300, 5_000));
  const folder = sessionFolder({ sessions: join(record, '..', '..') } as never, ID);
  const openings = new Openings();
  openings.glance(folder);
  for (let part = 0; openings.part(folder, part).more; part += 1);
  appendFileSync(record, turn(301, 300, 10).map(writeLine).join(''));
  expect(numbers(openings.glance(folder)).at(-1)).toBe(301);
  for (let part = 0; openings.part(folder, part).more; part += 1);
  appendFileSync(record, turn(302, 301, 10).map(writeLine).join(''));
  expect(openings.take(folder)).toBeUndefined();
  for (let part = 0; openings.part(folder, part).more; part += 1);
  expect(numbers(openings.take(folder)!.lines).at(-1)).toBe(302);
});

it('is long from two million bytes on', () => {
  expect(LONG).toBe(2 << 20);
});
