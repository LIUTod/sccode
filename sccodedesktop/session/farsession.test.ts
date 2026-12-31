/** A session whose project lies on a server: what it is told, where its hands work, what the person is asked, and going back. */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { wayTo, type Asking, type Confinement } from '@sccode/hands';
import { check } from '@sccode/home/format';
import { openHome } from '@sccode/home/store';
import type { Answer, Model, Request } from '@sccode/kernel';

import { canBeFar, madeUpMachine, madeUpPlace } from '../hands/far/testing.ts';
import { until } from '../limits.ts';
import type { SessionServer } from './servers.ts';
import { APP_SEED, openSession, type Session, type SessionSetup } from './session.ts';
import { posixShell } from './testing.ts';

const open: Session[] = [];
afterAll(async () => {
  for (const session of open) await session.close();
});

const calls = (...all: [string, unknown][]): Answer => ({ said: [], calls: all.map(([tool, args]) => ({ tool, args })), cost: {}, finish: 'calls' });
const run = (...commands: string[]): Answer => calls(...commands.map((command): [string, unknown] => ['shell', { command }]));
const says = (text: string): Answer => ({ said: [{ type: 'text', text }], calls: [], cost: {}, finish: 'end' });
const done = says('Done.');
const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };

function setup(answers: (Answer | (() => Answer | Promise<Answer>))[], more: Partial<SessionSetup> = {}, yes: boolean | ((asking: Asking) => boolean) = true) {
  const root = mkdtempSync(join(tmpdir(), 'sccode-farsession-'));
  const home = openHome(join(root, '.sccode'), APP_SEED);
  const its = madeUpMachine();
  const place = madeUpPlace(home, its);
  const there = (path: string): string => join(its.folder, path);
  mkdirSync(there('src'));
  writeFileSync(there('package.json'), '{ "name": "shop" }\n');
  writeFileSync(there('AGENTS.md'), 'Prices are kept in cents.\n');
  writeFileSync(there('src/app.js'), 'const price = 1;\nconst name = "shop";\n');
  const git = (...args: string[]): string => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: its.folder, encoding: 'utf8' });
  git('init', '-q', '-b', 'sale');
  git('add', '.');
  git('commit', '-qm', 'first');
  const all: SessionServer[] = [
    { name: 'web-1', address: 'deploy@192.0.2.9', hosts: ['192.0.2.9'], system: 'Debian 12', added: place.added },
    { name: 'db', address: 'db.example', hosts: ['db.example'], added: '2026-12-01T00:00:00Z' },
  ];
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
  const way = wayTo(root, join(root, 'config'), { ssh: { program: process.execPath, first: ['-e', ''] } });
  const start = (its_: Partial<SessionSetup> = {}): Session => {
    const session = openSession({
      home,
      project: place.project,
      model,
      confinement: notShutIn,
      shell: posixShell,
      env: process.env,
      timeZone: 'UTC',
      user: join(root, 'user'),
      servers: { keys: () => [], all: () => all, itself: ({ server }) => [server], wayFor: () => ({ way: () => way, changed: () => undefined, close: () => undefined }), machine: () => its.machine, stand: () => [], meant: () => ({ not: 'address' }), enter: async () => ({ why: 'none here' }) },
      ask: async (asking) => (asked.push(asking), typeof yes === 'function' ? yes(asking) : yes),
      ...more,
      ...its_,
    });
    open.push(session);
    return session;
  };
  return { session: start(), start, asked, requests, all, its, there, place, home, git };
}
const told = (request: Request): string => JSON.stringify(request);
const results = (session: Session): string[] => session.lines().flatMap((line) => (line.kind === 'result' ? [line.text ?? ''] : []));
const gates = (session: Session): string[] => session.lines().flatMap((line) => (line.kind === 'gate' ? [`${String(line.allow)} ${line.rule ?? line.by}`] : []));

describe.skipIf(!canBeFar)('a session whose project lies on a server', () => {
  it('its terminals are there: what is entered in one is asked about by the server\'s own rule', async () => {
    const { session, its, asked, there } = setup([
      calls(['python', { code: "print(sccode.call('terminal.open', {'command': 'touch from-terminal; pwd'}))" }]),
      calls(['python', { code: "print(sccode.call('terminal.type', {'terminal': 1, 'text': 'sudo systemctl restart nginx', 'enter': True}))" }]),
      done,
    ], {}, false);
    await session.send('look');
    expect(results(session)[0]).toContain('Opened terminal 1 on web-1.');
    expect(results(session)[0]).toContain(its.folder);
    expect(existsSync(there('from-terminal'))).toBe(true);
    expect(asked.map(({ why, on }) => [why, on?.name])).toEqual([['changes more of the server than the project: sudo systemctl restart nginx', 'web-1']]);
  }, 60_000);

  it('is told of the server, the instructions and the branch there, and its hands work there by its paths', async () => {
    const { session, requests, its, there, place, asked, home } = setup([
      run('pwd; echo $SSH_CONNECTION'),
      calls(['read', { path: 'src/app.js' }]),
      calls(['edit', { path: 'src/app.js', old_string: 'price = 1', new_string: 'price = 100' }], ['write', { path: 'src/tax/rate.js', content: 'export const rate = 0.09;\n' }]),
      run('cat src/app.js src/tax/rate.js && touch built'),
      done,
    ]);
    await session.send('prices in cents');
    const first = told(requests[0]!);
    expect(first).toContain('web-1 (deploy@192.0.2.9, Debian 12) is where the project is');
    expect(first).toContain(`${its.folder} on the server web-1`);
    expect(first).toContain('Prices are kept in cents.');
    expect(first).toContain('sale');
    expect(first).toContain('package.json');
    // It is told where it is once, not as one of the servers it can go to, and its stand-in is nobody's business.
    expect(first).not.toContain("Servers of the person's this session works on");
    for (const request of requests) expect(told(request)).not.toContain(place.root);
    expect(results(session)[0]).toContain(its.folder);
    expect(results(session)[0]).toContain('192.0.2.1 50000');
    expect(readFileSync(there('src/app.js'), 'utf8')).toBe('const price = 100;\nconst name = "shop";\n');
    expect(readFileSync(there('src/tax/rate.js'), 'utf8')).toBe('export const rate = 0.09;\n');
    expect(existsSync(there('built'))).toBe(true);
    // Its own work in the project is not asked about.
    expect(asked).toEqual([]);
    expect(session.snapshots()).toBeUndefined();
    expect(check(session.lines()).broken).toEqual([]);
    expect(existsSync(join(home.root, 'sessions', session.id))).toBe(true);
    // Nothing was put on the server for it.
    expect(execFileSync('find', [its.user], { encoding: 'utf8' }).trim().split('\n')).toEqual([its.user]);
  }, 30_000);

  it('files go between it and this computer: one there for Python, one of the person\'s into the project, which an undo takes back', async () => {
    const mine = join(mkdtempSync(join(tmpdir(), 'sccode-given-')), 'logo.png');
    writeFileSync(mine, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]));
    const code = (text: string): Answer => calls(['python', { code: text }]);
    const { session, requests, there, asked } = setup([
      code("print(open(sccode.call('project.get', {'path': 'package.json'})['text'].rsplit(': ', 1)[1]).read())"),
      code(`print(sccode.call('project.put', {'from': '${mine}', 'path': 'public/logo.png'})['text'])`),
      code(`print(sccode.call('project.put', {'from': '${mine}', 'path': 'src/app.js'}))`),
      code(`print(sccode.call('project.put', {'from': '${mine}', 'path': 'src/app.js', 'replace': True})['text'])`),
      code(`print(sccode.call('project.put', {'from': '${mine}', 'path': '/srv-made-up/logo.png'}))`),
      done,
    ], {}, ({ action }) => action.kind !== 'write');
    await session.send('the logo');
    expect(told(requests[0]!)).toContain('project.put');
    const said = results(session).join('\n');
    for (const its of ['"name": "shop"', `Copied to ${there('public/logo.png')} (8 bytes).`, `${there('src/app.js')} exists (`]) expect(said).toContain(its);
    expect(readFileSync(there('public/logo.png'))).toHaveLength(8);
    expect(readFileSync(there('src/app.js'))).toHaveLength(8);
    // Into the project without a question; elsewhere there it is one.
    expect(asked.map(({ why }) => why)).toEqual(['write outside the project: /srv-made-up/logo.png']);
    expect(check(session.lines()).broken).toEqual([]);
    const plan = await session.planUndo(0);
    expect(plan.files.map(({ path, does }) => [path.endsWith('logo.png'), does])).toEqual([[true, 'remove'], [false, 'restore']]);
    await session.undo(0);
    expect(existsSync(there('public/logo.png'))).toBe(false);
    expect(readFileSync(there('src/app.js'), 'utf8')).toContain('const price = 1;');
  }, 60_000);

  it('leave given for the session is kept in its record under a name of its own, and holds there when it is opened again', async () => {
    const { session, start, asked } = setup([run('pm2 restart made-up-shop'), done, run('pm2 restart made-up-shop'), done], {}, false);
    const rule = { allow: 'run', command: 'pm2 restart', on: 'web-1' } as const;
    const kept = (of: Session): unknown => of.lines().findLast((line) => line.kind === 'set' && line.what === 'allowed');
    session.allow(rule);
    expect(kept(session)).toMatchObject({ to: [{ allow: 'run-on', command: 'pm2 restart', on: 'web-1' }] });
    await session.close();
    const again = start({ id: session.id });
    expect(again.allowed()).toEqual([rule]);
    await again.send('restart it');
    expect(asked).toEqual([]);
    // Taken back, it is asked about again.
    expect(again.disallow(rule)).toBe(true);
    expect(kept(again)).toMatchObject({ to: [] });
    await again.send('and again');
    expect(asked).toHaveLength(1);
    // One that begins with the leave of another keeps it the same way.
    const next = start({ begins: { mode: 'ask', allowed: [rule, { allow: 'browse' }] } });
    expect(next.allowed()).toEqual([rule, { allow: 'browse' }]);
    expect(kept(next)).toMatchObject({ to: [{ allow: 'run-on', command: 'pm2 restart', on: 'web-1' }, { allow: 'browse' }] });
  }, 60_000);

  it('counts as joined to that server, which cannot be left, and to no other', async () => {
    const { session, all } = setup([done]);
    expect(session.servers()).toEqual(['web-1']);
    session.leaveServer('web-1');
    expect(session.servers()).toEqual(['web-1']);
    expect(session.joinServer('db')).toBe(true);
    expect(session.servers()).toEqual(['web-1', 'db']);
    session.leaveServer('db');
    expect(session.servers()).toEqual(['web-1']);
    expect(await session.addFolder(tmpdir())).toBeDefined();
    // Another server that took the name and address of none is not the one the project is on.
    all[0] = { ...all[0]!, address: 'root@198.51.100.7', added: new Date(Date.now() + 1000).toISOString() };
    expect(session.servers()).toEqual([]);
  }, 20_000);

  it('asks before the server itself is changed, before what cannot be taken back, and before keys are read', async () => {
    const { session, asked, there } = setup([run('systemctl restart nginx'), run('rm -rf ../other'), run('cat .env'), calls(['read', { path: '.env' }]), run('npm test'), done], {}, false);
    writeFileSync(there('.env'), 'TOKEN=1\n');
    mkdirSync(there('../other'));
    await session.send('go');
    expect(asked.map(({ why }) => why.split(':')[0])).toEqual(['changes more of the server than the project', 'cannot be taken back', 'print a file that holds keys', expect.stringContaining('read')]);
    expect(asked.every(({ on }) => on?.name === 'web-1')).toBe(true);
    expect(gates(session).at(-1)).toBe('true in-the-project');
  }, 30_000);

  it('goes back: what the file tools changed there is put back, what was changed since stays, and what commands did is said', async () => {
    const { session, there } = setup([
      calls(['edit', { path: 'src/app.js', old_string: 'price = 1', new_string: 'price = 2' }], ['write', { path: 'new/a.txt', content: 'a\n' }], ['write', { path: 'b.txt', content: 'b\n' }]),
      done,
      run('echo built > out.txt'),
      done,
    ]);
    await session.send('one');
    await session.send('two');
    writeFileSync(there('b.txt'), 'the person\n');
    const plan = await session.planUndo(0);
    expect(plan.files.map(({ path, does, kept }) => [path.slice(path.indexOf('/shop/') + 6), does, kept])).toEqual([
      ['b.txt', 'remove', 'changed'],
      ['new/a.txt', 'remove', undefined],
      ['src/app.js', 'restore', undefined],
    ]);
    expect(plan.partial?.turns).toEqual([2]);
    const back = await session.undo(0);
    expect(back.restored).toHaveLength(2);
    expect(back.kept.map(({ reason }) => reason)).toEqual(['changed']);
    expect(readFileSync(there('src/app.js'), 'utf8')).toContain('price = 1;');
    expect(existsSync(there('new/a.txt'))).toBe(false);
    expect(readFileSync(there('b.txt'), 'utf8')).toBe('the person\n');
    expect(readFileSync(there('out.txt'), 'utf8')).toBe('built\n');
    // And forward again.
    const again = await session.undo(2);
    expect(again.restored).toHaveLength(2);
    expect(readFileSync(there('src/app.js'), 'utf8')).toContain('price = 2;');
    expect(readFileSync(there('new/a.txt'), 'utf8')).toBe('a\n');
  }, 30_000);

  it('a file is put back and edited by the person there, its permissions kept', async () => {
    const { session, there, place } = setup([calls(['edit', { path: 'src/app.js', old_string: 'price = 1', new_string: 'price = 2' }]), done]);
    execFileSync('chmod', ['755', there('src/app.js')]);
    await session.send('one');
    const path = join(place.project, 'src/app.js');
    const back = await session.takeBack({ path, to: 'before' });
    expect(back.line).toBeDefined();
    expect(readFileSync(there('src/app.js'), 'utf8')).toContain('price = 1;');
    writeFileSync(there('src/app.js'), 'other\n');
    expect((await session.takeBack({ path, to: 'head', force: true })).line).toBeDefined();
    expect(readFileSync(there('src/app.js'), 'utf8')).toBe('const price = 1;\nconst name = "shop";\n');
    expect(statSync(there('src/app.js')).mode & 0o777).toBe(0o755);
    const made = await session.edit({ path: 'notes/new.txt', text: 'mine\n' });
    expect(made.edited).toHaveProperty('hash');
    expect(readFileSync(there('notes/new.txt'), 'utf8')).toBe('mine\n');
  }, 30_000);

  it('a member works there too, in a folder of the project when one is named', async () => {
    const { session, there, requests, place } = setup([
      calls(['member', { task: 'Write the rate.', name: 'taxes', folder: 'src' }]),
      calls(['write', { path: 'rate.js', content: '9\n' }]),
      run('pwd'),
      says('Written.'),
      done,
    ]);
    await session.send('have the rate written');
    expect(readFileSync(there('src/rate.js'), 'utf8')).toBe('9\n');
    const result = results(session)[0]!;
    expect(result).toContain('Written.');
    expect(result).toContain('src/rate.js');
    expect(result).not.toContain('gone now');
    for (const request of requests) expect(told(request)).not.toContain(place.root);
    // Its work is the session's, to be gone back on with it.
    expect((await session.planUndo(0)).files).toHaveLength(1);
    await session.undo(0);
    expect(existsSync(there('src/rate.js'))).toBe(false);
    const again = setup([calls(['member', { task: 'Look.', name: 'outside', folder: '/etc' }]), done]);
    await again.session.send('look');
    expect(results(again.session)[0]).toContain('is not inside this project');
  }, 40_000);

  it('a server that is not reached keeps no turn from beginning; the model is told, and told again once it is', async () => {
    const { session, its, requests } = setup([run('pwd'), done, done]);
    its.down('ssh: connect to host 192.0.2.9 port 22: Connection refused');
    await session.send('go');
    expect(told(requests[0]!)).toContain('web-1 was not reached as this was told');
    expect(results(session)[0]).toContain('web-1');
    expect(results(session)[0]).toContain('refused');
    its.down(undefined);
    await session.send('and now');
    const news = told(requests.at(-1)!);
    expect(news).toContain('AGENTS.md): new; the file holds what it says now');
    expect(news).toContain('a git repository on branch sale');
    expect(news).toContain('No longer so:\\n- web-1 was not reached');
  }, 40_000);

  it('the commands of the person run there, and a note about the project rests on its files there', async () => {
    const { session, its, home, place } = setup([calls(['remember', { kind: 'environment', about: 'project', note: 'Prices are kept in cents.', files: ['AGENTS.md'] }]), done]);
    session.runOwn('pwd');
    await until(() => JSON.stringify(session.lines()).includes(its.folder));
    await session.send('keep that');
    expect(results(session)[0]).toContain('Noted in');
    expect(results(session)[0]).toContain('AGENTS.md');
    expect(home.root).not.toBe(place.root);
  }, 30_000);
});
