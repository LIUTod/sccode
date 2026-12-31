import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FarMachine } from '@sccode/hands';
import { addServer, changeServer, openHome, readServers, type FarServer, type Home, type ServerPatch } from '@sccode/home/store';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { canBeFar } from '../hands/far/testing.ts';
import { madeUpSsh, type MadeUpServer } from '../hands/servers/testing.ts';
import { until } from '../limits.ts';
import { dayOf, MOST_NOTES, NO_LOG, PART_MS, PARTS, readLog, withReading } from './serverlog.ts';
import { AWAY_MS, CHECKS_A_DAY, LASTS_MS, openServers, type Servers, type ServersSetup } from './servers.ts';

/** The networks this computer is in; undefined: as it is. */
const network = vi.hoisted(() => ({ faces: undefined as object | undefined }));
vi.mock('node:os', async (actual) => {
  const os = await actual<typeof import('node:os')>();
  return { ...os, networkInterfaces: () => network.faces ?? os.networkInterfaces() };
});

describe('what is kept of a server', () => {
  test('a day of readings in equal parts, each their mean, with nothing where nothing was read', () => {
    const now = new Date('2026-12-30T10:00:00Z');
    const at = (parts: number): Date => new Date(now.getTime() - parts * PART_MS);
    let log = NO_LOG;
    for (const [when, cpu] of [[at(PARTS + 3), 0.9], [at(2), 0.2], [at(2), 0.4], [now, 0.5]] as const) log = withReading(log, when, { cpu, memory: 0.5, disk: 0.1 });
    const day = dayOf(log, 'cpu', now);
    expect(day).toHaveLength(PARTS);
    expect(day.slice(-3)).toEqual([0.3, null, 0.5]);
    expect(day.filter((one) => one !== null)).toHaveLength(2);
    expect(log.parts).toHaveLength(2);
  });
});

describe('the servers', () => {
  let open: Servers | undefined;
  afterEach(() => {
    open?.close();
    open = undefined;
    network.faces = undefined;
  });

  function begin(world: Readonly<Record<string, MadeUpServer>>, more: Partial<ServersSetup> = {}, home: Home = openHome(mkdtempSync(join(tmpdir(), 'sccode-servers-')), 'Own words.')) {
    const made = madeUpSsh(world);
    const news: string[] = [];
    let ahead = 0;
    /** The clock is the computer's, and what was put to it. */
    const now = (): Date => new Date(Date.now() + ahead);
    const start = (): Servers =>
      (open = openServers({
        home,
        now,
        environment: async () => process.env,
        person: made.home,
        ssh: made.ssh,
        changed: () => undefined,
        news: (server, what) => news.push(`${server} ${what.kind}${'what' in what ? ` ${what.what}` : 'name' in what ? ` ${what.name}` : ''}`),
        paces: { near: 40, far: 40, again: [60] },
        ...more,
      }));
    const servers = start();
    return { servers, made, news, home, now, start, pass: (ms: number) => void (ahead += ms), state: (name: string) => open!.one(name)?.state };
  }
  const kinds = (servers: Servers, name: string): string[] => servers.one(name)!.notes.map(({ kind }) => kind);

  test('its address is the one it is reached at; what it calls itself within its own network stands beside', async () => {
    const { servers, state } = begin({
      'web-1.example': { at: '203.0.113.12', own: '172.16.0.5' },
      // A proxy of this computer answers names with addresses of its own; another host stands between.
      'web-2.example': { at: '198.18.0.31', own: '172.16.0.6' },
      'web-3.example': { at: '198.18.0.32', own: '203.0.113.14' },
      '203.0.113.15': { at: '198.18.0.33', own: '10.0.0.4' },
      'nas.example': { at: '192.168.1.8', own: '192.168.1.8' },
      'db.example': { at: null, own: '10.0.0.9' },
      'old.example': { at: '203.0.113.16', own: '203.0.113.16', older: true },
      'bare.example': { at: null, own: null },
    });
    const at = async (typed: string, name = typed.split('.')[0]!): Promise<readonly [string | undefined, string | undefined]> => {
      expect(servers.add(typed)).toBeUndefined();
      await until(() => state(name) === 'ok');
      const { ip, inner } = servers.one(name)!;
      return [ip, inner];
    };
    expect(await at('web-1.example')).toEqual(['203.0.113.12', '172.16.0.5']);
    expect(await at('web-2.example')).toEqual(['172.16.0.6', undefined]);
    expect(await at('web-3.example')).toEqual(['203.0.113.14', undefined]);
    expect(await at('root@203.0.113.15', '203.0.113.15')).toEqual(['203.0.113.15', '10.0.0.4']);
    expect(await at('nas.example')).toEqual(['192.168.1.8', undefined]);
    expect(await at('db.example')).toEqual(['10.0.0.9', undefined]);
    expect(await at('old.example')).toEqual(['203.0.113.16', undefined]);
    expect(await at('bare.example')).toEqual([undefined, undefined]);
  });

  test('the projects that work with it: the last first, each once, until one is taken away; kept with it', async () => {
    const { servers, home, state, start } = begin({ 'web-1.example': {} });
    servers.add('web-1.example');
    await until(() => state('web-1') === 'ok');
    expect(servers.one('web-1')!.projects).toEqual([]);
    for (const project of ['/work/shop', '/work/api', '/work/shop']) servers.works('web-1', project);
    expect(servers.one('web-1')!.projects).toEqual(['/work/shop', '/work/api']);
    expect(servers.forSessions.all()).toMatchObject([{ name: 'web-1', projects: ['/work/shop', '/work/api'] }]);
    servers.works('web-1', '/work/api', false);
    servers.works('gone', '/work/api');
    expect(readServers(home)[0]!.projects).toEqual(['/work/shop']);
    servers.close();
    expect(start().one('web-1')!.projects).toEqual(['/work/shop']);
  });

  test('one is added once it was read, and stands as it is', async () => {
    const { servers, home, state } = begin({ 'web-1.example': { cpu: 0.3, memory: 0.5, disk: 0.6, runs: { uptime: 'up 42 days\n' } } });
    expect(servers.list()).toEqual([]);
    expect(servers.reach()).toBeUndefined();
    expect(servers.add('rm -rf /')).toBe('address');
    expect(servers.add('ssh deploy@web-1.example')).toBeUndefined();
    expect(servers.coming()).toMatchObject({ name: 'web-1', address: 'deploy@web-1.example', step: 'net' });
    // Not one of them until it was read.
    expect(readServers(home)).toEqual([]);
    await until(() => state('web-1') === 'ok');
    expect(servers.coming()).toBeUndefined();
    expect(readServers(home)).toMatchObject([{ name: 'web-1', to: 'deploy@web-1.example' }]);
    const one = servers.one('web-1')!;
    expect(one).toMatchObject({ ip: '192.0.2.9', system: 'Debian 12', cores: 2, by: 'publickey', others: 1, looks: false, services: [{ name: 'nginx', kind: 'service', is: 'ok' }] });
    expect(one.readings.map(({ id, of, line }) => [id, Math.round(of * 10) / 10, line])).toEqual([['cpu', 0.3, 0.9], ['memory', 0.5, 0.9], ['disk', 0.6, 0.85]]);
    expect(one.net!.down).toBeGreaterThan(one.net!.up);
    expect(kinds(servers, 'web-1')).toEqual(['added']);
    expect(servers.add('deploy@web-1.example')).toBe('there');
    // Another of that name is called otherwise.
    expect(servers.add('ops@web-1.other')).toBeUndefined();
    expect(servers.coming()?.name).toBe('web-1-2');
    await until(() => servers.coming()?.why !== undefined);
    expect(servers.coming()).toMatchObject({ why: 'name' });
    servers.leave();
    expect(servers.coming()).toBeUndefined();
    expect(servers.forSessions.all()).toEqual([{ name: 'web-1', address: 'deploy@web-1.example', hosts: ['web-1.example'], system: 'Debian 12', added: readServers(home)[0]!.added }]);
    if (process.platform !== 'win32') expect(execFileSync(join(servers.forSessions.wayFor(() => true).way()!.bin, 'ssh'), ['web-1', 'uptime'], { encoding: 'utf8' })).toBe('up 42 days\n');
    expect(readFileSync(servers.reach()!.config, 'utf8')).toContain('Host web-1\n  HostName web-1.example\n  User deploy\n');
  });

  test('one that runs Windows is found out as it is added, and asks for its password once', async () => {
    const { servers, state, made } = begin({ 'win.example': { windows: true, password: 'made-up-word', memory: 0.5, unknown: true }, 'bsd.example': { system: 'FreeBSD 14.2', unread: '' } });
    expect(servers.add('win.example')).toBeUndefined();
    await until(() => servers.coming()?.asks?.kind === 'print');
    servers.answer(undefined, 'yes');
    await until(() => servers.coming()?.asks?.kind === 'password');
    servers.answer(undefined, 'made-up-word');
    await until(() => state('win') === 'ok');
    expect(servers.one('win')).toMatchObject({ system: 'Windows Server 2022', by: 'password' });
    expect(servers.one('win')!.readings).toHaveLength(3);
    // It is known now: reached again, it is not taken for another first.
    const dialled = (): number => readFileSync(made.log, 'utf8').split('\n').length;
    const before = dialled();
    servers.retry('win');
    await until(() => dialled() > before && state('win') === 'ok');
    expect(dialled()).toBe(before + 1);

    // One not known here is added, stands well, and is told of when it is away.
    expect(servers.add('bsd.example')).toBeUndefined();
    await until(() => state('bsd') === 'ok');
    expect(servers.one('bsd')).toMatchObject({ system: 'FreeBSD 14.2', unread: 'system', readings: [], services: [] });
    made.set({ 'bsd.example': { down: 'ssh: connect to host bsd.example port 22: Connection refused' } });
    await until(() => state('bsd') === 'away');
    made.set({ 'bsd.example': { system: 'FreeBSD 14.2', unread: '' } });
    await until(() => state('bsd') === 'ok');
  });

  test("a key not known yet and a password wait for the person, and what they gave is written nowhere", async () => {
    const { servers, state, home, made } = begin({ 'db.example': { unknown: true, password: 'made-up-word' } });
    servers.add('db.example');
    await until(() => servers.coming()?.asks !== undefined);
    expect(servers.coming()).toMatchObject({ step: 'print', asks: { kind: 'print', key: { kind: 'ED25519' } } });
    servers.answer(undefined, 'yes');
    await until(() => servers.coming()?.asks?.kind === 'password');
    expect(servers.coming()?.step).toBe('login');
    servers.answer(undefined, 'wrong');
    await until(() => servers.coming()?.asks?.again === true);
    servers.answer(undefined, 'made-up-word');
    await until(() => state('db') === 'ok');
    expect(servers.one('db')?.by).toBe('password');
    // The connection breaks: it comes back with what was given, and nothing is asked.
    made.set({ 'db.example': { password: 'made-up-word', memory: 0.8 } });
    await until(() => servers.one('db')!.readings[1]!.of > 0.79);
    made.set({ 'db.example': { password: 'made-up-word', memory: 0.8, down: 'client_loop: send disconnect: Broken pipe' } });
    await until(() => state('db') === 'away');
    expect(servers.one('db')).toMatchObject({ why: 'lost', said: 'client_loop: send disconnect: Broken pipe' });
    // As it was read last, not as it was on the average of the while before.
    expect(servers.one('db')!.readings.map(({ id, of, all }) => [id, Math.round(of * 100), all !== undefined])).toEqual([['cpu', 10, false], ['memory', 80, true], ['disk', 30, true]]);
    made.set({ 'db.example': { password: 'made-up-word' } });
    await until(() => state('db') === 'ok');
    // Changed there: the one that was given is not good any more, and it waits.
    made.set({ 'db.example': { password: 'another', down: 'closed' } });
    await until(() => state('db') === 'away');
    made.set({ 'db.example': { password: 'another' } });
    await until(() => servers.one('db')?.asks !== undefined);
    expect(servers.one('db')?.asks).toMatchObject({ kind: 'password', again: true });
    for (const file of ['servers.json', 'derived/servers/db.json']) expect(readFileSync(join(home.root, file), 'utf8'), file).not.toContain('made-up-word');
    expect(readFileSync(servers.reach()!.config, 'utf8')).not.toContain('made-up-word');
  });

  test('a reading over its line is told once it lasts, once, and noted when it is over', async () => {
    const { servers, made, news, pass, state } = begin({ 'web-1.example': {} });
    servers.add('web-1.example');
    await until(() => state('web-1') === 'ok');
    made.set({ 'web-1.example': { cpu: 0.97, programs: { ffmpeg: 1e9 } } });
    await until(() => servers.one('web-1')!.readings[0]!.of > 0.9);
    // A moment over it is nothing.
    expect(state('web-1')).toBe('ok');
    expect(news).toEqual([]);
    pass(LASTS_MS.cpu);
    await until(() => state('web-1') === 'over');
    expect(news).toEqual(['web-1 over cpu']);
    // Which program it is takes two looks more.
    await until(() => servers.one('web-1')?.trouble?.what === 'cpu' && 'most' in servers.one('web-1')!.trouble!);
    expect(servers.one('web-1')?.trouble).toMatchObject({ what: 'cpu', most: { name: 'ffmpeg' } });
    pass(60_000);
    servers.hush('web-1');
    expect(servers.one('web-1')?.quiet).toBe(true);
    made.set({ 'web-1.example': {} });
    await until(() => servers.one('web-1')!.readings[0]!.of < 0.9);
    pass(LASTS_MS.cpu);
    await until(() => state('web-1') === 'ok');
    expect(kinds(servers, 'web-1')).toEqual(['back', 'over', 'added']);
    await until(() => servers.one('web-1')?.quiet === undefined);
    expect(news).toHaveLength(1);
    // A line set lower holds from the next look on; a disk is told at once.
    servers.change('web-1', { lines: { disk: 0.2 } });
    await until(() => state('web-1') === 'over');
    expect(news).toEqual(['web-1 over cpu', 'web-1 over disk']);
  });

  /** One server whose processors are as `read` sets them, once that was read; `at` is the time it was. */
  async function withLoad() {
    const its = begin({ 'web-1.example': {} });
    its.servers.add('web-1.example');
    await until(() => its.state('web-1') === 'ok');
    const one = () => its.servers.one('web-1')!;
    const read = async (cpu: number, more: MadeUpServer = {}): Promise<void> => {
      its.made.set({ 'web-1.example': { cpu, ...more } });
      await until(() => its.state('web-1') !== 'away' && Math.abs(one().readings[0]!.of - cpu) < 0.001);
    };
    return { ...its, one, read };
  }

  test('the time nothing was read in is not counted to a reading over its line: a sleep, a connection that ended', async () => {
    const { made, news, now, one, pass, read, state } = await withLoad();
    await read(0.97);
    pass(8 * 3_600_000);
    const woke = now().getTime();
    await until(() => one().notes.some(({ kind }) => kind === 'unwatched'));
    // Over it before the night and at the first look after it.
    expect(news).toEqual([]);
    expect(one()).toMatchObject({ state: 'ok', readings: [{ of: 0.97 }, {}, {}] });
    await read(0.96);
    made.set({ 'web-1.example': { down: 'Timeout, server web-1.example not responding.' } });
    await until(() => state('web-1') === 'away');
    pass(LASTS_MS.cpu + 60_000);
    await read(0.95);
    expect(state('web-1')).toBe('ok');
    expect(news.filter((one) => one.includes('over'))).toEqual([]);
    // From then on it is.
    pass(LASTS_MS.cpu);
    await until(() => state('web-1') === 'over');
    expect(news.filter((one) => one.includes('over'))).toEqual(['web-1 over cpu']);
    expect(Date.parse(one().trouble!.since)).toBeGreaterThan(woke + LASTS_MS.cpu);
  });

  test('one that swings about its line is told once, and is well once it was under it for as long as it takes to be told', async () => {
    const { servers, made, news, one, pass, read, state } = await withLoad();
    await read(0.97);
    pass(LASTS_MS.cpu);
    await until(() => state('web-1') === 'over');
    servers.hush('web-1');
    const { since } = one().trouble!;
    for (let n = 0; n < 3; n += 1) {
      await read(0.5);
      pass(LASTS_MS.cpu - 60_000);
      await read(0.51);
      expect(one()).toMatchObject({ state: 'over', quiet: true, trouble: { what: 'cpu', since, under: expect.any(String) as string } });
      await read(0.97);
      pass(LASTS_MS.cpu + 60_000);
      await read(0.96);
      expect(one()).toMatchObject({ state: 'over', quiet: true, trouble: { what: 'cpu', since } });
      expect(one().trouble).not.toHaveProperty('under');
    }
    expect(news).toEqual(['web-1 over cpu']);
    expect(kinds(servers, 'web-1')).toEqual(['over', 'added']);
    // What was read before a connection ended is not counted to it either.
    await read(0.5);
    made.set({ 'web-1.example': { down: 'Timeout, server web-1.example not responding.' } });
    await until(() => state('web-1') === 'away');
    pass(LASTS_MS.cpu + 60_000);
    await read(0.51);
    expect(state('web-1')).toBe('over');
    pass(LASTS_MS.cpu);
    await until(() => state('web-1') === 'ok');
    const [back] = one().notes.filter(({ kind }) => kind === 'back' || kind === 'over');
    expect(back).toMatchObject({ kind: 'back', what: 'cpu', line: 0.9, ms: Date.parse(back!.at) - Date.parse(since) });
    await until(() => one().quiet === undefined);
    // Then it is news again; of two, the one that is over its line now is what is wrong.
    await read(0.97, { memory: 0.95 });
    pass(LASTS_MS.cpu);
    await until(() => news.filter((one) => one.includes('over')).length === 3);
    expect(one().trouble).toMatchObject({ what: 'memory' });
    await read(0.96, { memory: 0.4 });
    expect(one().trouble).toMatchObject({ what: 'cpu' });
    // A line the person sets holds at once, and what is under it is not wrong any more.
    servers.change('web-1', { lines: { cpu: 0.99 } });
    expect(one().notes[0]).toMatchObject({ kind: 'back', what: 'cpu', line: 0.9 });
    expect(one().trouble).toMatchObject({ what: 'memory', under: expect.any(String) as string });
  });

  test('before it is told, a moment under its line does not begin the time anew, and moments over it do not add up', async () => {
    const { news, now, one, pass, read, state } = await withLoad();
    const began = now().getTime();
    for (let n = 0; n < 3; n += 1) {
      await read(0.97);
      await read(0.5);
      pass(LASTS_MS.cpu - 1000);
      await read(0.51);
    }
    await read(0.97);
    expect(news).toEqual([]);
    expect(state('web-1')).toBe('ok');
    const over = now().getTime();
    pass(LASTS_MS.cpu - 60_000);
    await read(0.96);
    await read(0.5);
    await read(0.97);
    expect(news).toEqual([]);
    pass(60_000);
    await until(() => state('web-1') === 'over');
    expect(news).toEqual(['web-1 over cpu']);
    const since = Date.parse(one().trouble!.since);
    expect(since).toBeGreaterThan(began + 2 * LASTS_MS.cpu);
    expect(since).toBeLessThanOrEqual(over);
  });

  test('the ports its programs take connections at are read when they are asked for, and forgotten with the connection', async () => {
    const { servers, made, state } = begin({ 'web-1.example': {} });
    servers.add('web-1.example');
    await until(() => state('web-1') === 'ok');
    expect(servers.one('web-1')?.listens).toBeUndefined();
    servers.listens('web-1');
    await until(() => servers.one('web-1')?.listens !== undefined);
    expect(servers.one('web-1')?.listens).toEqual([{ port: 80, by: 'nginx' }, { port: 3000, by: 'node' }, { port: 3306 }]);
    // Asked again, they are as they are then; there may be none.
    made.set({ 'web-1.example': { listens: [] } });
    servers.listens('web-1');
    await until(() => servers.one('web-1')?.listens?.length === 0);
    made.set({ 'web-1.example': { down: 'ssh: connect to host web-1.example port 22: Connection refused' } });
    await until(() => state('web-1') === 'away');
    expect(servers.one('web-1')?.listens).toBeUndefined();
  });

  test('a service that fails is told; one that had failed when the server was added is not', async () => {
    const failed = (name: string): string => `Id=${name}.service\nActiveState=failed\nSubState=failed`;
    const { servers, made, news, state } = begin({ 'web-1.example': { services: failed('old') } });
    servers.add('web-1.example');
    await until(() => state('web-1') === 'ok');
    expect(servers.one('web-1')?.services).toMatchObject([{ name: 'old', is: 'bad' }]);
    expect(news).toEqual([]);
    expect(made.log).toContain('world.json.log');
  });

  test('away is told once it lasts, and again how long it was', async () => {
    const { servers, made, news, pass, state } = begin({ 'web-1.example': {} });
    servers.add('web-1.example');
    await until(() => state('web-1') === 'ok');
    made.set({ 'web-1.example': { down: 'ssh: connect to host web-1.example port 22: Operation timed out' } });
    await until(() => servers.one('web-1')?.why === 'timeout' || servers.one('web-1')?.why === 'offline');
    if (servers.one('web-1')?.why === 'offline') return; // A computer in no network says nothing of its servers.
    expect(news).toEqual([]);
    pass(AWAY_MS);
    await until(() => news.length > 0);
    expect(news).toEqual(['web-1 away']);
    // As it was last.
    expect(servers.one('web-1')!.readings.map(({ id }) => id)).toEqual(['cpu', 'memory', 'disk']);
    made.set({ 'web-1.example': {} });
    await until(() => state('web-1') === 'ok');
    expect(kinds(servers, 'web-1')).toEqual(['again', 'away', 'added']);
  });

  test('stops when it is not to be watched, goes on when it is, and is gone when removed', async () => {
    const { servers, state, home, now } = begin({ 'web-1.example': {} });
    servers.add('web-1.example');
    await until(() => state('web-1') === 'ok');
    servers.change('web-1', { paused: now().toISOString() });
    expect(state('web-1')).toBe('off');
    await new Promise((wait) => setTimeout(wait, 150));
    expect(state('web-1')).toBe('off');
    servers.change('web-1', { paused: null });
    expect(state('web-1')).toBe('comes');
    await until(() => state('web-1') === 'ok');
    servers.remove('web-1');
    expect(servers.list()).toEqual([]);
    expect(readServers(home)).toEqual([]);
    expect(existsSync(join(home.derived, 'servers/web-1.json'))).toBe(false);
    expect(() => servers.retry('web-1')).toThrow('there is no server web-1');
  });

  test('those of before are watched again, and the time nothing was read is said', async () => {
    const first = begin({ 'web-1.example': {} });
    first.servers.add('web-1.example');
    await until(() => first.state('web-1') === 'ok');
    first.servers.close();
    expect(readLog(first.home, 'web-1').parts).toHaveLength(1);
    first.pass(3_600_000);
    const again = first.start();
    expect(again.list().map(({ name, state }) => [name, state])).toEqual([['web-1', 'comes']]);
    await until(() => first.state('web-1') === 'ok');
    expect(again.one('web-1')!.notes[0]).toMatchObject({ kind: 'unwatched' });
  });

  test("the hosts of the person's own settings are offered by their names, and one of them is reached by those", async () => {
    const { servers, made, state } = begin({ '192.0.2.8': {} });
    writeFileSync(join(made.home, '.ssh/config'), 'Host staging\n  HostName 192.0.2.8\n  User ops\n  Port 2222\n  IdentityFile ~/.ssh/work\n');
    expect(servers.known()).toEqual([{ name: 'staging', to: 'ops@192.0.2.8', port: 2222 }]);
    expect(servers.add('staging', true)).toBeUndefined();
    await until(() => state('staging') === 'ok');
    // What theirs says of it is not said again: the key it names stays in force.
    expect(readFileSync(servers.reach()!.config, 'utf8')).toMatch(/^Host staging\n(?: {2}Control.*\n)*\nHost \*\n/);
    expect(servers.known()).toEqual([]);
    // By its address it is the same one.
    expect(servers.add('ops@192.0.2.8 -p 2222')).toBe('there');
    expect(servers.forSessions.all()).toMatchObject([{ name: 'staging', hosts: ['192.0.2.8'], port: 2222 }]);
  });

  test("a host of the person's own settings is taken out of the list and put back; their file is not written, and its name still reaches it", async () => {
    const { servers, start, made, state } = begin({ '192.0.2.8': {} });
    const path = join(made.home, '.ssh/config');
    const theirs = 'Host staging\n  HostName 192.0.2.8\n\nHost old\n  HostName 192.0.2.9\n  User root\n';
    writeFileSync(path, theirs);
    const names = (all = servers): string[] => all.known().map(({ name }) => name);
    expect(names()).toEqual(['staging', 'old']);
    servers.unlist('old', true);
    expect(names()).toEqual(['staging']);
    // One that is in their settings no more is passed over.
    servers.unlist('gone', true);
    servers.unlist('old', false);
    expect(names()).toEqual(['staging', 'old']);
    servers.unlist('old', true);
    servers.unlist('staging', true);
    servers.close();
    const again = start();
    expect(names(again)).toEqual([]);
    expect(again.add('staging')).toBeUndefined();
    await until(() => again.one('staging')?.state === 'ok');
    expect(state('staging')).toBe('ok');
    // The same name for another machine is another host.
    writeFileSync(path, theirs.replace('192.0.2.9', '192.0.2.10'));
    expect(names(again)).toEqual(['old']);
    expect(readFileSync(path, 'utf8')).toContain('HostName 192.0.2.10');
  });

  test('looked through at its time once a day; the agent is given it only when something is found, and not without end', async () => {
    const asked: string[] = [];
    const { servers, now, state, pass } = begin({ 'web-1.example': {}, 'db.example': { disk: 0.95 } }, { check: (server, about) => (asked.push(`${server.name} ${about}`), `s${String(asked.length)}`) });
    for (const [name, to] of [['web-1', 'web-1.example'], ['db', 'db.example']] as const) {
      servers.add(to);
      await until(() => ['ok', 'over'].includes(state(name) ?? ''));
    }
    // Told of at once; not looked into, for the person did not say so.
    await until(() => state('db') === 'over');
    expect(asked).toEqual([]);
    const at = (minutes: number): string => new Date(now().getTime() + minutes * 60_000).toTimeString().slice(0, 5);
    if (now().getHours() === 0 || now().getHours() === 23) return; // The time set would be of another day.
    servers.change('web-1', { patrol: at(-1) });
    servers.change('db', { patrol: at(-1) });
    servers.beat(now());
    servers.beat(now());
    expect(asked).toEqual(['db patrol']);
    expect(servers.one('web-1')!.notes[0]).toMatchObject({ kind: 'patrol', needs: 0 });
    expect(servers.one('db')!.notes[0]).toMatchObject({ kind: 'patrol', needs: 1, session: 's1' });
    // Over and over again: so often a day.
    servers.change('db', { looks: true });
    for (let n = 0; n < CHECKS_A_DAY + 2; n += 1) {
      servers.change('db', { lines: { disk: 0.99 } });
      await until(() => state('db') === 'ok');
      servers.change('db', { lines: { disk: 0.5 } });
      await until(() => state('db') === 'over');
      pass(5 * 60_000);
      await until(() => kinds(servers, 'db').filter((kind) => kind === 'over').length === n + 2);
      // It is read before the clock leaps again: two such leaps at once are a time it was not watched.
      const { up } = servers.one('db')!;
      await until(() => servers.one('db')!.up !== up);
    }
    expect(asked).toHaveLength(CHECKS_A_DAY);
    expect(asked.slice(1).every((one) => one === 'db over')).toBe(true);
  });

  test.skipIf(process.platform === 'win32')('a command goes through the open connection of its server still, once another server is removed', async () => {
    const { servers, state } = begin({ 'old.example': {}, 'db.example': { password: 'made-up', runs: { uptime: 'up 3 days\n' } } }, {}, openHome(mkdtempSync('/tmp/sccode-'), '')); // The path of a socket has to be short.
    servers.add('old.example');
    await until(() => state('old') === 'ok');
    servers.add('db.example');
    await until(() => servers.coming()?.asks !== undefined);
    servers.answer(undefined, 'made-up');
    await until(() => state('db') === 'ok');
    const uptime = (): string => execFileSync(join(servers.forSessions.wayFor(() => true).way()!.bin, 'ssh'), ['db', 'uptime'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    expect(uptime()).toBe('up 3 days\n');
    servers.remove('old');
    expect(uptime()).toBe('up 3 days\n');
  });

  test.skipIf(process.platform === 'win32')('what a session has running reaches those it is joined to now, and goes with the session', async () => {
    const { servers, state } = begin({ 'web-1.example': { runs: { uptime: 'web up\n' } }, 'db.example': { password: 'made-up', runs: { uptime: 'db up\n' } } }, {}, openHome(mkdtempSync('/tmp/sccode-'), ''));
    const joined = new Set<string>();
    const [its, other] = [servers.forSessions.wayFor(({ name }) => joined.has(name)), servers.forSessions.wayFor(() => false)];
    expect(its.way()).toBeUndefined();
    servers.add('web-1.example');
    await until(() => state('web-1') === 'ok');
    servers.add('db.example');
    await until(() => servers.coming()?.asks !== undefined);
    servers.answer(undefined, 'made-up');
    await until(() => state('db') === 'ok');
    // As in a terminal that was opened before the first was joined.
    const { bin } = its.way()!;
    const uptime = (name: string): string | undefined => {
      try {
        return execFileSync(join(bin, 'ssh'), [name, 'uptime'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
      } catch {
        return undefined;
      }
    };
    const both = (): unknown[] => [uptime('web-1'), uptime('db')];
    expect(both()).toEqual([undefined, undefined]);
    joined.add('db');
    its.changed();
    expect(both()).toEqual([undefined, 'db up\n']);
    // Its connection is another from now on.
    servers.retry('db');
    await until(() => both()[1] === 'db up\n');
    joined.add('web-1');
    joined.delete('db');
    its.changed();
    expect(both()).toEqual(['web up\n', undefined]);
    expect(other.way()!.bin).not.toBe(bin);
    its.close();
    expect([existsSync(bin), existsSync(other.way()!.bin)]).toEqual([false, true]);
    its.changed();
    expect(its.way()).toBeUndefined();
    const { bin: left } = other.way()!;
    servers.close();
    await until(() => !existsSync(left));
  });

  test('settings that cannot be written now are a connection that did not come about, tried again', async () => {
    const { servers, state, made } = begin({ 'web-1.example': {}, 'db.example': {} });
    servers.add('web-1.example');
    await until(() => state('web-1') === 'ok');
    const its = servers.forSessions.wayFor(() => true);
    const { config } = servers.reach()!;
    // As with a full disk, or a file another program holds.
    mkdirSync(`${config}.partial`);
    servers.retry('web-1');
    await until(() => state('web-1') === 'away');
    expect(servers.one('web-1')).toMatchObject({ why: 'other', said: expect.stringContaining('EISDIR') });
    rmdirSync(`${config}.partial`);
    servers.retry('web-1');
    await until(() => state('web-1') === 'ok');
    // One session's are no matter of the server's.
    mkdirSync(join(its.way()!.bin, '..', 'config.partial'));
    made.set({ 'web-1.example': { system: 'Debian 13' } });
    servers.retry('web-1');
    await until(() => servers.one('web-1')?.system === 'Debian 13');
    expect(state('web-1')).not.toBe('away');
    // It cannot be told that the session left one: it reaches none, rather than that one still.
    const { bin } = its.way()!;
    its.changed();
    expect(existsSync(bin)).toBe(false);
    expect(readFileSync(join(its.way()!.bin, '..', 'config'), 'utf8')).toContain('Host web-1\n');
    servers.remove('web-1');
    expect(servers.one('web-1')).toBeUndefined();
  });

  test('a key in a file of its own: as it was typed or chosen, told to ssh by where it is, and changed without the server being another', async () => {
    const { servers, made, home, state } = begin({ 'web-1.example': {}, 'db.example': {} });
    const [web, other] = [join(made.home, 'web.pem'), join(made.home, '.ssh', 'other')];
    for (const one of [web, other, join(made.home, '.ssh', 'id_rsa')]) writeFileSync(one, 'made up');
    const told = (): string => readFileSync(servers.reach()!.config, 'utf8');
    // A file that is not there is said, and nothing is dialled; chosen after that, it holds.
    expect(servers.add('ssh -i gone.pem deploy@web-1.example')).toBe('key');
    expect(servers.coming()).toBeUndefined();
    expect(servers.add('ssh -i gone.pem -J ops@gate.example deploy@web-1.example', undefined, web)).toBeUndefined();
    expect(servers.coming()).toMatchObject({ name: 'web-1', key: web });
    await until(() => state('web-1') === 'ok');
    expect(told()).toContain(`  Port 22\n  IdentityFile "${web.replaceAll('\\', '/')}"\n  IdentitiesOnly yes\n  ProxyJump ops@gate.example\n`);
    expect(readServers(home)).toMatchObject([{ name: 'web-1', to: 'deploy@web-1.example', key: web, jump: 'ops@gate.example' }]);
    expect(servers.one('web-1')).toMatchObject({ key: web, jump: 'ops@gate.example' });
    expect(servers.forSessions.keys()).toEqual([web]);
    expect(servers.forSessions.all()).toMatchObject([{ name: 'web-1', key: web }]);
    // Typed where another was chosen before: the one that is typed.
    expect(servers.change('web-1', { to: 'ssh -i ~/.ssh/other deploy@web-1.example' })).toBeUndefined();
    expect(readServers(home)[0]).toMatchObject({ key: join(made.home, '.ssh', 'other') });
    expect(readServers(home)[0]).not.toHaveProperty('jump');
    await until(() => state('web-1') === 'ok');
    // Another key is no other machine: what was read of it stays in sight.
    expect(servers.change('web-1', { key: web })).toBeUndefined();
    expect(servers.one('web-1')!.readings).toHaveLength(3);
    expect(servers.change('web-1', { key: join(made.home, 'gone.pem') })).toBe('key');
    // Not watched, the commands of a session go there by the new one all the same.
    servers.change('web-1', { paused: new Date().toISOString() });
    servers.change('web-1', { key: other });
    expect(told()).toContain(`IdentityFile "${other.replaceAll('\\', '/')}"`);
    servers.change('web-1', { key: null });
    expect(told()).not.toContain('IdentityFile');
    // One by custom kept as a key is asked about as before: git signs in with it too.
    servers.change('web-1', { key: '~/.ssh/id_rsa' });
    expect(readServers(home)[0]).toMatchObject({ key: join(made.home, '.ssh', 'id_rsa') });
    expect(servers.forSessions.keys()).toEqual([]);
  });

  test('what was given for one address is not given to another of that name', async () => {
    const { servers, state } = begin({ 'db.wrong': { password: 'of the other' }, 'db.example': { password: 'made-up' }, 'db.moved': { password: 'new there' } });
    servers.add('db.wrong');
    await until(() => servers.coming()?.asks !== undefined);
    servers.answer(undefined, 'typed for the first');
    await until(() => servers.coming()?.asks?.again === true);
    servers.answer(undefined, 'of the other, by mistake');
    servers.leave();
    // A slip in the address: added again as it is meant.
    servers.add('db.example');
    await until(() => servers.coming()?.asks !== undefined);
    expect(servers.coming()?.asks?.again).toBeUndefined();
    servers.answer(undefined, 'made-up');
    await until(() => state('db') === 'ok');
    servers.change('db', { to: 'db.moved' });
    await until(() => servers.one('db')?.asks !== undefined);
    expect(servers.one('db')?.asks?.again).toBeUndefined();
  });

  test('one behind another asks for the password of each, and is let in again by what was given to each', async () => {
    const { servers, made, state } = begin({ 'db.example': { password: 'of the server', through: { host: 'gate.example', password: 'of the gate' } } });
    servers.add('db.example');
    await until(() => servers.coming()?.asks !== undefined);
    servers.answer(undefined, 'of the gate');
    await until(() => servers.coming()?.asks !== undefined);
    expect(servers.coming()!.asks).toEqual({ kind: 'password', text: "deploy@db.example's password:" });
    servers.answer(undefined, 'of the server');
    await until(() => state('db') === 'ok');
    made.set({ 'db.example': { down: 'kex_exchange_identification: Connection closed by remote host' } });
    await until(() => state('db') === 'away');
    made.set({ 'db.example': { password: 'of the server', through: { host: 'gate.example', password: 'of the gate' } } });
    await until(() => state('db') === 'ok' || servers.one('db')?.asks !== undefined);
    expect(servers.one('db')?.asks).toBeUndefined();
  });

  test('one that cannot be kept, for its file cannot be read, says so, and everything else goes on', async () => {
    const { servers, home, state } = begin({ 'web-1.example': {}, 'db.example': {} });
    servers.add('db.example');
    await until(() => state('db') === 'ok');
    writeFileSync(join(home.root, 'servers.json'), '{ "servers": ');
    expect(() => servers.remove('db')).toThrow('servers.json');
    servers.add('web-1.example');
    await until(() => servers.coming()?.why !== undefined);
    expect(servers.coming()).toMatchObject({ name: 'web-1', why: 'other', said: expect.stringContaining('servers.json') as string });
    expect(servers.list()).toMatchObject([{ name: 'db', state: 'ok' }]);
    servers.leave();
    expect(servers.coming()).toBeUndefined();
  });

  test('one of its name that came into the file meanwhile stays as it is', async () => {
    const { servers, home, state } = begin({ 'web-1.example': {} });
    servers.add('web-1.example');
    addServer(home, { name: 'web-1', to: 'other.example', added: '2026-12-30T00:00:00Z' });
    await until(() => servers.coming() === undefined);
    expect(readServers(home)).toMatchObject([{ to: 'other.example' }]);
    expect(state('web-1')).toBeUndefined();
  });

  test('so often a day is so often, however much else happens that day', async () => {
    const asked: string[] = [];
    const { servers, made, state, pass, start, news } = begin({ 'db.example': {} }, { check: ({ name }) => (asked.push(name), `s${String(asked.length)}`) });
    pass(new Date().setHours(12, 0, 0, 0) - Date.now()); // Its day does not end meanwhile.
    servers.add('db.example');
    await until(() => state('db') === 'ok');
    servers.change('db', { looks: true });
    const units = (from: number, count: number, is: string): string => Array.from({ length: count }, (_, n) => `Id=job${String(from + n)}.service\nActiveState=${is}`).join('\n\n');
    const stand = async (services: string, as: string, told: number): Promise<void> => {
      made.set({ 'db.example': { services } });
      pass(60_000);
      await until(() => state('db') === as && news.length === told);
    };
    await stand(units(0, MOST_NOTES, 'failed'), 'over', MOST_NOTES);
    await stand(units(0, MOST_NOTES, 'active'), 'ok', MOST_NOTES);
    expect(kinds(servers, 'db')).not.toContain('check');
    await stand(units(100, 5, 'failed'), 'over', MOST_NOTES + 5);
    expect(asked).toHaveLength(CHECKS_A_DAY);
    // Nor does it begin anew with sccode.
    await stand(units(100, 5, 'active'), 'ok', MOST_NOTES + 5);
    servers.close();
    start();
    await until(() => state('db') === 'ok');
    await stand(units(200, 5, 'failed'), 'over', MOST_NOTES + 10);
    expect(asked).toHaveLength(CHECKS_A_DAY);
  });

  test('what goes to and fro is told once, and again only when it lasts', async () => {
    const { servers, made, state, pass, news } = begin({ 'db.example': { containers: 'job|Up 2 hours', disk: 0.8 } });
    servers.add('db.example');
    await until(() => state('db') === 'ok');
    const stand = async (containers: string, disk: number, as: string): Promise<void> => {
      made.set({ 'db.example': { containers, disk } });
      pass(60_000);
      await until(() => state('db') === as && servers.one('db')!.services.some(({ is }) => is === 'bad') === containers.includes('Restarting'));
    };
    for (let n = 0; n < 4; n += 1) {
      await stand('job|Restarting (1) 5 seconds ago', 0.8, 'over');
      await stand('job|Up 3 seconds', 0.8, 'ok');
    }
    expect(news).toEqual(['db failed job']);
    expect(kinds(servers, 'db')).toEqual(['well', 'failed', 'added']);
    // Down for good this time.
    await stand('job|Restarting (1) 40 seconds ago', 0.8, 'over');
    expect(news).toHaveLength(1);
    pass(5 * 60_000);
    await until(() => news.length === 2);
    // The same of a disk about its line.
    await stand('job|Up 2 minutes', 0.86, 'over');
    expect(news.slice(2)).toEqual(['db over disk']);
    await stand('job|Up 3 minutes', 0.84, 'ok');
    await stand('job|Up 4 minutes', 0.86, 'over');
    expect(news).toHaveLength(3);
    pass(5 * 60_000);
    await until(() => news.length === 4);
  });

  test('what failed before sccode was started again is wrong still, and no news', async () => {
    const { servers, made, state, pass, news, start } = begin({ 'db.example': { services: 'Id=left.service\nActiveState=failed' } });
    servers.add('db.example');
    await until(() => state('db') === 'ok'); // As it was found: the person knows, or it does not matter.
    made.set({ 'db.example': { services: 'Id=left.service\nActiveState=failed\n\nId=nginx.service\nActiveState=failed' } });
    pass(60_000);
    await until(() => state('db') === 'over');
    servers.close();
    const again = start();
    await until(() => state('db') !== 'comes');
    expect(again.one('db')).toMatchObject({ state: 'over', trouble: { what: 'service', name: 'nginx' } });
    expect(news).toEqual(['db failed nginx']);
    made.set({ 'db.example': { services: 'Id=left.service\nActiveState=failed\n\nId=nginx.service\nActiveState=active' } });
    pass(60_000);
    await until(() => state('db') === 'ok');
    expect(kinds(again, 'db')).toEqual(['well', 'failed', 'added']);
  });

  test('a night the computer slept is told as that, though the connection is gone when it wakes', async () => {
    const { servers, made, state, pass, news } = begin({ 'web-1.example': {} });
    servers.add('web-1.example');
    await until(() => state('web-1') === 'ok');
    made.set({ 'web-1.example': { down: 'Timeout, server web-1.example not responding.' } });
    pass(8 * 3_600_000);
    await until(() => state('web-1') === 'away');
    made.set({ 'web-1.example': {} });
    await until(() => state('web-1') === 'ok');
    expect(kinds(servers, 'web-1')).toEqual(['unwatched', 'added']);
    expect(news).toEqual([]);
  });

  test('back in a network, this computer was not the one to blame: how long a server is away begins then', async () => {
    const { servers, made, state, now, pass, news } = begin({ 'web-1.example': {} });
    servers.add('web-1.example');
    await until(() => state('web-1') === 'ok');
    network.faces = {};
    made.set({ 'web-1.example': { down: 'ssh: Could not resolve hostname web-1.example: nodename nor servname provided, or not known' } });
    await until(() => servers.one('web-1')?.why === 'offline');
    const { since } = servers.one('web-1')!;
    pass(2 * 3_600_000);
    servers.beat(now());
    await new Promise((done) => setTimeout(done, 500)); // Tried again meanwhile.
    expect(servers.one('web-1')).toMatchObject({ why: 'offline', since });
    // The network is there, and names are not known yet.
    network.faces = { en0: [{ internal: false, address: '192.0.2.1' }] };
    await until(() => servers.one('web-1')?.why === 'name');
    servers.beat(now());
    expect(news).toEqual([]);
    pass(AWAY_MS);
    servers.beat(now());
    expect(news).toEqual(['web-1 away']);
  });

  test('one that can be read only in part has not answered, and is tried again', async () => {
    const { servers, made, state } = begin({ 'web-1.example': {} });
    servers.add('web-1.example');
    await until(() => state('web-1') === 'ok');
    made.set({ 'web-1.example': { choked: true } });
    await until(() => state('web-1') === 'away');
    expect(servers.one('web-1')).toMatchObject({ why: 'silent', step: 'read' });
    made.set({ 'web-1.example': {} });
    await until(() => state('web-1') === 'ok');
    // By the same connection all the while: a command of a session may be under way through it.
    expect(readFileSync(made.log, 'utf8').trim().split('\n')).toHaveLength(1);
  });

  test('with another address, nothing of the server before is said to be of this one', async () => {
    const units = 'Id=old-shop.service\nActiveState=failed\n\nId=old-queue.service\nActiveState=active';
    const { servers, made, home, state, pass, news } = begin({ 'db.example': { disk: 0.8 }, 'db.moved': { system: 'Alpine 3.20', disk: 0.2, slow: 400, services: 'Id=new-cache.service\nActiveState=failed' } });
    servers.add('db.example');
    await until(() => state('db') === 'ok');
    made.set({ 'db.example': { disk: 0.8, services: units } });
    pass(60_000);
    await until(() => state('db') === 'over');
    expect(news).toEqual(['db failed old-shop']);
    // By hand as well as in the window.
    const file = join(home.root, 'servers.json');
    writeFileSync(file, readFileSync(file, 'utf8').replace('db.example', 'db.moved'));
    servers.beat(new Date());
    const coming = servers.one('db')!;
    expect(coming).toMatchObject({ state: 'comes', address: 'db.moved', services: [], others: 0, readings: [] });
    for (const its of ['ip', 'system', 'by', 'cores', 'trouble'] as const) expect(coming[its], its).toBeUndefined();
    await until(() => state('db') !== 'comes');
    // What is wrong there as it is found is no news, as with one that is added.
    expect(servers.one('db')).toMatchObject({ state: 'ok', system: 'Alpine 3.20', services: [{ name: 'new-cache', is: 'bad' }] });
    expect(news).toHaveLength(1);
    expect(servers.one('db')!.readings[2]!.past.filter((one) => one !== null)).toEqual([0.2]);
  });

  test('for as long as the person paused it is told as that, also when sccode was started again meanwhile', async () => {
    const { servers, start, state, now, pass } = begin({ 'web-1.example': {} });
    servers.add('web-1.example');
    await until(() => state('web-1') === 'ok');
    const pausedFor = async (between: () => Servers): Promise<void> => {
      servers.change('web-1', { paused: now().toISOString() });
      pass(3_600_000);
      const its = between();
      pass(3_600_000);
      its.change('web-1', { paused: null });
      await until(() => state('web-1') === 'ok');
      const [last] = its.one('web-1')!.notes;
      expect(last).toMatchObject({ kind: 'unwatched', paused: true });
      expect(Math.round((last as { ms: number }).ms / 3_600_000)).toBe(2);
    };
    await pausedFor(() => servers);
    expect(kinds(servers, 'web-1')).toEqual(['unwatched', 'added']);
    await pausedFor(() => (servers.close(), start()));
    expect(kinds(open!, 'web-1')).toEqual(['unwatched', 'unwatched', 'added']);
  });

  test('a server the file does not hold any more is not watched; one written into it is', async () => {
    const { servers, home, state, now } = begin({ 'web-1.example': {}, 'db.example': {} });
    servers.add('web-1.example');
    await until(() => state('web-1') === 'ok');
    writeFileSync(join(home.root, 'servers.json'), '{}');
    addServer(home, { name: 'db', to: 'db.example', added: now().toISOString() });
    servers.beat(now());
    expect(servers.list().map(({ name }) => name)).toEqual(['db']);
    // Half written by hand: those known go on.
    writeFileSync(join(home.root, 'servers.json'), '{ "db": ');
    servers.beat(now());
    expect(servers.list().map(({ name }) => name)).toEqual(['db']);
  });
});

describe.runIf(canBeFar)('the one a project lies on', () => {
  let open: Servers | undefined;
  afterEach(() => {
    open?.close();
    open = undefined;
  });
  const place = (to = 'deploy@web-1.example'): FarServer => ({ server: 'web-1', added: '2026-12-30T10:00:00.000Z', to });
  function begin(its: MadeUpServer = {}, change: ServerPatch = {}) {
    const home = openHome(mkdtempSync(join(tmpdir(), 'sccode-servers-')), 'Own words.');
    const user = realpathSync.native(mkdtempSync(join(tmpdir(), 'sccode-account-')));
    mkdirSync(join(user, 'shop'));
    writeFileSync(join(user, 'shop', 'a.txt'), 'there\n');
    const made = madeUpSsh({ 'web-1.example': { ...its, real: user } });
    addServer(home, { name: 'web-1', to: 'deploy@web-1.example', added: place().added });
    if (Object.keys(change).length > 0) changeServer(home, 'web-1', change);
    const servers = (open = openServers({ home, now: () => new Date(), environment: async () => process.env, person: made.home, ssh: made.ssh, changed: () => undefined, news: () => undefined, paces: { near: 40, far: 40, again: [60_000] } }));
    return { servers, made, home, folder: join(user, 'shop'), machine: servers.forSessions.machine(place()) };
  }
  const read = (machine: FarMachine, folder: string): Promise<string> => machine.files(async (files) => ((its) => ('bytes' in its ? its.bytes.toString() : ''))(await files.read(join(folder, 'a.txt'), 100)), true);
  const runs = async (machine: FarMachine, folder: string): Promise<string> => (await machine.ask('cat a.txt; pwd', folder)).out.toString();

  test('its files and commands go by the connection there is, also where that is on its way only', async () => {
    const { servers, machine, folder } = begin();
    expect(await Promise.all([read(machine, folder), runs(machine, folder)])).toEqual(['there\n', `there\n${folder}\n`]);
    expect(servers.forSessions.machine(place())).toBe(machine);
  });

  test('one that asks for a password is waited for until the person gave it, and given it again where a connection is not shared', async () => {
    const { servers, machine, folder } = begin({ password: 'open' });
    const comes = read(machine, folder);
    await until(() => servers.one('web-1')?.asks !== undefined);
    servers.answer('web-1', 'open');
    expect(await comes).toBe('there\n');
    // Not watched from now on: each command signs in for itself.
    servers.change('web-1', { paused: '2026-12-30T10:00:00.000Z' });
    expect(await runs(machine, folder)).toBe(`there\n${folder}\n`);
  });

  test('what cannot be reached says why, and is tried again by the next that is to be done there', async () => {
    const { servers, made, machine, folder } = begin({ down: 'ssh: connect to host web-1.example port 22: Connection refused' });
    await until(() => servers.one('web-1')?.state === 'away');
    await expect(runs(machine, folder)).rejects.toThrow('Connection refused');
    made.set({ 'web-1.example': { real: join(folder, '..') } });
    expect(await runs(machine, folder)).toBe(`there\n${folder}\n`);
  });

  test('one the person has not watched is worked on all the same', async () => {
    const { servers, machine, folder } = begin({}, { paused: '2026-12-30T10:00:00.000Z' });
    expect(servers.one('web-1')?.state).toBe('off');
    expect(await runs(machine, folder)).toBe(`there\n${folder}\n`);
  });

  test('taken away, nothing goes there any more; another of its name is another', async () => {
    const { servers, machine, home, folder } = begin();
    expect(await read(machine, folder)).toBe('there\n');
    servers.remove('web-1');
    await expect(read(machine, folder)).rejects.toThrow('not among the servers');
    addServer(home, { name: 'web-1', to: 'deploy@other.example', added: '2026-12-31T10:00:00.000Z' });
    servers.beat(new Date());
    await expect(read(machine, folder)).rejects.toThrow('not among the servers');
  });

  test('one that runs Windows is said to be none to work on', async () => {
    const { servers, machine, folder } = begin({ windows: true });
    await until(() => servers.one('web-1')?.system !== undefined);
    await expect(runs(machine, folder)).rejects.toThrow('runs Windows');
  });
});
