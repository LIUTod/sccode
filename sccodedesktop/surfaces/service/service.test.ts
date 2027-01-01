/** The service over its socket: two faces, one lock per home, leaving when idle, and staying when asked to. */

import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { startedAt, type HostSetup, type Notice, type Response } from '@sccode/session';

import { atLeast } from '../../limits.ts';
import { connectService, reachService, type ServiceLink } from './client.ts';
import { keepAwake, type Awake } from './awake.ts';
import { AlreadyRunning, leftBehind, servicePlace, startService, type Service } from './service.ts';
import { posixShell } from '../../session/testing.ts';

type Connect = NonNullable<HostSetup['connect']>;
type Ask = ReturnType<Connect>['model']['ask'];

const made: string[] = [];
const services: Service[] = [];
afterAll(async () => {
  for (const service of services) await service.close();
  // Not in one go: what a service left without goes on closing its files here meanwhile.
  for (const dir of made) await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

/** A home and a project folder, under a short path: a socket's path has a length limit. */
function home(): { home: string; project: string } {
  const root = mkdtempSync(join(tmpdir(), 'scs-'));
  made.push(root);
  const project = join(root, 'p');
  mkdirSync(project);
  return { home: join(root, 'h'), project };
}

const answering = (ask: Ask): Connect => () => ({ model: { ask } });
const words = (text: string): Awaited<ReturnType<Ask>> => ({ said: [{ type: 'text', text }], calls: [], cost: { in: 10, out: 2 }, finish: 'end' });
const models = { default: 'm', models: { m: { protocol: 'anthropic', model: 'x' } } };

/** A face: what it was told, and requests answered by id. */
async function face(socket: string): Promise<{ link: ServiceLink; heard: unknown[]; ask: (request: Record<string, unknown>) => Promise<Response> }> {
  const heard: unknown[] = [];
  const answers = new Map<number, (response: Response) => void>();
  let next = 0;
  const link = await connectService(
    socket,
    (message) => {
      const id = (message as { id?: unknown }).id;
      if (typeof id === 'number' && answers.has(id)) {
        answers.get(id)!(message as Response);
        answers.delete(id);
      } else heard.push(message);
    },
    () => undefined,
  );
  return {
    link,
    heard,
    ask: (request) =>
      new Promise((resolve) => {
        next += 1;
        answers.set(next, resolve);
        link.send({ ...request, id: next });
      }),
  };
}
const until = async (check: () => boolean, ms = 20_000): Promise<void> => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('waited too long');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};

describe('the service', () => {
  it('one held by its work writes in its log for how long, and what was at work in numbers alone', async () => {
    const { home: at, project } = home();
    const said: string[] = [];
    const holding = answering(async () => {
      for (const end = Date.now() + 2300; Date.now() < end; );
      return words('a private answer');
    });
    const service = await startService({ home: at, host: { connect: holding, scheduleEveryMs: 0 }, graceMs: 60_000, log: (line) => said.push(line) });
    services.push(service);
    const a = await face(service.socket);
    await a.ask({ kind: 'save-settings', models });
    const opened = (await a.ask({ kind: 'open', project })) as Extract<Response, { lines: unknown }>;
    await a.ask({ kind: 'send', session: opened.session, text: 'private words' });
    await until(() => said.some((line) => line.includes('answered nothing')));
    expect(said.filter((line) => line.includes('answered nothing'))).toEqual([expect.stringMatching(/^the service answered nothing for [2-9]\.\d s, computing for \d+\.\d s: sessions 1, turns 1, steps 0, members 0, background commands 0, terminals 0$/)]);
    expect(said.join('\n')).not.toContain('private');
    expect(said.join('\n')).not.toContain(project);
  });

  it('two faces: each gets its own answers, both are told what happens', async () => {
    const { home: at, project } = home();
    const service = await startService({ home: at, host: { connect: answering(async () => words('done')), scheduleEveryMs: 0 }, graceMs: 60_000 });
    services.push(service);
    const a = await face(service.socket);
    const b = await face(service.socket);
    b.link.send({ service: 'hello' });
    // One that only listens, as another user of a Windows computer could.
    const silent = await face(service.socket);
    expect(await a.ask({ kind: 'save-settings', models })).toMatchObject({ ok: true });
    const opened = (await a.ask({ kind: 'open', project })) as Extract<Response, { lines: unknown }>;
    expect(opened.ok).toBe(true);
    await a.ask({ kind: 'send', session: opened.session, text: 'hello' });
    const ended = (heard: unknown[]): boolean => heard.some((notice) => (notice as Notice).notice === 'turn' && !(notice as Extract<Notice, { notice: 'turn' }>).running);
    await until(() => ended(a.heard) && ended(b.heard));
    expect(silent.heard).toEqual([]);
    // B was told the facts, and none of A's answers.
    expect(b.heard.some((notice) => (notice as Notice).notice === 'fact')).toBe(true);
    expect(b.heard.every((message) => (message as { id?: unknown }).id === undefined)).toBe(true);
    silent.link.close();
    a.link.close();
    b.link.close();
    await service.close();
  });

  it('asks a face for the system\'s proxy: for the model services there are, when it connects, when they change, and once one could not be reached', async () => {
    const { home: at } = home();
    const taken: unknown[] = [];
    let lost: (() => void) | undefined;
    const service = await startService({ home: at, host: { scheduleEveryMs: 0 }, graceMs: 60_000, network: { take: (ways) => void taken.push(ways), onUnreached: (listener) => void (lost = listener) } });
    services.push(service);
    const a = await face(service.socket);
    const asked = (): unknown[] => a.heard.flatMap((message) => ((message as { service?: unknown }).service === 'ways' ? [(message as { of: unknown }).of] : []));
    a.link.send({ service: 'hello' });
    await until(() => asked().length >= 1);
    await a.ask({ kind: 'save-settings', models: { ...models, models: { ...models.models, near: { protocol: 'openai', model: 'y', baseUrl: 'https://one.example/v1' } } } });
    await until(() => asked().length >= 2);
    lost!();
    await until(() => asked().length >= 3);
    const both = ['https://api.anthropic.com', 'https://one.example'];
    expect(asked()).toEqual([[], both, both]);
    a.link.send({ service: 'ways', ways: { '*': 'PROXY 127.0.0.1:7890' } });
    await until(() => taken.length >= 1);
    expect(taken).toEqual([{ '*': 'PROXY 127.0.0.1:7890' }]);
    a.link.close();
    await service.close();
  });

  it('the last window gone, a goal ends its turn and begins no other; the service leaves, and the next goes on with it once a window is there', async () => {
    const { home: at, project } = home();
    let asked = 0;
    let end: ((answer: Awaited<ReturnType<Ask>>) => void) | undefined;
    const connect = answering(() => ((asked += 1), new Promise((done) => (end = done))));
    const service = await startService({ home: at, host: { connect, scheduleEveryMs: 0 }, graceMs: 200 });
    services.push(service);
    const a = await face(service.socket);
    await a.ask({ kind: 'save-settings', models });
    const { session } = (await a.ask({ kind: 'open', project })) as Extract<Response, { lines: unknown }>;
    await a.ask({ kind: 'goal', session, set: { text: 'Keep the docs current.', budget: { turns: 9 } } });
    await until(() => asked >= 1);
    a.link.close();
    // The turn at work is not cut off by it.
    await new Promise((wait) => setTimeout(wait, 500));
    end!(words('One.'));
    await service.done;
    expect(asked).toBe(1);
    const next = await startService({ home: at, host: { connect, scheduleEveryMs: 0 }, graceMs: 60_000 });
    services.push(next);
    await new Promise((wait) => setTimeout(wait, 200));
    expect(asked).toBe(1);
    const b = await face(next.socket);
    await until(() => asked >= 2);
    // One that stays goes on without a window.
    b.link.send({ service: 'stay', value: true });
    b.link.close();
    await new Promise((wait) => setTimeout(wait, 100));
    end!(words('Two.'));
    await until(() => asked >= 3);
    const closed = next.close();
    end!(words('Three.'));
    await closed;
  });

  it('on Windows, a lock whose process number another program has now: the service\'s own pipe is asked before it is believed', () => {
    const now = Date.parse('2026-12-24T10:00:00.000Z');
    const lock = { pid: 4711, at: '2026-12-23T10:00:00.000Z' };
    expect(leftBehind(lock, 'nobody', 'win32', now)).toBe(true);
    // It answers, or it cannot be told; one that is only starting does not listen yet; one known by a pipe of its own was looked for by that.
    expect(leftBehind(lock, 'answers', 'win32', now)).toBe(false);
    expect(leftBehind(lock, 'unknown', 'win32', now)).toBe(false);
    expect(leftBehind({ ...lock, at: '2026-12-24T09:59:30.000Z' }, 'nobody', 'win32', now)).toBe(false);
    expect(leftBehind({ pid: 4711 }, 'nobody', 'win32', now)).toBe(false);
    expect(leftBehind({ ...lock, pipe: 'sccode-alive-0' }, 'nobody', 'win32', now)).toBe(false);
    // Elsewhere the number and the start of the process tell.
    expect(leftBehind(lock, 'nobody', 'darwin', now)).toBe(false);
  });

  it('one per home: a second is refused while the first lives; a lock left by a dead process is taken over', async () => {
    const { home: at } = home();
    const first = await startService({ home: at, host: { scheduleEveryMs: 0 }, graceMs: 60_000 });
    services.push(first);
    await expect(startService({ home: at, host: { scheduleEveryMs: 0 } })).rejects.toBeInstanceOf(AlreadyRunning);
    await first.close();
    // A process number that is not running (well above any real one).
    writeFileSync(join(at, 'service.lock'), JSON.stringify({ pid: 2 ** 22 + 12345 }));
    const second = await startService({ home: at, host: { scheduleEveryMs: 0 }, graceMs: 60_000 });
    services.push(second);
    await second.close();
    // Where when a process started can be told (not Windows yet, nor where ps may not run).
    if (startedAt(process.pid) === undefined) return;
    // Left by a service that started in 2001, whose number this process has now.
    writeFileSync(join(at, 'service.lock'), JSON.stringify({ pid: process.pid, started: '2001-01-01T00:00:00.000Z', token: 'old' }));
    const third = await startService({ home: at, host: { scheduleEveryMs: 0 }, graceMs: 60_000 });
    services.push(third);
    await third.close();
  });

  it('its lock lost while it runs: another finds it answering where it listens and does not start', async () => {
    const { home: at } = home();
    const first = await startService({ home: at, host: { scheduleEveryMs: 0 }, graceMs: 60_000 });
    services.push(first);
    // The lock no longer names the first, but a process that is gone.
    writeFileSync(join(at, 'service.lock'), JSON.stringify({ pid: 2 ** 22 + 4242 }));
    await expect(startService({ home: at, host: { scheduleEveryMs: 0 } })).rejects.toBeInstanceOf(AlreadyRunning);
    // The first goes on answering.
    const link = await connectService(first.socket, () => undefined, () => undefined);
    link.close();
    await first.close();
  });

  // On Windows a file that a program has open does not go; here, one in a folder nothing may be taken from.
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('leaves also when its lock cannot be taken away', async () => {
    const { home: at, project } = home();
    const lock = join(project, 'lock');
    const service = await startService({ home: at, host: { scheduleEveryMs: 0 }, graceMs: 60_000, place: { socket: join(project, '..', 's'), lock } });
    let left = false;
    void service.done.then(() => (left = true));
    chmodSync(project, 0o555);
    const closed = await service.close().then(() => 'closed', (error: Error) => error.message);
    chmodSync(project, 0o755);
    expect([closed, left, existsSync(lock)]).toEqual(['closed', true, true]);
  });

  it('the agent is told whether schedules run with the window closed, as that is set when it asks', async () => {
    const { home: at, project } = home();
    const calls = ["sccode call schedule.add '{\"task\":\"Look.\",\"every\":{\"kind\":\"day\",\"at\":\"09:00\"}}'", "sccode call about '{\"topic\":\"tasks\"}'"];
    const looks: Ask = async ({ tools, messages }) => (tools.length === 0 || messages.at(-1)?.role === 'tool' ? words('Done.') : { said: [], calls: [{ tool: 'shell', args: { command: calls.join('; ') } }], cost: { in: 10, out: 2 }, finish: 'calls' });
    const service = await startService({ home: at, host: { connect: answering(looks), scheduleEveryMs: 0, shell: posixShell, env: process.env, face: 'window' } });
    services.push(service);
    const a = await face(service.socket);
    await a.ask({ kind: 'save-settings', models });
    const { session } = (await a.ask({ kind: 'open', project })) as Extract<Response, { lines: unknown }>;
    await a.ask({ kind: 'mode', session, mode: 'trust' });
    // What the command printed, both in one: each call from it has a result of its own besides.
    const printed = (): string[] => a.heard.flatMap((one) => ((line) => (line?.kind === 'result' && /^Scheduled [^]*\ntasks: /.test(line.text ?? '') ? [line.text!] : []))((one as { readonly line?: { readonly kind: string; readonly text?: string } }).line));
    for (const [n, on] of [[1, false], [2, true], [3, false]] as const) {
      if (n > 1) a.link.send({ service: 'stay', value: on });
      await a.ask({ kind: 'send', session, text: 'every morning' });
      await until(() => printed().length === n && a.heard.filter((one) => (one as Notice).notice === 'turn' && !(one as { readonly running?: boolean }).running).length === n);
      expect(printed()[n - 1]!.split(`Keep running when the window is closed」, which is ${on ? 'on' : 'off'} now.`)).toHaveLength(3);
    }
  });

  it('leaves once idle with no face; not while a turn runs; stays when asked to', async () => {
    const { home: at, project } = home();
    let finish!: () => void;
    const slow: Ask = () => new Promise((resolve) => (finish = () => resolve(words('late'))));
    const service = await startService({ home: at, host: { connect: answering(slow), scheduleEveryMs: 0 }, graceMs: 50 });
    services.push(service);
    const a = await face(service.socket);
    await a.ask({ kind: 'save-settings', models });
    const opened = (await a.ask({ kind: 'open', project })) as Extract<Response, { lines: unknown }>;
    await a.ask({ kind: 'send', session: opened.session, text: 'take your time' });
    await until(() => finish !== undefined);
    a.link.close();
    let gone = false;
    void service.done.then(() => (gone = true));
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(gone).toBe(false);
    finish();
    await until(() => gone);

    const staying = await startService({ home: at, host: { scheduleEveryMs: 0 }, graceMs: 20, stay: true });
    services.push(staying);
    let left = false;
    void staying.done.then(() => (left = true));
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(left).toBe(false);
    // Told to stop staying (the setting turned off): it leaves once idle with no face.
    const b = await face(staying.socket);
    b.link.send({ service: 'stay', value: false });
    b.link.close();
    await until(() => left);
  });

  it('not while a background job runs, though no turn does: it leaves once the job has ended', async () => {
    const { home: at, project } = home();
    let asked = 0;
    const starts: Ask = async () => {
      asked += 1;
      return asked === 1 ? { said: [], calls: [{ tool: 'shell', args: { command: 'while [ ! -e go ]; do sleep 0.05; done', background: true } }], cost: {}, finish: 'calls' } : words('It runs.');
    };
    const service = await startService({ home: at, host: { connect: answering(starts), scheduleEveryMs: 0, shell: posixShell }, graceMs: 50 });
    services.push(service);
    const a = await face(service.socket);
    await a.ask({ kind: 'save-settings', models });
    const opened = (await a.ask({ kind: 'open', project })) as Extract<Response, { lines: unknown }>;
    await a.ask({ kind: 'send', session: opened.session, text: 'start it' });
    await until(() => a.heard.some((notice) => (notice as { notice?: string; running?: unknown }).notice === 'turn' && (notice as { running?: unknown }).running === false));
    expect(a.heard).toContainEqual({ notice: 'jobs', session: opened.session, running: 1 });
    a.link.close();
    let gone = false;
    void service.done.then(() => (gone = true));
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(gone).toBe(false);
    writeFileSync(join(project, 'go'), '');
    await until(() => gone);
  });

  it('not while a command of a member\'s runs in the background, the member and its lead both at nothing', async () => {
    const { home: at, project } = home();
    const asked = { lead: 0, member: 0 };
    const crew: Ask = async (request) => {
      const first = request.messages[0];
      const who = first?.role === 'user' && first.who === 'lead' ? 'member' : 'lead';
      asked[who] += 1;
      if (asked[who] > 1) return words(who === 'lead' ? 'They still run.' : 'They run.');
      return { said: [], calls: [who === 'lead' ? { tool: 'member', args: { task: 'Run the tests.' } } : { tool: 'shell', args: { command: 'while [ ! -e go ]; do sleep 0.05; done', background: true, wake: true } }], cost: {}, finish: 'calls' };
    };
    // What members do is told four times a second: longer than that, as where it leaves for good.
    const service = await startService({ home: at, host: { connect: answering(crew), scheduleEveryMs: 0, shell: posixShell }, graceMs: 500 });
    services.push(service);
    const a = await face(service.socket);
    await a.ask({ kind: 'save-settings', models });
    const opened = (await a.ask({ kind: 'open', project })) as Extract<Response, { lines: unknown }>;
    await a.ask({ kind: 'send', session: opened.session, text: 'test it' });
    await until(() => a.heard.some((notice) => (notice as { notice?: string }).notice === 'turn' && (notice as { running?: unknown }).running === false));
    a.link.close();
    let gone = false;
    void service.done.then(() => (gone = true));
    await new Promise((resolve) => setTimeout(resolve, 900));
    expect(gone).toBe(false);
    expect(a.heard).toContainEqual({ notice: 'jobs', session: opened.session, running: 1 });
    writeFileSync(join(project, 'go'), '');
    await until(() => gone);
    // What came of it began a turn of the member's, and that one of its lead's.
    expect(asked).toEqual({ lead: 3, member: 3 });
  });

  it('not while a member it was not made to wait for is at work, though the turn that gave the task has ended', async () => {
    const { home: at, project } = home();
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let asked = 0;
    let stopped = false;
    const crew: Ask = async (request, signal) => {
      const first = request.messages[0];
      if (first?.role === 'user' && first.who === 'lead') return Promise.race([held.then(() => words('Counted.')), new Promise<Awaited<ReturnType<Ask>>>((resolve) => signal.addEventListener('abort', () => ((stopped = true), resolve({ said: [], calls: [], cost: {}, finish: 'stopped' }))))]);
      asked += 1;
      return asked === 1 ? { said: [], calls: [{ tool: 'member', args: { task: 'Count the files.', wait: false } }], cost: {}, finish: 'calls' } : words('It works on it.');
    };
    const service = await startService({ home: at, host: { connect: answering(crew), scheduleEveryMs: 0 }, graceMs: 100 });
    services.push(service);
    const a = await face(service.socket);
    await a.ask({ kind: 'save-settings', models });
    const opened = (await a.ask({ kind: 'open', project })) as Extract<Response, { lines: unknown }>;
    await a.ask({ kind: 'send', session: opened.session, text: 'count them' });
    await until(() => a.heard.some((notice) => (notice as { notice?: string }).notice === 'turn' && (notice as { running?: unknown }).running === false));
    await until(() => a.heard.some((notice) => (notice as { notice?: string }).notice === 'members'));
    a.link.close();
    let gone = false;
    void service.done.then(() => (gone = true));
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect({ gone, stopped }).toEqual({ gone: false, stopped: false });
    release();
    await until(() => gone);
  });

  it('asked to make way for a newer one: not while a program runs in a terminal; an open shell at its prompt does not hold it', async () => {
    const { home: at, project } = home();
    const service = await startService({ home: at, host: { scheduleEveryMs: 0, shell: posixShell, env: { ...process.env, PS1: '$ ' }, plainShells: true }, graceMs: 60_000 });
    services.push(service);
    const a = await face(service.socket);
    const { terminal } = (await a.ask({ kind: 'terminal-open', project, session: 's' })) as Extract<Response, { terminal: unknown }>;
    const last = (): { busy: boolean; printed?: string } | undefined => {
      const told = a.heard.filter((notice) => (notice as { notice?: string }).notice === 'terminals').at(-1) as { terminals: { busy: boolean; printed?: string }[] } | undefined;
      return told?.terminals[0];
    };
    await until(() => last() !== undefined);
    // Windows does not say which program a terminal waits for: there none is known to run, and an open terminal holds nothing off.
    const known = process.platform !== 'win32';
    if (known) {
      await a.ask({ kind: 'terminal-write', terminal: terminal.id, data: `'${process.execPath}' -e 'setInterval(() => require("node:fs").existsSync("go") && process.exit(), 50)'\r` });
      await until(() => last()?.busy === true);
    }
    a.link.send({ service: 'hello' });
    await until(() => a.heard.some((said) => (said as { service?: string }).service === 'hello'));
    expect(a.heard).toContainEqual(expect.objectContaining({ service: 'hello', running: known ? 1 : 0 }));
    let gone = false;
    void service.done.then(() => (gone = true));
    a.link.send({ service: 'leave' });
    if (known) {
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(gone).toBe(false);
      writeFileSync(join(project, 'go'), '');
    }
    await until(() => gone);
  });

  it('to stay, and asked to make way for a newer one while at work: with no window left it starts that one, as the last thing it does', async () => {
    const { home: at, project } = home();
    let end: ((answer: Awaited<ReturnType<Ask>>) => void) | undefined;
    const begun: unknown[] = [];
    const run = async (stays: boolean, leave: unknown, stop = false): Promise<unknown[]> => {
      end = undefined;
      begun.length = 0;
      const service = await startService({ home: at, stay: stays, host: { connect: answering(() => new Promise((done) => (end = done))), scheduleEveryMs: 0 }, graceMs: 100, startNext: (command) => void begun.push([command, existsSync(join(at, 'service.lock'))]) });
      services.push(service);
      const a = await face(service.socket);
      await a.ask({ kind: 'save-settings', models });
      const { session } = (await a.ask({ kind: 'open', project })) as Extract<Response, { lines: unknown }>;
      await a.ask({ kind: 'send', session, text: 'look' });
      await until(() => end !== undefined);
      a.link.send(leave);
      await new Promise((wait) => setTimeout(wait, 50));
      a.link.close();
      await new Promise((wait) => setTimeout(wait, 50));
      if (stop) void service.close();
      end!(words('Done.'));
      await service.done;
      return [...begun];
    };
    const leave = { service: 'leave', next: ['/new/sccode', 'service.mjs'] };
    // Its lock is gone by then: the newer one can take the home.
    expect(await run(true, leave)).toEqual([[['/new/sccode', 'service.mjs'], false]]);
    // Not to stay, not told which, or ended by the system: none is begun.
    expect(await run(false, leave)).toEqual([]);
    expect(await run(true, { service: 'leave' })).toEqual([]);
    expect(await run(true, leave, true)).toEqual([]);
  }, atLeast(30_000));

  it('a question left with no face: after the grace the person counts as away, the turn goes on, and it leaves', async () => {
    const { home: at, project } = home();
    let n = 0;
    const asking: Ask = async () => (n++ === 0 ? { said: [], calls: [{ tool: 'ask', args: { question: 'Run the tests first?' } }], cost: { in: 10, out: 2 }, finish: 'calls' } : words('went on without an answer'));
    const service = await startService({ home: at, host: { connect: answering(asking), scheduleEveryMs: 0 }, graceMs: 60 });
    services.push(service);
    const a = await face(service.socket);
    await a.ask({ kind: 'save-settings', models });
    const opened = (await a.ask({ kind: 'open', project })) as Extract<Response, { lines: unknown }>;
    await a.ask({ kind: 'send', session: opened.session, text: 'tidy up' });
    await until(() => a.heard.some((notice) => (notice as Notice).notice === 'question'));
    a.link.close();
    await service.done;
    expect(n).toBe(2);
  });

  it('the page of a member closed while it works: that is its lead\'s to count, and the service leaves once it is over', async () => {
    const { home: at, project } = home();
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let [lead, member] = [0, 0];
    const ask: Ask = async (request) => {
      const first = request.messages[0];
      if (first?.role === 'user' && first.who === 'lead') return (member += 1) === 1 ? words('Looked.') : held.then(() => words('Looked again.'));
      return (lead += 1) === 1 ? { said: [], calls: [{ tool: 'member', args: { task: 'Look around.' } }], cost: {}, finish: 'calls' } : words('Done.');
    };
    const service = await startService({ home: at, host: { connect: answering(ask), scheduleEveryMs: 0 }, graceMs: 200 });
    services.push(service);
    const a = await face(service.socket);
    const turned = (session: string, running: boolean): boolean => a.heard.some((notice) => (notice as Notice).notice === 'turn' && (notice as Extract<Notice, { notice: 'turn' }>).session === session && (notice as Extract<Notice, { notice: 'turn' }>).running === running);
    await a.ask({ kind: 'save-settings', models });
    const { session } = (await a.ask({ kind: 'open', project })) as Extract<Response, { lines: unknown }>;
    await a.ask({ kind: 'send', session, text: 'look' });
    await until(() => turned(session, false));
    const its = ((await a.ask({ kind: 'members', session })) as Extract<Response, { members: unknown }>).members[0]!.session;
    await a.ask({ kind: 'open', session: its });
    await a.ask({ kind: 'send', session: its, text: 'Again, please.' });
    await until(() => turned(its, true) && member === 2);
    await a.ask({ kind: 'close', session: its });
    let gone = false;
    void service.done.then(() => (gone = true));
    a.link.close();
    // At work still, with no window: it stays for that.
    await new Promise((resolve) => setTimeout(resolve, 1000));
    expect(gone).toBe(false);
    release();
    await until(() => gone, 10_000);
  });

  describe('a face that goes for good (sccode was quit)', () => {
    /** Long enough that only what is said of leaving at once can end it within a test. */
    const LONG = 60_000;
    const ends = (service: Service): { gone: boolean } => {
      const it = { gone: false };
      void service.done.then(() => (it.gone = true));
      return it;
    };

    it('nothing at work: it leaves at once, a session open and a terminal at its prompt or not', async () => {
      const { home: at, project } = home();
      const service = await startService({ home: at, host: { connect: answering(async () => words('done')), scheduleEveryMs: 0, shell: posixShell }, graceMs: LONG });
      services.push(service);
      const a = await face(service.socket);
      await a.ask({ kind: 'save-settings', models });
      const opened = (await a.ask({ kind: 'open', project })) as Extract<Response, { lines: unknown }>;
      await a.ask({ kind: 'send', session: opened.session, text: 'hello' });
      await until(() => a.heard.some((notice) => (notice as Notice).notice === 'turn' && !(notice as Extract<Notice, { notice: 'turn' }>).running));
      const at0 = performance.now();
      a.link.leave({ service: 'gone' });
      await service.done;
      expect(performance.now() - at0).toBeLessThan(LONG / 6);
      expect(existsSync(join(at, 'service.lock'))).toBe(false);
    });

    it('a turn at work, and one its last words begin: they are done first, then it leaves at once', async () => {
      const { home: at, project } = home();
      const finish: (() => void)[] = [];
      const service = await startService({ home: at, host: { connect: answering(() => new Promise((resolve) => void finish.push(() => resolve(words('late'))))), scheduleEveryMs: 0 }, graceMs: LONG });
      services.push(service);
      const a = await face(service.socket);
      await a.ask({ kind: 'save-settings', models });
      const opened = (await a.ask({ kind: 'open', project })) as Extract<Response, { lines: unknown }>;
      // Sent, and gone before it is answered.
      a.link.send({ kind: 'send', session: opened.session, text: 'take your time', id: 99 });
      a.link.leave({ service: 'gone' });
      const it = ends(service);
      await until(() => finish.length >= 1);
      await new Promise((resolve) => setTimeout(resolve, 900));
      expect(it.gone).toBe(false);
      finish[0]!();
      await until(() => it.gone);
      expect(readFileSync(join(at, 'sessions', opened.session, 'records.jsonl'), 'utf8')).toContain('"late"');
    });

    it('one that only closes is waited for, and so is one that comes back; another window, or the setting to stay, keeps it', async () => {
      const { home: at } = home();
      const service = await startService({ home: at, host: { scheduleEveryMs: 0 }, graceMs: LONG });
      services.push(service);
      const it = ends(service);
      const still = async (): Promise<void> => {
        await new Promise((resolve) => setTimeout(resolve, 900));
        expect(it.gone).toBe(false);
      };
      const [a, b] = [await face(service.socket), await face(service.socket)];
      a.link.leave({ service: 'gone' });
      await still();
      // The other one falls: it said nothing.
      b.link.close();
      await still();
      const c = await face(service.socket);
      c.link.leave({ service: 'gone' });
      const d = await face(service.socket);
      await still();
      d.link.send({ service: 'stay', value: true });
      d.link.leave({ service: 'gone' });
      await still();
      const e = await face(service.socket);
      e.link.send({ service: 'stay', value: false });
      e.link.leave({ service: 'gone' });
      await until(() => it.gone);
    });

    it('a schedule does not hold it unless it is to stay', async () => {
      const { home: at, project } = home();
      const service = await startService({ home: at, graceMs: LONG });
      services.push(service);
      writeFileSync(join(at, 'schedules.json'), JSON.stringify({ schedules: [{ id: 's1', project, task: 'look', cron: '0 9 * * *', budget: 1000, made: new Date().toISOString() }] }));
      const a = await face(service.socket);
      const it = ends(service);
      a.link.leave({ service: 'gone' });
      await until(() => it.gone);
    });

    it.skipIf(process.platform === 'win32')('a program of a service deaf to its end is ended with it', async () => {
      const { home: at, project } = home();
      const deaf = join(project, 'deaf.sh');
      writeFileSync(deaf, `#!/bin/sh\ntrap '' TERM HUP INT\nwhile :; do echo . >> '${join(project, 'beats')}'; sleep 0.05; done\n`, { mode: 0o755 });
      const service = await startService({ home: at, host: { connect: answering(async () => words('done')), scheduleEveryMs: 0 }, graceMs: LONG });
      services.push(service);
      const a = await face(service.socket);
      expect(await a.ask({ kind: 'service-save', name: 'deaf', service: { command: deaf, args: '', env: {} }, add: true })).toMatchObject({ ok: true });
      void a.ask({ kind: 'service-test', name: 'deaf' });
      // By what it writes: shut in under Linux it has numbers of its own, which mean nothing out here.
      const beats = (): number => (existsSync(join(project, 'beats')) ? readFileSync(join(project, 'beats')).length : 0);
      await until(() => beats() > 0);
      const begun = beats();
      await until(() => beats() > begun);
      await service.close();
      const left = beats();
      await new Promise((resolve) => setTimeout(resolve, 600));
      expect(beats()).toBe(left);
    });

    it('what does not end does not hold it for ever', async () => {
      const { home: at, project } = home();
      const said: string[] = [];
      let asked = false;
      let release!: () => void;
      const released = new Promise<void>((resolve) => (release = resolve));
      // Hears no signal.
      const hung: Ask = async () => {
        asked = true;
        await released;
        return words('late');
      };
      const service = await startService({ home: at, host: { connect: answering(hung), scheduleEveryMs: 0, shell: posixShell, env: process.env }, closeMs: 400, log: (line) => void said.push(line) });
      services.push(service);
      const a = await face(service.socket);
      await a.ask({ kind: 'save-settings', models });
      const opened = (await a.ask({ kind: 'open', project })) as Extract<Response, { lines: unknown }>;
      await a.ask({ kind: 'send', session: opened.session, text: 'go' });
      await until(() => asked);
      await service.close();
      expect(said).toContain('something did not end in time: leaving without it');
      expect(existsSync(join(at, 'service.lock'))).toBe(false);
      // A service's process ends with it. This one goes on, and Windows takes away no file it holds open: the turn is let end, and the session closes after all.
      const held = join(at, 'sessions', opened.session, 'writer.lock');
      expect(existsSync(held)).toBe(true);
      release();
      await until(() => !existsSync(held));
    });
  });

  it('reaching it: nothing listens, so it is started, then connected', async () => {
    const { home: at } = home();
    let started: Service | undefined;
    const link = await reachService(
      servicePlace(at).socket,
      () => void startService({ home: at, host: { scheduleEveryMs: 0 }, graceMs: 60_000 }).then((service) => (started = (services.push(service), service))),
      () => undefined,
      () => undefined,
    );
    expect(started).toBeDefined();
    link.close();
  });

  it('reaching it: as soon as it listens, however long that takes it', async () => {
    const at = home().home;
    mkdirSync(at, { recursive: true });
    const { socket } = servicePlace(at);
    const waited: number[] = [];
    for (const slow of [215, 430, 1310]) {
      const server = createServer();
      let listens = 0;
      let starts = 0;
      const link = await reachService(
        socket,
        () => {
          starts += 1;
          setTimeout(() => server.listen(socket, () => (listens = performance.now())), slow);
        },
        () => undefined,
        () => undefined,
      );
      waited.push(performance.now() - listens);
      link.close();
      await new Promise((done) => server.close(done));
      expect(starts).toBe(1);
    }
    // The least of them: a busy computer holds up one now and then.
    expect(Math.min(...waited)).toBeLessThan(40);
  });

  it('reaching it: one that ends before it listens is waited for no longer than is said', async () => {
    const at = home().home;
    mkdirSync(at, { recursive: true });
    const began = performance.now();
    await expect(reachService(servicePlace(at).socket, () => undefined, () => undefined, () => undefined, { waitMs: 300 })).rejects.toThrow();
    expect(performance.now() - began).toBeGreaterThanOrEqual(300);
  });

  it('reaching it from two windows at once: both are at the one service there is', async () => {
    const { home: at } = home();
    const refused: unknown[] = [];
    const start = (): void => void startService({ home: at, host: { scheduleEveryMs: 0 }, graceMs: 60_000 }).then((service) => services.push(service), (error: unknown) => refused.push(error));
    const { socket, lock } = servicePlace(at);
    const before = services.length;
    const links = await Promise.all([0, 1].map(() => reachService(socket, start, () => undefined, () => undefined, { held: () => existsSync(lock) })));
    await until(() => refused.length >= 1);
    expect(services.length - before).toBe(1);
    expect(refused[0]).toBeInstanceOf(AlreadyRunning);
    for (const link of links) link.close();
  });

  it('reaching it while one that leaves still has its place: another is started once the place is free', async () => {
    const { home: at } = home();
    const { socket, lock } = servicePlace(at);
    mkdirSync(at, { recursive: true });
    writeFileSync(lock, 'leaving');
    setTimeout(() => rmSync(lock), 700);
    let starts = 0;
    const link = await reachService(
      socket,
      () => {
        starts += 1;
        // As the service does: its place taken, it ends.
        if (!existsSync(lock)) void startService({ home: at, host: { scheduleEveryMs: 0 }, graceMs: 60_000 }).then((service) => services.push(service));
      },
      () => undefined,
      () => undefined,
      { held: () => existsSync(lock) },
    );
    expect(starts).toBe(2);
    link.close();
  });
});

describe('the computer kept awake', () => {
  /** A service whose keeper only notes what it was asked for. */
  async function serving(ask: Ask, more: Partial<HostSetup> = {}) {
    const { home: at, project } = home();
    let held: Awake | undefined;
    let wanted: () => Awake | undefined = () => undefined;
    const service = await startService({
      home: at,
      host: { connect: answering(ask), scheduleEveryMs: 0, shell: posixShell, ...more },
      graceMs: 60_000,
      awake: (setup) => ((wanted = setup.wanted), { ...keepAwake({ ...setup, wanted: () => ((held = setup.wanted()), undefined) }) }),
    });
    services.push(service);
    const a = await face(service.socket);
    await a.ask({ kind: 'save-settings', models });
    const { session } = (await a.ask({ kind: 'open', project })) as Extract<Response, { lines: unknown }>;
    const told = (what: string): boolean => a.heard.some((notice) => (notice as { notice?: string }).notice === what);
    const over = (): boolean => a.heard.some((notice) => (notice as { notice?: string }).notice === 'turn' && (notice as { running?: unknown }).running === false);
    return { a, session, project, told, over, held: () => held, wanted: () => wanted() };
  }

  it('through a turn, not while it waits for the person; as the setting says, from the moment it is changed', async () => {
    let n = 0;
    let finish!: () => void;
    const asks: Ask = async () => (n++ === 0 ? { said: [], calls: [{ tool: 'ask', args: { question: 'Go on?' } }], cost: {}, finish: 'calls' } : new Promise((resolve) => (finish = () => resolve(words('done')))));
    const { a, session, told, held, over } = await serving(asks);
    expect(held()).toBeUndefined();
    await a.ask({ kind: 'send', session, text: 'begin' });
    await until(() => told('question'));
    await until(() => held() === undefined);
    const question = a.heard.find((notice) => (notice as Notice).notice === 'question') as { question: number };
    await a.ask({ kind: 'answer', question: question.question, value: 'yes' });
    await until(() => held() === 'mains');
    expect(await a.ask({ kind: 'background-settings', awake: 'always' })).toMatchObject({ ok: true, background: { awake: 'always' } });
    await until(() => held() === 'always');
    expect(a.heard).toContainEqual({ notice: 'background', background: { awake: 'always' } });
    await until(() => finish !== undefined);
    finish();
    await until(over);
    await until(() => held() === undefined);
    a.link.close();
  });

  // Two are started, and the call that starts one comes back a second and a half later: more than three are gone with that alone.
  it('for a background command whose end is waited for; not for one left running, such as a server', { timeout: atLeast(30_000) }, async () => {
    let n = 0;
    const starts: Ask = async (request) => {
      n += 1;
      const wake = request.messages.some((message) => message.role === 'user' && message.parts.some((part) => part.type === 'text' && part.text === 'and tell me'));
      return n % 2 === 1 ? { said: [], calls: [{ tool: 'shell', args: { command: `while [ ! -e go ]; do sleep 0.05; done`, background: true, ...(wake ? { wake: true } : {}) } }], cost: {}, finish: 'calls' } : words('It runs.');
    };
    const { a, session, project, over, held, wanted } = await serving(starts);
    await a.ask({ kind: 'send', session, text: 'start a server' });
    await until(over);
    await until(() => held() === undefined);
    expect(wanted()).toBeUndefined();
    a.heard.length = 0;
    await a.ask({ kind: 'send', session, text: 'and tell me' });
    await until(over);
    await until(() => held() === 'mains');
    writeFileSync(join(project, 'go'), '');
    await until(() => wanted() === undefined);
    a.link.close();
  });
});

describe('carrying on', () => {
  it('as it starts: a scheduled turn the program stopped in is carried on, by the app', async () => {
    const { home: at, project } = home();
    const id = '20261222T000001Z-aaaa';
    const folder = join(at, 'sessions', id);
    mkdirSync(join(folder, 'files'), { recursive: true });
    writeFileSync(join(at, 'models.json'), JSON.stringify(models));
    const base = Date.now() - 60_000;
    const stamp = (s: number): string => new Date(base + s * 1000).toISOString();
    const lines = [
      { kind: 'session', at: stamp(0), format: 1, id, project, app: 'sccode test', parent: null, from: null },
      { kind: 'turn-start', at: stamp(1), n: 1, after: 0, by: 'schedule' },
      { kind: 'said', at: stamp(1), who: 'app', text: 'A scheduled task. No one is watching this run. Tidy up.' },
    ];
    writeFileSync(join(folder, 'records.jsonl'), `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`);
    const service = await startService({ home: at, host: { connect: answering(async () => words('Carried on.')), scheduleEveryMs: 0 }, graceMs: 60_000 });
    services.push(service);
    const record = (): string => readFileSync(join(folder, 'records.jsonl'), 'utf8');
    await until(() => record().includes('"continues":1'));
    expect(record()).toContain('"kind":"turn-start"');
    expect(record()).toMatch(/"by":"app","continues":1|"continues":1/);
    await service.close();
  });
});
