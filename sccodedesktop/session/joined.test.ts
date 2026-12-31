/** The servers a session is joined to: what is kept of it, what the model is told, and what the lock then lets be done there. */

import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { check } from '@sccode/home/format';
import { openHome } from '@sccode/home/store';
import { wayTo, type Asking, type Confinement } from '@sccode/hands';
import type { Answer, Model, Request } from '@sccode/kernel';

import { until } from '../limits.ts';
import { APP_SEED, openSession, type Session, type SessionSetup } from './session.ts';
import type { SessionServer } from './servers.ts';
import { posixShell } from './testing.ts';

const open: Session[] = [];
afterAll(async () => {
  for (const session of open) await session.close();
});

const calls = (...commands: string[]): Answer => ({ said: [], calls: commands.map((command) => ({ tool: 'shell', args: { command } })), cost: {}, finish: 'calls' });
const done: Answer = { said: [{ type: 'text', text: 'Done.' }], calls: [], cost: {}, finish: 'end' };
const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };

function setup(answers: (Answer | (() => Answer))[], more: Partial<SessionSetup> = {}, yes = true) {
  const root = mkdtempSync(join(tmpdir(), 'sccode-joined-'));
  const project = join(root, 'web');
  mkdirSync(project);
  // What stands for ssh says what it was asked, after the settings.
  const stand = join(root, 'stands-for-ssh.mjs');
  writeFileSync(stand, "process.stdout.write('there: ' + JSON.stringify(process.argv.slice(4)) + '\\n');\n");
  const way = wayTo(root, join(root, 'config'), { ssh: { program: process.execPath, first: [stand] } });
  const all: SessionServer[] = [
    { name: 'web-1', address: 'deploy@web-1.example', hosts: ['web-1.example'], system: 'Debian 12', added: '2026-12-01T00:00:00Z' },
    { name: 'db', address: 'db.example', hosts: ['db.example'], added: '2026-12-01T00:00:00Z' },
  ];
  /** What a session does with its way there. */
  const routes: string[] = [];
  const asked: Asking[] = [];
  const requests: Request[] = [];
  const model: Model = {
    async ask(request) {
      requests.push(request);
      const next = answers.shift();
      if (next === undefined) throw new Error('the script ran out');
      return typeof next === 'function' ? next() : next;
    },
  };
  const home = openHome(join(root, '.sccode'), APP_SEED);
  const start = (its: Partial<SessionSetup> = {}): Session => {
    const session = openSession({ home, project, model, confinement: notShutIn, snapshots: false, shell: posixShell, env: process.env, timeZone: 'UTC', servers: { itself: ({ server }) => [server], keys: () => [], all: () => all, wayFor: (joined) => (routes.push('begun'), { way: () => way, changed: () => routes.push(`joined ${all.filter(joined).map(({ name }) => name).join(', ')}`), close: () => routes.push('closed') }), machine: () => { throw new Error('none here'); }, stand: () => [], meant: () => ({ not: 'address' }), enter: async () => ({ why: 'none here' }) }, ask: async (question) => (asked.push(question), yes), ...more, ...its });
    open.push(session);
    return session;
  };
  return { session: start(), start, asked, requests, all, routes };
}
const told = (request: Request): string => JSON.stringify(request);
const results = (session: Session): string[] => session.lines().flatMap((line) => (line.kind === 'result' ? [line.text ?? ''] : []));
const gates = (session: Session): string[] => session.lines().flatMap((line) => (line.kind === 'gate' ? [`${String(line.allow)} ${line.rule ?? line.by}`] : []));

describe('a session and the servers', () => {
  it('knows only the names of the others until the person joins it to one; then the model is told of it, and reaches it by its name', async () => {
    const { session, requests, asked } = setup([done, calls("ssh web-1 'df -h /'"), done]);
    await session.send('hello');
    expect(told(requests[0]!)).toContain("- Other servers of the person's: web-1, db. ");
    expect(told(requests[0]!)).not.toContain('.example');
    expect(session.joinServer('elsewhere')).toBe(false);
    expect(session.joinServer('web-1')).toBe(true);
    expect(session.joinServer('web-1')).toBe(true);
    expect(session.servers()).toEqual(['web-1']);
    await session.send('is the disk full?');
    expect(told(requests[1]!)).toContain("Servers of the person's this session works on: web-1 (deploy@web-1.example, Debian 12). `ssh <name> '<command>'` runs a command there");
    // It only looks there: not asked, and it goes by the way that comes first on PATH.
    expect(asked).toEqual([]);
    expect(gates(session)).toEqual(['true looks']);
    expect(results(session)[0]).toContain('there: ["web-1","df -h /"]');
    expect(session.lines().filter((line) => line.kind === 'set').map((line) => [line.what, line.to, line.by])).toEqual([['servers', ['web-1'], 'person']]);
    expect(check(session.lines()).broken).toEqual([]);
    session.leaveServer('web-1');
    expect(session.servers()).toEqual([]);
  }, 20_000);

  it('one it is not joined to is asked about in full access too, once; the yes joins it', async () => {
    const { session, asked } = setup([calls('ssh db uptime'), calls('ssh db reboot'), done]);
    session.setMode('trust');
    const heard: string[][] = [];
    session.on((event) => void (event.kind === 'servers' && heard.push([...event.servers])));
    await session.send('restart the database');
    expect(asked.map(({ joins }) => joins)).toEqual([['db']]);
    expect(session.servers()).toEqual(['db']);
    expect(heard).toEqual([['db']]);
    expect(results(session)).toHaveLength(2);
    expect(results(session).every((text) => text.includes('there:'))).toBe(true);
  }, 20_000);

  it('with a no, nothing runs there and nothing is joined', async () => {
    const { session } = setup([calls('ssh db uptime'), done], {}, false);
    session.setMode('trust');
    await session.send('look');
    expect(session.servers()).toEqual([]);
    expect(results(session)[0]).not.toContain('there:');
  }, 20_000);

  it('opened again it is joined as it was; one the person took away since is not told of', async () => {
    const { session, start, requests, all } = setup([done, done]);
    session.joinServer('web-1');
    session.joinServer('db');
    await session.send('hello');
    await session.close();
    all.pop();
    const again = start({ id: session.id });
    expect(again.servers()).toEqual(['web-1', 'db']);
    await again.send('and now?');
    expect(told(requests[1]!)).toContain('works on: web-1 (deploy@web-1.example, Debian 12).');
  }, 20_000);

  it('has a way there of its own, told of each change, which its members go by and which ends with it', async () => {
    const { session, routes, asked, requests } = setup([
      { said: [], calls: [{ tool: 'member', args: { task: 'Look at the database.', name: 'looker' } }], cost: {}, finish: 'calls' },
      calls('ssh db uptime'),
      done,
      done,
      done,
    ]);
    session.setMode('trust');
    expect(session.joinServer('web-1')).toBe(true);
    await session.send('have it looked at');
    await until(() => requests.length >= 4 && !session.running);
    expect(asked.map(({ joins }) => joins)).toEqual([['db']]);
    session.leaveServer('web-1');
    await session.close();
    expect(routes).toEqual(['begun', 'joined web-1', 'joined web-1, db', 'joined db', 'closed']);
  }, 20_000);

  it('another server of the name of one that was taken away is another: it is asked about, and joined by a yes', async () => {
    const { session, start, requests, asked, all } = setup([done, done, calls('ssh db uptime'), done, done]);
    session.joinServer('web-1');
    session.joinServer('db');
    await session.send('hello');
    await session.close();
    await new Promise((later) => setTimeout(later, 5));
    all[1] = { name: 'db', address: 'other.example', hosts: ['other.example'], added: new Date().toISOString() };
    let again = start({ id: session.id });
    expect(again.servers()).toEqual(['web-1']);
    await again.send('and now?');
    expect(told(requests[1]!)).toContain('works on: web-1 (deploy@web-1.example, Debian 12).');
    again.setMode('trust');
    await again.send('look at the database');
    expect(asked.map(({ joins }) => joins)).toEqual([['db']]);
    expect(again.servers()).toEqual(['web-1', 'db']);
    await again.close();
    again = start({ id: session.id });
    expect(again.servers()).toEqual(['web-1', 'db']);
    await again.send('and now?');
    expect(told(requests[4]!)).toContain('db (other.example)');
    // One that goes on from it as a session of its own is joined to the same, and no more than it to another of the name.
    const fork = start({ from: { session: again.id, turn: 1 } });
    expect(fork.servers()).toEqual(['web-1', 'db']);
    all[0] = { ...all[0]!, added: new Date(Date.now() + 60_000).toISOString() };
    expect([fork.servers(), again.servers()]).toEqual([['db'], ['db']]);
    all[0] = { ...all[0], added: '2026-12-01T00:00:00Z' };
    // Added while the clock of this computer was ahead: a yes holds all the same.
    all.push({ name: 'ahead', address: 'ahead.example', hosts: ['ahead.example'], added: new Date(Date.now() + 8 * 3_600_000).toISOString() });
    expect(again.joinServer('ahead')).toBe(true);
    expect(again.servers()).toEqual(['web-1', 'db', 'ahead']);
  }, 20_000);

  it('a new one begins joined to those it is given', async () => {
    const { start } = setup([]);
    const session = start({ joins: ['db'] });
    expect(session.servers()).toEqual(['db']);
    expect(session.lines().find((line) => line.kind === 'set')).toMatchObject({ what: 'servers', to: ['db'], by: 'app' });
  });
});

describe('the way there', () => {
  it('passes words on as they were written', () => {
    if (process.platform === 'win32') return;
    const root = mkdtempSync(join(tmpdir(), "sccode way'there-"));
    const stand = join(root, 'ssh');
    writeFileSync(stand, '#!/bin/sh\nfor one in "$@"; do printf "<%s>" "$one"; done\n');
    chmodSync(stand, 0o700);
    const { bin } = wayTo(root, join(root, 'config'), { ssh: { program: stand } });
    expect(execFileSync(join(bin, 'ssh'), ['web-1', `echo "a  b" $HOME 'c'`], { encoding: 'utf8' })).toBe(`<-F><${join(root, 'config')}><web-1><echo "a  b" $HOME 'c'>`);
  });
});
