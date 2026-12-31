/** What the model would go on without knowing: what it no longer has before it after a handoff, what changed between its turns, how a long turn ended. */

import { mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { openHome } from '@sccode/home/store';
import type { Answer, Model, Request } from '@sccode/kernel';
import { afterAll, describe, expect, it } from 'vitest';

import { APP_SEED, HANDOFF, HANDOFF_ASKED, openSession, type Session } from './session.ts';
import { stoppedNews } from './outside.ts';
import { LONG_MS, posixShell, waitedFor } from './testing.ts';

const made: string[] = [];
const open: Session[] = [];
afterAll(async () => {
  for (const one of open) await one.close();
  for (const root of made) rmSync(root, { recursive: true, force: true, maxRetries: 5 });
});

const textsOf = (request: Request): string[] => request.messages.map((message) => message.parts.map((part) => (part.type === 'text' ? part.text : '')).join(''));
const say = (text: string): Answer => ({ said: [{ type: 'text', text }], calls: [], cost: { in: 1000, out: 10 }, finish: 'end' });
const call = (tool: string, args: object): Answer => ({ said: [], calls: [{ tool, args }], cost: { in: 1000, out: 10 }, finish: 'calls' });

function begin(answers: (Answer | ((request: Request) => Answer))[], how: { readonly watched?: true } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'sccode-keeping-'));
  made.push(root);
  const home = openHome(join(root, '.sccode'), APP_SEED);
  const project = join(root, 'project');
  mkdirSync(project);
  const asked: Request[] = [];
  const model: Model = {
    async ask(request) {
      asked.push(request);
      if (textsOf(request).some((text) => text === HANDOFF || text.startsWith(HANDOFF_ASKED))) return say('Handoff: a.ts has a list.');
      const next = answers.shift() ?? say('done');
      return typeof next === 'function' ? next(request) : next;
    },
  };
  const setup = {
    home,
    project,
    model,
    window: 100_000,
    confinement: { kind: 'none' as const, working: false, why: 'test', wrap: (argv: readonly string[]) => [...argv] },
    shell: posixShell,
    env: process.env,
    timeZone: 'UTC',
    app: 'test',
    mode: 'trust' as const,
    snapshots: how.watched === true ? waitedFor(root, project) : (false as const),
  } satisfies Parameters<typeof openSession>[0];
  const session = openSession(setup);
  open.push(session);
  /** The same session, closed and opened again: what its file tools knew is gone. */
  const again = async (): Promise<Session> => {
    await session.close();
    const next = openSession({ ...setup, id: session.id });
    open.push(next);
    return next;
  };
  return { session, project, asked, again };
}
const results = (session: Session): string[] => session.lines().flatMap((line) => (line.kind === 'result' ? [line.text ?? ''] : []));
const told = (session: Session): string[] => session.lines().flatMap((line) => (line.kind === 'said' && line.who === 'app' && line.handoff !== true ? [line.text ?? ''] : []));

describe('after a handoff', () => {
  it('a file read before it is not replaced whole until it is read again', async () => {
    const whole = `${Array.from({ length: 60 }, (_, n) => `export const x${String(n)} = ${String(n)};`).join('\n')}\n`;
    const { session, project } = begin([
      call('read', { path: 'a.ts' }),
      say('read it'),
      call('write', { path: 'a.ts', content: 'export const x0 = 0;\n' }),
      call('read', { path: 'a.ts' }),
      call('write', { path: 'a.ts', content: `${whole}export const more = 1;\n` }),
      say('written'),
    ]);
    writeFileSync(join(project, 'a.ts'), whole);
    await session.send('read a.ts');
    await session.compact();
    await session.send('change it');
    expect(results(session)[1]).toContain('what you knew of it was set aside');
    expect(readFileSync(join(project, 'a.ts'), 'utf8')).toBe(`${whole}export const more = 1;\n`);
  }, LONG_MS);

  it('what it wrote itself is replaced without reading as long as it is before it, opened again too', async () => {
    const { session, project, again } = begin([call('write', { path: 'a.ts', content: 'export const one = 1;\n' }), say('written'), call('write', { path: 'a.ts', content: 'export const one = 2;\n' }), say('written')]);
    await session.send('write a.ts');
    const next = await again();
    await next.send('and again');
    expect(results(next)[1]).toBe('Replaced a.ts (1 line).');
    expect(readFileSync(join(project, 'a.ts'), 'utf8')).toBe('export const one = 2;\n');
  }, LONG_MS);

  it('says what it started that is still there; nothing when there is none', async () => {
    const { session, asked } = begin([call('shell', { command: 'echo listening on 5173; sleep 30', background: true }), say('it runs'), say('ok')]);
    await session.send('start the dev server');
    await session.compact();
    await session.send('go on');
    const text = textsOf(asked.at(-1)!).join('\n');
    expect(text).toMatch(/Started by you and still there:\n- background command c1\.1: echo listening on 5173; sleep 30 \(output: .+\)/);
    const quiet = begin([say('hello'), say('ok')]);
    await quiet.session.send('hello');
    await quiet.session.compact();
    expect(told(quiet.session).join('\n')).not.toContain('still there');
  }, LONG_MS);
});

describe('between two turns', () => {
  it('of a member, only that it was stopped: its lead can do that as well', () => {
    const lines = (by: 'lead' | 'person') =>
      [
        { line: 1, kind: 'turn-start', n: 1, after: 0, by },
        { line: 2, kind: 'turn-end', n: 1, reason: 'stopped', by: 'person' },
        { line: 3, kind: 'turn-start', n: 2, after: 1, by },
      ] as unknown as Parameters<typeof stoppedNews>[0];
    expect(stoppedNews(lines('lead'))).toBe('Your last turn was stopped before it was done.');
    expect(stoppedNews(lines('person'))).toBe('The person stopped your last turn before it was done.');
  });

  it('that the person stopped the last one is told once, with the next question', async () => {
    let stop = (): void => undefined;
    const { session, asked } = begin([() => (stop(), call('shell', { command: 'sleep 20' })), say('on it'), say('and on')]);
    stop = () => void setTimeout(() => session.stop(), 50);
    expect((await session.send('do the first thing')).reason).toBe('stopped');
    await session.send('now the second');
    expect(textsOf(asked.at(-1)!).join('\n')).toContain('The person stopped your last turn before it was done.');
    await session.send('and the third');
    expect(told(session).filter((text) => text.includes('stopped your last turn'))).toHaveLength(1);
  }, LONG_MS);

  it('files changed elsewhere are named, once; what the last turn changed itself is not', async () => {
    const look = (): Answer => call('shell', { command: 'true' });
    const { session, project, asked } = begin([call('write', { path: 'mine.ts', content: 'mine\n' }), say('written'), look(), say('going on'), look(), say('and on')], { watched: true });
    writeFileSync(join(project, 'a.ts'), 'one\n');
    writeFileSync(join(project, 'b.ts'), 'two\n');
    await session.send('begin');
    writeFileSync(join(project, 'a.ts'), 'one hundred\n');
    unlinkSync(join(project, 'b.ts'));
    writeFileSync(join(project, 'c.ts'), 'new\n');
    await session.send('go on');
    const news = 'Changed in the project since your last turn ended: a.ts, b.ts (removed), c.ts (new).';
    expect(textsOf(asked.at(-1)!).join('\n')).toContain(news);
    await session.send('and again');
    expect(told(session).filter((text) => text.includes('Changed in the project'))).toEqual([news]);
  }, LONG_MS);
});

describe('a turn read again', () => {
  it('a long one comes back as its start and its end, with how each command ended', async () => {
    const wide = 'word '.repeat(60).trim();
    const steps = Array.from({ length: 60 }, (_, n) => call('shell', { command: `for i in 1 2 3 4 5 6 7 8 9 10 11 12; do echo "${String(n)} ${wide} ${wide}"; done; echo "error: it failed at the end"; exit 1` }));
    const { session } = begin([...steps, say('That was all.'), () => call('recall', { session: session.id, turn: 1 }), say('ok')]);
    await session.send('work long');
    await session.send('what was it');
    const back = results(session).at(-1)!;
    expect(back.length).toBeLessThan(21_000);
    expect(back).toContain('error: it failed at the end');
    expect(back).toContain('person: work long');
    expect(back).toContain('agent: That was all.');
    expect(back).toMatch(/characters in between; the whole record is .+records\.jsonl/);
  }, LONG_MS);
});
