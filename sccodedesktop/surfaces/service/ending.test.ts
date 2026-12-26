/** What happens to an error nobody caught, and what the log says of it. */

import { spawn, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, describe, expect, it } from 'vitest';

import { connectService, servicePlace } from './client.ts';
import { hearErrors, reasonOf } from './ending.ts';
import { dropOldLogs, logLine } from './log.ts';
import { startApart } from './start.ts';

const made: string[] = [];
const running: ChildProcess[] = [];
afterAll(() => {
  for (const one of running) one.kill('SIGKILL');
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const folder = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'sce-'));
  made.push(dir);
  return dir;
};

const SECRET = 'sk-live-1234567890';
const thrown = (does: () => unknown): unknown => {
  try {
    does();
  } catch (error) {
    return error;
  }
  throw new Error('it did not throw');
};

describe('the reason, as the log has it', () => {
  it('what kind, and where in the code; the system’s own words, and the engine’s of what was missing', () => {
    const missing = reasonOf(thrown(() => (undefined as unknown as { name: string }).name));
    expect(missing).toMatch(/^TypeError: Cannot read properties of undefined \(reading 'name'\)\n    at /);
    expect(missing).toContain('ending.test.ts:');
    const refused = Object.assign(new Error('spawn EPERM'), { code: 'EPERM', syscall: 'spawn' });
    expect(reasonOf(refused)).toMatch(/^Error: spawn EPERM\n    at /);
  });

  it('never what the words of an error may hold: a key, a message, a file’s contents', () => {
    const cases: unknown[] = [
      new Error(`401 for key ${SECRET}`),
      thrown(() => JSON.parse(`{"key":"${SECRET}"`)),
      thrown(() => new URL(SECRET)),
      thrown(() => Object.defineProperty(Object.freeze({}), SECRET, { value: 1 })),
      thrown(() => 'x' in (SECRET as unknown as object)),
      thrown(() => ((SECRET as unknown as { a: number }).a = 1)),
      Object.assign(new Error('outer'), { cause: new Error(SECRET) }),
      new AggregateError([new Error(SECRET)], SECRET),
      Object.assign(new Error('x'), { name: SECRET, code: SECRET }),
      SECRET,
      { message: SECRET },
      undefined,
    ];
    for (const one of cases) {
      const said = reasonOf(one);
      expect(said).not.toContain(SECRET);
      expect(said.length).toBeGreaterThan(5);
    }
    expect(reasonOf(cases[0])).toMatch(/^Error \(30 characters of its own, not written here\)\n    at /);
    expect(reasonOf(cases[6])).toMatch(/\ncaused by Error \(18 characters/);
    expect(reasonOf(SECRET)).toBe('a string was thrown, not an error');
  });
});

describe('an error nobody caught', () => {
  const heard = (): { process: EventEmitter; log: string[]; left: number[] } => {
    const all = { process: new EventEmitter(), log: [] as string[], left: [] as number[] };
    hearErrors({ log: (line) => all.log.push(line), leave: () => all.left.push(1), process: all.process });
    return all;
  };

  it('a promise nobody waited for, or the system refusing something: written down, and it goes on', () => {
    const { process, log, left } = heard();
    process.emit('unhandledRejection', new TypeError('x'));
    process.emit('uncaughtException', Object.assign(new Error('write EPIPE'), { code: 'EPIPE', syscall: 'write' }));
    expect(log).toEqual([expect.stringMatching(/^a promise failed with no one waiting for it, going on: TypeError/), expect.stringMatching(/^the system refused something no one was waiting for, going on: Error: write EPIPE/)]);
    expect(left).toEqual([]);
  });

  it('a fault in the code: written down, then it leaves, once', () => {
    const { process, log, left } = heard();
    process.emit('uncaughtException', new TypeError('x'));
    process.emit('uncaughtException', new TypeError('y'));
    expect(log[0]).toMatch(/^a fault no one caught, leaving: TypeError/);
    expect(log).toHaveLength(2);
    expect(left).toEqual([1]);
  });

  it('the same one again and again is not written each time', () => {
    const { process, log } = heard();
    const again = new Error('again');
    for (let at = 0; at < 1500; at += 1) process.emit('unhandledRejection', again);
    expect(log.map((line) => /^\(\d+ times\)/.exec(line)?.[0])).toEqual([undefined, undefined, undefined, '(10 times)', '(100 times)', '(1000 times)']);
  });
});

describe('the log', () => {
  it('a file a day in the home, seven days kept; one that cannot be removed is no reason to stop', () => {
    const home = folder();
    const logs = join(home, 'derived');
    mkdirSync(logs);
    for (const day of ['2026-12-01', '2026-12-20']) writeFileSync(join(logs, `service-${day}.log`), 'x\n');
    mkdirSync(join(logs, 'service-2026-11-30.log'));
    dropOldLogs(home, new Date('2026-12-23T10:00:00Z'));
    expect(readdirSync(logs).sort()).toEqual(['service-2026-11-30.log', 'service-2026-12-20.log']);
    logLine(home, 'one', new Date('2026-12-23T10:00:00Z'));
    expect(readFileSync(join(logs, 'service-2026-12-23.log'), 'utf8')).toBe('2026-12-23T10:00:00.000Z one\n');
    expect(() => logLine(join(home, 'none'), 'two')).not.toThrow();
  });
});

describe('started apart', () => {
  const ran = async (script: string): Promise<string> => {
    const home = folder();
    await startApart(home, [process.execPath, '-e', script]);
    const [name] = readdirSync(join(home, 'derived'));
    return readFileSync(join(home, 'derived', name!), 'utf8');
  };

  it('how it ended is in its log, when it did not leave: the system’s word for it, and what the runtime printed', async () => {
    // Windows has no signals: what is ended from outside has an exit code like any other.
    expect(await ran('process.kill(process.pid, "SIGKILL")')).toMatch(process.platform === 'win32' ? /^\S+ the service \(process \d+\) ended with exit code 1\n$/ : /^\S+ the service \(process \d+\) ended by SIGKILL\n$/);
    expect(await ran('process.exit(4)')).toMatch(/ended with exit code 4\n$/);
    expect(await ran('require("./not-there.js")')).toMatch(/Cannot find module '\.\/not-there\.js'[^]*ended with exit code 1\n$/);
    expect(await ran('')).toBe('');
  });

  it('a program that is not there', async () => {
    const home = folder();
    await startApart(home, [join(home, 'none')]);
    expect(readFileSync(join(home, 'derived', readdirSync(join(home, 'derived'))[0]!), 'utf8')).toMatch(/ the service could not be started: Error: spawn .*none ENOENT/);
  });
});

describe('the service itself', () => {
  const MAIN = fileURLToPath(new URL('./main.ts', import.meta.url));
  /** The most a start waits for, all together: the system asked twice when a process began (3 s each), the home's guard (5 s), the lock on commands tried twice (10 s each). */
  const START_MS = 31_000;

  /** One home, and the service of it as a program of its own: started, spoken to, and what is in its log. */
  function setup() {
    const root = folder();
    const home = join(root, 'h');
    const project = join(root, 'p');
    mkdirSync(project);
    const logged = (): string => (existsSync(join(home, 'derived')) ? readdirSync(join(home, 'derived')).filter((name) => name.endsWith('.log')).map((name) => readFileSync(join(home, 'derived', name), 'utf8')).join('') : '');
    const until = async (check: () => boolean, ms = 15_000): Promise<void> => {
      for (const end = Date.now() + ms; !check(); ) {
        if (Date.now() > end) throw new Error(`waited too long; its log until now:\n${logged()}`);
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    };
    /** Once it has started; one that ends instead is not waited for. `over`: how it ended. */
    const begin = async () => {
      const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', MAIN], { env: { PATH: process.env['PATH'], HOME: root, SCCODE_HOME: home, SCREAM_CODE_HOME: join(root, 'none'), SCCODE_FAKE_MODEL: '1' }, stdio: 'ignore' });
      running.push(child);
      const over = new Promise<number | null>((done) => child.on('exit', done));
      const said = `started (process ${String(child.pid)})`;
      await until(() => logged().includes(said) || child.exitCode !== null || child.signalCode !== null, START_MS);
      expect(logged()).toContain(said);
      return { child, over };
    };
    /** A window of it: asks, and hears what it tells. */
    const connect = async () => {
      const heard: Record<string, unknown>[] = [];
      let closed = false;
      let id = 0;
      const link = await connectService(servicePlace(home).socket, (message) => heard.push(message as Record<string, unknown>), () => (closed = true));
      const ask = async (kind: string, more: Readonly<Record<string, unknown>> = {}): Promise<Record<string, unknown>> => {
        const mine = (id += 1);
        link.send({ id: mine, kind, ...more });
        await until(() => heard.some((one) => one['id'] === mine));
        return heard.find((one) => one['id'] === mine)!;
      };
      return { heard, ask, closed: () => closed };
    };
    return { project, logged, until, begin, connect };
  }
  const SETTINGS = { models: { default: 'm', models: { m: { protocol: 'anthropic', model: 'x' }, n: { protocol: 'anthropic', model: 'y' } } } };

  it('a fault ends it: the cause is in the log and no word said is, no goodbye is said, and the next one says it was so', { timeout: 90_000 }, async () => {
    const { project, logged, until, begin, connect } = setup();
    const first = await begin();
    const { ask, heard, closed } = await connect();
    await ask('save-settings', SETTINGS);
    const { session } = await ask('open', { project });
    void ask('send', { session, text: '自检：后台服务出错退出' }).catch(() => undefined);
    expect(await first.over).toBe(1);
    await until(closed);
    expect(heard.some((one) => one['service'] === 'leaving')).toBe(false);
    expect(logged()).toMatch(/ a fault no one caught, leaving: TypeError: Cannot read properties of undefined \(reading 'state'\)\n    at /);
    expect(logged()).not.toContain('自检');
    expect(logged()).not.toMatch(/ left\n/);
    await begin();
    expect(logged()).toContain(` the one before it (process ${String(first.child.pid)}) ended without leaving`);
  });

  it('ended by the system in the middle of an answer: what was pressed and said until then is there in the next one, the turn is known to be cut off, and it goes on', { timeout: 90_000 }, async () => {
    const { project, until, begin, connect } = setup();
    const first = await begin();
    const window = await connect();
    await window.ask('save-settings', SETTINGS);
    const { session } = await window.ask('open', { project });
    await window.ask('send', { session, text: '自检' });
    await until(() => window.heard.some((one) => one['notice'] === 'fact' && (one['line'] as { kind: string }).kind === 'result'));
    // One press after another, back and forth: the last of each counts. It is gone the moment the last is answered.
    for (const [kind, more] of [['mode', { mode: 'trust' }], ['model', { name: 'n' }], ['mode', { mode: 'careful' }], ['send', { text: '先看配置' }], ['later', { add: { text: '再跑测试' } }], ['model', { name: 'm' }], ['model', { name: 'n' }], ['mode', { mode: 'read-only' }]] as const)
      expect(await window.ask(kind, { session, ...more }), kind).toMatchObject({ ok: true });
    first.child.kill('SIGKILL');
    await first.over;

    await begin();
    const { ask, heard } = await connect();
    const now = await ask('open', { session });
    expect(now).toMatchObject({ ok: true, running: false, mode: 'read-only', model: 'n (y)' });
    const lines = now['lines'] as readonly Record<string, unknown>[];
    expect(lines.findLast((line) => line['kind'] === 'turn-end')).toMatchObject({ n: 1, reason: 'lost' });
    // Each word of the person's once: what the model had read is in the record, what it had not waits to be sent.
    expect(lines.filter((line) => line['kind'] === 'said' && line['who'] === 'person').map((line) => line['text'])).toEqual(['自检']);
    expect(await ask('later', { session })).toMatchObject({ later: [{ text: '先看配置' }, { text: '再跑测试' }] });
    expect(await ask('mode', { session, mode: 'trust' })).toMatchObject({ ok: true });
    await ask('send', { session, text: '继续' });
    await until(() => heard.some((one) => one['notice'] === 'fact' && (one['line'] as { kind: string }).kind === 'result'));
  });
});
