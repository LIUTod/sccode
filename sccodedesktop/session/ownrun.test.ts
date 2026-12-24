/** Commands the person runs themselves (`!`): beside the turns, kept in the record, told to the model as a fact. */

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { check, type Line } from '@sccode/home/format';
import { openHome, sessionFolder, type Home } from '@sccode/home/store';
import { real, type Confinement } from '@sccode/hands';
import type { Answer, Model, Request } from '@sccode/kernel';

import { commandNews, commandsOn, MOST_TOLD } from './owncommands.ts';
import { APP_SEED, openSession, type Session, type SessionEvent, type SessionSetup } from './session.ts';
import { LONG_MS, posixShell } from './testing.ts';

const made: string[] = [];
const open: Session[] = [];
afterAll(async () => {
  for (const session of open) await session.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const said = (text: string, calls: Answer['calls'] = []): Answer => ({ said: text === '' ? [] : [{ type: 'text', text }], calls, cost: { in: 10, out: 1 }, finish: calls.length > 0 ? 'calls' : 'end' });

function setup(steps: ((request: Request) => Answer | Promise<Answer>)[], more: Partial<SessionSetup> = {}, before?: { readonly home: Home; readonly project: string }) {
  const root = before === undefined ? mkdtempSync(join(tmpdir(), 'sccode-ownrun-')) : '';
  if (before === undefined) made.push(root);
  const home = before?.home ?? openHome(join(root, '.sccode'), APP_SEED);
  const project = before?.project ?? real(join(root, 'project'));
  if (before === undefined) mkdirSync(project);
  const requests: Request[] = [];
  const model: Model = {
    async ask(request) {
      requests.push(request);
      const next = steps.shift();
      if (next === undefined) throw new Error('the script ran out');
      return next(request);
    },
  };
  const session = openSession({ home, project, model, confinement: notShutIn, snapshots: false, shell: posixShell, env: process.env, timeZone: 'UTC', ...more });
  open.push(session);
  return { home, session, requests, project };
}

const until = async (what: () => boolean, ms = LONG_MS): Promise<void> => {
  const end = Date.now() + ms;
  while (!what()) {
    if (Date.now() > end) throw new Error('waited too long');
    await new Promise((wait) => setTimeout(wait, 20));
  }
};
const ended = (session: Session, id: string) => session.lines().find((line) => line.kind === 'command-end' && line.id === id) as Extract<Line, { kind: 'command-end' }> | undefined;
const seenBy = (request: Request | undefined): string => JSON.stringify(request?.messages ?? []);

describe('a command of the person', () => {
  it('runs in the project without the model, is kept in the record, and is told to the model once, before its next question', async () => {
    const { session, requests, project } = setup([() => said('Two files.'), () => said('Yes.')]);
    writeFileSync(join(project, 'a.txt'), 'a\n');
    const heard: SessionEvent[] = [];
    session.on((event) => heard.push(event));
    const id = session.runOwn('ls; echo oops >&2; exit 3');
    await until(() => ended(session, id) !== undefined);
    expect(requests).toEqual([]);
    expect(session.lines().filter((line) => line.kind === 'turn-start')).toEqual([]);
    expect(session.lines().find((line) => line.kind === 'command')).toMatchObject({ kind: 'command', id, command: 'ls; echo oops >&2; exit 3', cwd: project, by: 'person' });
    expect(ended(session, id)).toMatchObject({ ok: false, text: expect.stringMatching(/^a\.txt\noops\n\(exit code 3\)$/) as string });
    // What it prints is told as it comes, by its name.
    expect(heard.some((event) => event.kind === 'live' && event.event.kind === 'progress' && event.event.call === id && event.event.text.includes('a.txt'))).toBe(true);

    await session.send('What is there?');
    expect(seenBy(requests[0])).toContain('$ ls; echo oops >&2; exit 3\\na.txt\\noops\\n(exit code 3)');
    // As a fact of the program's, not as the person's words; and once.
    const told = session.lines().filter((line) => line.kind === 'said' && line.who === 'app' && line.commands !== undefined);
    expect(told).toMatchObject([{ commands: [id] }]);
    await session.send('Sure?');
    expect(seenBy(requests[1]).split('$ ls; echo oops').length).toBe(2);
    expect(check(session.lines()).broken).toEqual([]);
  });

  it('runs while a turn works, and is told before the next question of that turn', async () => {
    let go!: () => void;
    const held = new Promise<void>((done) => (go = done));
    const { session, requests } = setup([
      async () => {
        await held;
        return said('', [{ tool: 'shell', args: { command: 'true' } }]);
      },
      () => said('Seen.'),
    ]);
    const turn = session.send('Work.');
    await until(() => requests.length === 1);
    const id = session.runOwn('echo beside');
    await until(() => ended(session, id) !== undefined);
    go();
    await turn;
    expect(seenBy(requests[1])).toContain('$ echo beside\\nbeside');
    expect(commandsOn(session.lines())).toMatchObject([{ id, turn: 1, during: true }]);
    expect(check(session.lines()).broken).toEqual([]);
  });

  it('one that does not end: goes on past any time, is told as running, stopped by the person, and told again as ended', async () => {
    const { session, requests } = setup([() => said('It runs.'), () => said('It stopped.')], { defaultTimeout: 1 });
    const id = session.runOwn('echo listening on 3000; exec sleep 60');
    let printed = '';
    session.on((event) => {
      if (event.kind === 'live' && event.event.kind === 'progress') printed += event.event.text;
    });
    await until(() => printed.includes('listening') || session.ownPrinted(id)?.includes('listening') === true);
    await new Promise((wait) => setTimeout(wait, 1200));
    expect(ended(session, id)).toBeUndefined();
    await session.send('Is it up?');
    expect(seenBy(requests[0])).toMatch(/is running this command[^"]*not ended[^"]*\\n\$ echo listening on 3000; exec sleep 60\\nlistening on 3000/);
    expect(session.stopOwn(id)).toBe(true);
    await until(() => ended(session, id) !== undefined);
    expect(ended(session, id)).toMatchObject({ ok: false, stopped: 'person', text: 'listening on 3000\n(stopped)' });
    expect(session.stopOwn(id)).toBe(false);
    await session.send('And now?');
    expect(seenBy(requests[1])).toContain('listening on 3000\\n(stopped)');
  });

  it('is not in the hands of the lock: nothing is asked and nothing refused, whatever the mode; the turn that runs is not stopped with it', async () => {
    const { session, project } = setup([], { mode: 'read-only', ask: async () => Promise.reject(new Error('asked')) });
    const id = session.runOwn('echo hers > made.txt');
    await until(() => ended(session, id) !== undefined);
    expect(ended(session, id)).toMatchObject({ ok: true });
    expect(readFileSync(join(project, 'made.txt'), 'utf8')).toBe('hers\n');
  });

  it('a long output: its start and end in the record, all of it in a file of the session', async () => {
    const { session } = setup([]);
    const id = session.runOwn('i=0; while [ $i -lt 6000 ]; do echo "line $i"; i=$((i+1)); done');
    await until(() => ended(session, id) !== undefined);
    const end = ended(session, id)!;
    expect(end.text!.length).toBeLessThan(21_000);
    expect(end.file).toMatch(/^files\//);
    expect(readFileSync(join(session.folder.dir, end.file!), 'utf8').split('\n')).toHaveLength(6001);
  });

  it('closing the session ends it, and the record says who did; one the program lost is mended', async () => {
    const { session, home, project } = setup([]);
    const id = session.runOwn('sleep 60');
    await session.close();
    expect(ended(session, id)).toMatchObject({ ok: false, stopped: 'app' });

    // The program stopped in the middle of it: the record is mended as it is opened again.
    const { records } = sessionFolder(home, session.id);
    const lines = readFileSync(records, 'utf8').trimEnd().split('\n').slice(0, -1);
    writeFileSync(records, `${lines.join('\n')}\n`);
    const { session: again } = setup([() => said('Unknown.')], { id: session.id }, { home, project });
    expect(ended(again, id)).toMatchObject({ ok: false, lost: true });
    // Its name is not used twice.
    const next = again.runOwn('true');
    expect(next).not.toBe(id);
    await until(() => ended(again, next) !== undefined);
    expect(check(again.lines()).broken).toEqual([]);
  });

  it('after an undo: one run after a turn undone is not on the branch; one told of in it is told again', async () => {
    const { session, requests } = setup([() => said('One.'), () => said('Two.'), () => said('Three.')]);
    await session.send('one');
    const first = session.runOwn('echo first');
    await until(() => ended(session, first) !== undefined);
    await session.send('two');
    const second = session.runOwn('echo second');
    await until(() => ended(session, second) !== undefined);
    await session.undo(1);
    expect(commandsOn(session.lines()).map((one) => one.id)).toEqual([first]);
    await session.send('three');
    expect(seenBy(requests[2])).toContain('$ echo first');
    expect(seenBy(requests[2])).not.toContain('$ echo second');
  });
});

describe('what is told of them', () => {
  const at = '2026-12-23T00:00:00.000Z';
  const facts = (...all: object[]): Line[] => all.map((fact, line) => ({ at, line, ...fact }) as Line);
  const one = (id: string, text: string): object[] => [
    { kind: 'command', id, command: `run ${id}`, cwd: '/p', by: 'person' },
    { kind: 'command-end', id, ok: true, text, ms: 10 },
  ];

  it('has a limit: the latest whole, an earlier long one by its end', () => {
    const long = 'x'.repeat(MOST_TOLD - 1000);
    const news = commandNews(facts(...one('p1', `${long}END1`), ...one('p2', `${long}END2`)))!;
    expect(news.commands).toEqual(['p1', 'p2']);
    expect(news.text.length).toBeLessThan(MOST_TOLD + 2000);
    expect(news.text).toContain(`${long}END2`);
    expect(news.text).toMatch(/run p1\n\[… \d+ characters before this left out …\]\nx+END1/);
  });

  it('nothing to tell: none', () => {
    expect(commandNews([])).toBeUndefined();
    expect(commandNews(facts({ kind: 'turn-start', n: 1, after: 0, by: 'person' }, ...one('p1', 'a'), { kind: 'said', who: 'app', text: '…', commands: ['p1'] }))).toBeUndefined();
  });
});
