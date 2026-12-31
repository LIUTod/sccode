/** A server added from the conversation: what the person is asked, what goes where, and what the model is told of it. */

import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Asking, Confinement, Mode } from '@sccode/hands';
import { check } from '@sccode/home/format';
import { openHome } from '@sccode/home/store';
import type { Answer, Model, Request } from '@sccode/kernel';
import { afterEach, describe, expect, test } from 'vitest';

import { madeUpSsh, type MadeUpServer } from '../hands/servers/testing.ts';
import { until } from '../limits.ts';
import { openServers, type ServerAsked, type Servers } from './servers.ts';
import { APP_SEED, openSession, type Session, type SessionEvent, type SessionSetup } from './session.ts';
import { posixShell } from './testing.ts';

const PASSWORD = 'made-up-word';
const calls = (...commands: string[]): Answer => ({ said: [], calls: commands.map((command) => ({ tool: 'shell', args: { command } })), cost: {}, finish: 'calls' });
const add = (args: object): Answer => calls(`sccode call server.add '${JSON.stringify(args)}'`);
const done: Answer = { said: [{ type: 'text', text: 'Done.' }], calls: [], cost: {}, finish: 'end' };
const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };

let open: { session: Session; servers: Servers }[] = [];
afterEach(async () => {
  for (const { session, servers } of open) {
    await session.close();
    servers.close();
  }
  open = [];
});

type Given = string | null | undefined;
function begin(answers: Answer[], { at = join(tmpdir(), 'sccode-serverhands-'), world = {}, yes = true, gives = () => undefined, mode = 'ask', more = {} }: { at?: string; world?: Readonly<Record<string, MadeUpServer>>; yes?: boolean; gives?: (what: ServerAsked, signal: AbortSignal) => Given | Promise<Given>; mode?: Mode; more?: Partial<SessionSetup> } = {}) {
  const root = mkdtempSync(at);
  const project = join(root, 'shop');
  mkdirSync(project);
  const made = madeUpSsh(world);
  const home = openHome(join(root, '.sccode'), APP_SEED);
  const servers = openServers({ home, now: () => new Date(), environment: async () => process.env, person: made.home, ssh: made.ssh, changed: () => undefined, news: () => undefined, paces: { near: 40, far: 40, again: [60] } });
  const requests: Request[] = [];
  const model: Model = {
    async ask(request) {
      requests.push(request);
      const next = answers.shift();
      if (next === undefined) throw new Error('the script ran out');
      return next;
    },
  };
  const asked: Asking[] = [];
  const put: ServerAsked[] = [];
  const events: SessionEvent[] = [];
  const session = openSession({
    home, project, model, confinement: notShutIn, snapshots: false, shell: posixShell, env: process.env, timeZone: 'UTC', servers: servers.forSessions,
    ask: async (question) => (asked.push(question), { yes }),
    signsIn: async (what, signal) => (put.push(what), gives(what, signal)),
    ...more,
  });
  session.setMode(mode);
  session.on((event) => void events.push(event));
  open.push({ session, servers });
  /** What came of each call of the model's own. */
  const results = (): string[] => {
    const lines = session.lines();
    const own = new Set(lines.flatMap((line) => (line.kind === 'call' && line.parent === undefined ? [line.id] : [])));
    return lines.flatMap((line) => (line.kind === 'result' && own.has(line.call) ? [(line.text ?? '').replace(/\n?\(exit code 1\)\s*$/, '').trimEnd()] : []));
  };
  return { root, session, servers, made, requests, asked, put, events, results };
}
const said = (request: Request): string => JSON.stringify(request);
/** Everything that is written below a folder. */
const written = (folder: string): string[] => readdirSync(folder, { recursive: true, encoding: 'utf8' }).flatMap((name) => { try { return statSync(join(folder, name)).isFile() ? [readFileSync(join(folder, name), 'latin1')] : []; } catch { return []; } });

describe('a server added from the conversation', () => {
  test('one yes, its key and the password from the person, then it is theirs and the session is joined', async () => {
    const gives = ({ asks }: ServerAsked): Given => (asks.kind === 'print' ? 'yes' : PASSWORD);
    const { session, servers, asked, put, results, events, requests, root } = begin([add({ at: 'root@db.example' }), done], { world: { 'db.example': { unknown: true, password: PASSWORD } }, gives, mode: 'trust' });
    await session.send('Sign in to root@db.example and look at it.');
    expect(asked.map(({ why, offers }) => [why, offers?.length ?? 0])).toEqual([['add a server and join this session to it: root@db.example', 0]]);
    expect(put.map(({ name, address, asks }) => [name, address, asks.kind])).toEqual([['db', 'root@db.example', 'print'], ['db', 'root@db.example', 'password']]);
    expect(results()[0]).toMatch(/^Added: db \(root@db\.example, .+\)\. It is one of the person's now and watched, and this session is joined to it\. /);
    // Where a password cannot be handed on to commands, that is said in its place.
    expect(results()[0]).toContain(process.platform === 'win32' ? 'No command gets there from here' : "`ssh db '<command>'`");
    expect(servers.list().map(({ name }) => name)).toEqual(['db']);
    expect(session.servers()).toEqual(['db']);
    // The project is told of it as with any that a session joins.
    expect(events.flatMap((event) => (event.kind === 'servers' ? [event.came] : []))).toEqual([['db']]);
    // Nowhere: not in the record, nor the home, nor what the model is told.
    expect(written(root).filter((text) => text.includes(PASSWORD))).toEqual([]);
    expect(requests.map(said).filter((text) => text.includes(PASSWORD))).toEqual([]);
    expect(check(session.lines()).broken).toEqual([]);
  }, 30_000);

  test('signed in to with a key nothing is asked but the yes, and the next command goes there without another', async () => {
    const { session, asked, put, results } = begin([add({ at: 'deploy@web-1.example' }), calls("ssh web-1 'uptime'"), done], { world: { 'web-1.example': { runs: { uptime: 'up 42 days\n' } } }, mode: 'trust' });
    await session.send('Add web-1 and see how long it has been up.');
    expect([asked.length, put.length]).toEqual([1, 0]);
    // Windows starts what stands for ssh here by a file of another kind.
    if (process.platform !== 'win32') expect(results()[1]).toBe('up 42 days');
  }, 30_000);

  // The path of the socket a connection is shared by has to be short: under `/tmp` it is, as in a person's own home.
  test.skipIf(process.platform === 'win32')('signed in to with a password, the next command goes through that connection', async () => {
    const { session, asked, put, results } = begin([add({ at: 'root@db.example' }), calls("ssh db 'uptime'"), done], { at: '/tmp/sccode-', world: { 'db.example': { password: PASSWORD, runs: { uptime: 'up 3 days\n' } } }, gives: () => PASSWORD, mode: 'trust' });
    await session.send('Add db and see how long it has been up.');
    expect([asked.length, put.length]).toEqual([1, 1]);
    expect(results()[1]).toBe('up 3 days');
  }, 30_000);

  test('with a no nothing is dialled, and in read-only nothing is asked', async () => {
    const no = begin([add({ at: 'root@db.example' }), done], { world: { 'db.example': {} }, yes: false });
    await no.session.send('Add it.');
    expect(no.results()[0]).toMatch(/^Not added\./);
    expect(no.servers.coming()).toBeUndefined();
    const reads = begin([add({ at: 'root@db.example' }), done], { world: { 'db.example': {} }, mode: 'read-only' });
    await reads.session.send('Add it.');
    // Nothing shuts the command itself in here: that is asked about, not the server.
    expect(reads.asked.filter(({ action }) => action.kind === 'server')).toEqual([]);
    expect(reads.results()[0]).toContain('Read-only: no server is added or joined now.');
    expect([...no.servers.list(), ...reads.servers.list()]).toEqual([]);
  }, 30_000);

  test('what the person does not give ends it: nothing is left of it, and the model is told which it was', async () => {
    const { session, servers, results } = begin([add({ at: 'root@db.example' }), done], { world: { 'db.example': { password: PASSWORD } }, gives: () => null });
    await session.send('Add it.');
    expect(results()[0]).toBe('Not added: root@db.example: the person did not give what it asks for to sign in.');
    expect([servers.list(), servers.coming(), session.servers()]).toEqual([[], undefined, []]);
  }, 30_000);

  test('one that cannot be reached is told with what ssh said of it', async () => {
    const { session, servers, results } = begin([add({ at: 'root@db.example' }), done], { world: { 'db.example': { down: 'ssh: connect to host db.example port 22: Connection refused' } } });
    await session.send('Add it.');
    expect(results()[0]).toMatch(/^Not added: root@db\.example: it refused the connection\.\n/);
    expect(results()[0]).toContain('Connection refused');
    expect(servers.coming()).toBeUndefined();
  }, 30_000);

  test('answered on the page of the servers instead, the question in the session is over', async () => {
    let over = false;
    const { session, servers } = begin([add({ at: 'root@db.example' }), done], {
      world: { 'db.example': { password: PASSWORD } },
      gives: (_what, signal) => new Promise((settle) => signal.addEventListener('abort', () => ((over = true), settle(undefined)), { once: true })),
    });
    const sent = session.send('Add it.');
    await until(() => servers.coming()?.asks !== undefined);
    servers.answer(undefined, PASSWORD);
    await sent;
    expect(over).toBe(true);
    expect(session.servers()).toEqual(['db']);
  }, 30_000);

  test('the turn stopped while it waits, it is given up', async () => {
    const { session, servers } = begin([add({ at: 'root@db.example' }), done], { world: { 'db.example': { password: PASSWORD } }, gives: (_what, signal) => new Promise((settle) => signal.addEventListener('abort', () => settle(undefined), { once: true })) });
    const sent = session.send('Add it.');
    await until(() => servers.coming()?.asks !== undefined);
    session.stop();
    await sent;
    await until(() => servers.coming() === undefined);
    expect(servers.list()).toEqual([]);
  }, 30_000);

  test('one the person has already is joined, not added again, by its name or its address; one the session is joined to asks nothing', async () => {
    const { session, servers, asked, results } = begin([add({ at: 'web-1.example' }), add({ at: 'web-1' }), done], { world: { 'web-1.example': {} } });
    expect(servers.add('deploy@web-1.example')).toBeUndefined();
    await until(() => servers.one('web-1')?.state === 'ok');
    await session.send('Add web-1.example.');
    expect(asked.map(({ why }) => why)).toEqual(['join this session to a server: web-1 (deploy@web-1.example)']);
    expect(results()[0]).toMatch(/^This session is joined to web-1 \(deploy@web-1\.example/);
    expect(results()[1]).toMatch(/^This session is joined to web-1 .* already\./);
    expect(servers.list()).toHaveLength(1);
  }, 30_000);

  test('one the person is adding in the window is left to them; what is no address, and a key that is not there, are said', async () => {
    const { session, servers, asked, results } = begin([add({ at: 'root@db.example' }), add({ at: 'not an address' }), add({ at: 'root@db.example', key: '~/none.pem' }), done], { world: { 'db.example': {}, 'web-1.example': { password: PASSWORD } } });
    servers.add('web-1.example');
    await until(() => servers.coming()?.asks !== undefined);
    await session.send('Add them.');
    expect(results()[0]).toBe('Not added: root@db.example: another one, web-1, is being added now.');
    expect(results()[1]).toMatch(/^Not added: not an address is no address ssh takes\./);
    expect(results()[2]).toBe('Not added: there is no such file of a key: ~/none.pem.');
    expect(asked).toHaveLength(1);
    expect(servers.coming()?.name).toBe('web-1');
  }, 30_000);
});

describe('what the agent knows of the servers', () => {
  test('from the first word which others the person has, by name alone; and how each stands when it looks', async () => {
    const { session, servers, requests, results } = begin([calls('sccode call server.list'), done], { world: { 'web-1.example': {}, 'db.example': {} } });
    for (const at of ['deploy@web-1.example', 'root@db.example']) {
      servers.add(at);
      await until(() => servers.one(at.slice(at.indexOf('@') + 1).split('.')[0]!)?.state === 'ok');
    }
    session.joinServer('db');
    await session.send('How are my servers?');
    expect(said(requests[0]!)).toContain("- Other servers of the person's: web-1. ");
    expect(said(requests[0]!)).not.toContain('web-1.example');
    expect(results()[0]).toMatch(/^- web-1 \([^@]*\): cpu \d+%, memory \d+%, disk \d+%\.\n- db \(root@db\.example, .*\): cpu .* This session is joined to it\.$/);
  }, 30_000);

  test('nothing is said of servers where there are none', async () => {
    const { session, requests } = begin([done]);
    await session.send('hello');
    expect(said(requests[0]!)).not.toMatch(/servers of the person's/i);
  }, 30_000);

  test('a command that signs in to a machine that is none of theirs is answered with word of it, once', async () => {
    const { session, results } = begin([calls('false && ssh root@192.0.2.10 true; echo once'), calls('false && ssh root@192.0.2.10 true; echo again'), done]);
    await session.send('Look at root@192.0.2.10.');
    expect(results()[0]).toContain("once\n\nroot@192.0.2.10: not one of the person's servers in sccode. server.add makes it one with their yes");
    expect(results()[1]).toBe('again');
  }, 30_000);

  test('one that was not run signed in to nothing: no word of the machine, until one runs', async () => {
    const line = 'false && ssh root@192.0.2.10 true; echo ran';
    const says = [false, true];
    const { session, results } = begin([calls(line), calls(line), done], { mode: 'careful', more: { ask: async () => ({ yes: says.shift() ?? true }) } });
    await session.send('Look at root@192.0.2.10.');
    expect(results()[0]).toMatch(/^Not run/);
    expect(results()[0]).not.toContain('server.add');
    expect(results()[1]).toContain("ran\n\nroot@192.0.2.10: not one of the person's servers in sccode.");
  }, 30_000);

  test('the last of the others joined: told as joined, not as gone', async () => {
    const { session, servers, requests } = begin([done, done], { world: { 'web-1.example': {} } });
    servers.add('deploy@web-1.example');
    await until(() => servers.one('web-1')?.state === 'ok');
    await session.send('hello');
    expect(said(requests[0]!)).toContain("- Other servers of the person's: web-1. ");
    session.joinServer('web-1');
    await session.send('Go on.');
    const since = JSON.stringify(requests[1]!.messages.slice(requests[0]!.messages.length));
    expect(since).toContain("Servers of the person's this session works on: web-1");
    expect(since).not.toContain('No longer so');
  }, 30_000);
});
