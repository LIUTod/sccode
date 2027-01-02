/** `shell`: real commands in a new shell each call, under the lock's decision, with the output as it was. */

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

import fc from 'fast-check';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { HandContext } from '@sccode/kernel';

import { atLeast } from '../limits.ts';
import { findConfinement, type Confinement } from './lock/confine.ts';
import { lockOf, type Mode } from './lock/lock.ts';
import { placesFor, readOnly, real, writeVerdict, type Places } from './lock/places.ts';
import { olderHere } from './encoding.ts';
import { hashOf } from './keep.ts';
import { KEEP_FILE_BYTES, KEEP_HEAD, KEEP_TAIL } from './output.ts';
import { waitedFor } from './jobs.ts';
import { wayTo } from './servers/way.ts';
import { commandLine, defaultShell, FRONT_MS, LEAVES, personsCommand, shellHand, type Front } from './shell.ts';
import { folderPrinted, posixShell, printFolder, takeAway } from './testing.ts';

const made: string[] = [];
const hands: ReturnType<typeof shellHand>[] = [];
// What a test left at work stands in its folder, which Windows then does not remove.
afterAll(async () => {
  for (const hand of hands) hand.close();
  await takeAway(made);
});
afterEach(() => vi.unstubAllEnvs());

const node = JSON.stringify(process.execPath);
const windows = process.platform === 'win32';
/** That what a command left has ended is noticed within this: on Windows a program is started to look, every ten seconds. */
const NOTICED_MS = windows ? 20_000 : 5_000;

/** A project, a session's files folder, and a shell hand whose lock records the table each command was shut in to. */
function setup(options: { mode?: Mode; answer?: boolean; linger?: number; confinement?: Confinement; front?: Front } = {}) {
  const root = real(mkdtempSync(join(tmpdir(), 'sccode-shell-')));
  made.push(root);
  const project = join(root, 'project');
  const files = join(root, 'files');
  mkdirSync(project);
  const tables: Places[] = [];
  const leaving: (boolean | undefined)[] = [];
  const confinement: Confinement = {
    kind: 'none',
    working: true,
    wrap: (argv, places, leaves) => {
      tables.push(places);
      leaving.push(leaves);
      return options.confinement?.wrap(argv, places, leaves) ?? [...argv];
    },
  };
  const asked: string[] = [];
  const places = placesFor({ project, home: join(root, 'home') });
  const lock = lockOf({
    places,
    confinement,
    mode: () => options.mode ?? 'ask',
    ask: async (question) => {
      asked.push(question.why);
      return options.answer;
    },
  });
  const hand = shellHand({ lock, project, files, shell: posixShell, env: process.env, linger: options.linger ?? 300, ...(options.front === undefined ? {} : { front: options.front }) });
  hands.push(hand);
  return { root, project, files, hand, tables, leaving, asked, places };
}

function context(call = 'c1.1', signal = new AbortController().signal) {
  const gates: unknown[] = [];
  const live: string[] = [];
  const ctx: HandContext = { signal, call, gate: (decision) => void gates.push(decision), live: (text) => live.push(text) };
  return { ctx, gates, live };
}

describe('running a command', () => {
  it('runs in the project, comes back with its output, and records the lock\'s yes once', async () => {
    const { hand, project } = setup();
    const { ctx, gates, live } = context();
    const result = await hand.run({ command: `${printFolder}; echo to-error >&2` }, ctx);
    expect(result).toEqual({ ok: true, text: `${folderPrinted(project)}\nto-error` });
    expect(gates).toEqual([{ allow: true, by: 'rule', rule: 'confined' }]);
    expect(live.join('')).toContain('to-error');
  });

  it('a folder relative to the project; a failing command says its exit code; nothing carries over', async () => {
    const { hand, project } = setup();
    mkdirSync(join(project, 'sub'));
    expect((await hand.run({ command: printFolder, cwd: 'sub' }, context().ctx)).text).toBe(folderPrinted(join(project, 'sub')));
    expect(await hand.run({ command: 'echo half; exit 3' }, context().ctx)).toEqual({ ok: false, text: 'half\n(exit code 3)' });
    await hand.run({ command: 'cd /; export LEFT=over' }, context().ctx);
    expect((await hand.run({ command: `${printFolder}; echo "[$LEFT]"` }, context().ctx)).text).toBe(`${folderPrinted(project)}\n[]`);
  });

  it('a folder that begins with `~` is in the person\'s own', async () => {
    const { hand, root } = setup();
    mkdirSync(join(root, 'person', 'notes'), { recursive: true });
    for (const name of ['HOME', 'USERPROFILE']) vi.stubEnv(name, join(root, 'person'));
    expect((await hand.run({ command: printFolder, cwd: '~/notes' }, context().ctx)).text).toBe(folderPrinted(join(root, 'person', 'notes')));
    expect((await hand.run({ command: printFolder, cwd: '~/other' }, context().ctx)).text).toBe(`There is no folder ${join(root, 'person', 'other')}.`);
  });

  it('says plainly when there is nothing, or nothing to run', async () => {
    const { hand } = setup();
    expect(await hand.run({ command: 'true' }, context().ctx)).toEqual({ ok: true, text: '(no output)' });
    const { ctx, gates } = context();
    expect(await hand.run({ command: '  ' }, ctx)).toEqual({ ok: false, text: 'Give the command to run.' });
    expect((await hand.run({ command: 'ls', cwd: 'missing' }, ctx)).text).toMatch(/^There is no folder /);
    expect(gates).toEqual([]);
  });
});

describe('git, which would ask an editor', () => {
  it('a commit without a message says so at once, and leaves nothing locked; an editor a command names is used', async () => {
    const { hand, project } = setup();
    const env = 'export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null; ';
    const id = '-c user.name=ann -c user.email=ann@example.com';
    // Where the person's own is one that waits for keys.
    await hand.run({ command: `${env}git init -q . && git config core.editor "sleep 60; false" && echo one > a.txt && git add a.txt` }, context().ctx);
    const none = await hand.run({ command: `${env}git ${id} commit -a` }, context().ctx);
    expect(none.text).toMatch(/empty commit message/i);
    expect(existsSync(join(project, '.git', 'index.lock'))).toBe(false);
    const named = await hand.run({ command: `${env}GIT_EDITOR='echo named >' git ${id} commit -a && git log --format=%s` }, context().ctx);
    expect(named.text).toContain('named');
    // By any of the names git goes by, not only the first of them; one set where these tests run would come before those.
    vi.stubEnv('GIT_EDITOR', undefined);
    const amended = `git ${id} commit --amend && git log -1 --format=%s`;
    expect((await hand.run({ command: `${env}git -c core.editor='echo by-setting >' ${amended.slice(4)}` }, context().ctx)).text).toContain('by-setting');
    await hand.run({ command: 'git config --unset core.editor' }, context().ctx);
    expect((await hand.run({ command: `${env}EDITOR='echo by-editor >' ${amended}` }, context().ctx)).text).toContain('by-editor');
    // Git asks for this one only in a terminal that can show it.
    expect((await hand.run({ command: `${env}export TERM=xterm VISUAL='echo by-visual >'; ${amended}` }, context().ctx)).text).toContain('by-visual');
  }, 30_000);
});

describe('long output', () => {
  it('keeps all of it in the session\'s files; the start and the end come back, and where the rest is', async () => {
    const { hand, files } = setup();
    // In two pieces, the first short enough to be held inline until the second arrives.
    const result = await hand.run({ command: `${node} -e "process.stdout.write('START' + 'x'.repeat(15000)); setTimeout(() => process.stdout.write('x'.repeat(85000) + 'END'), 200)"` }, context('c4.2').ctx);
    const whole = `START${'x'.repeat(100000)}END`;
    const name = `${hashOf(whole)}.txt`;
    const kept = join(files, name);
    expect(result.ok).toBe(true);
    expect(result.file).toBe(`files/${name}`);
    expect(readFileSync(kept, 'utf8')).toBe(whole);
    expect(readdirSync(files)).toEqual([name]);
    expect(result.text?.startsWith('START')).toBe(true);
    expect(result.text?.endsWith('END')).toBe(true);
    expect(result.text).toContain(`[… ${String(100008 - KEEP_HEAD - KEEP_TAIL)} characters in between; the whole output is in ${kept} …]`);
  });

  it('a character split across two chunks arrives whole', async () => {
    const { hand } = setup();
    // 3 bytes each, so the 64 KiB pipe chunks cut through characters.
    const result = await hand.run({ command: `${node} -e "process.stdout.write('漢'.repeat(60000))"` }, context().ctx);
    expect(result.file).toBe(`files/${hashOf('漢'.repeat(60000))}.txt`);
    expect(result.text).not.toContain('\uFFFD');
  });

  it('past what one call keeps: the file holds the first part only, the true end still comes back, and the command runs to its own end', async () => {
    const { hand, files } = setup();
    const mib = KEEP_FILE_BYTES / (1024 * 1024) + 8;
    const result = await hand.run({ command: `${node} -e "const s = 'x'.repeat(1 << 20); for (let i = 0; i < ${String(mib)}; i += 1) process.stdout.write(s); process.stdout.write('END')"` }, context('c4.3').ctx);
    const name = `${hashOf('x'.repeat(KEEP_FILE_BYTES))}.txt`;
    expect(result.ok).toBe(true);
    expect(result.file).toBe(`files/${name}`);
    expect(readdirSync(files)).toEqual([name]);
    expect(statSync(join(files, name)).size).toBe(KEEP_FILE_BYTES);
    expect(result.text?.endsWith('END')).toBe(true);
    expect(result.text).toContain(`the output was cut at ${String(KEEP_FILE_BYTES / (1024 * 1024))} MiB: the part before the cut is kept in ${join(files, name)}; the rest, apart from the end below, was not kept …]`);
  });

  it('a command that prints without end: what is kept stops at the limit, and its time still ends it', async () => {
    const { hand, files } = setup();
    // Time enough to print that much on a slow computer too.
    const result = await hand.run({ command: 'yes 0123456789', timeout: 6 }, context('c4.4').ctx);
    expect(result.ok).toBe(false);
    expect(result.text).toMatch(/\(stopped after 6 s: it ran past its time\)$/);
    expect(result.text).toContain(`the output was cut at ${String(KEEP_FILE_BYTES / (1024 * 1024))} MiB: the part before the cut is kept in ${join(files, result.file!.slice('files/'.length))}`);
    expect(readdirSync(files)).toEqual([result.file!.slice('files/'.length)]);
    expect(statSync(join(files, result.file!.slice('files/'.length))).size).toBe(KEEP_FILE_BYTES);
  }, atLeast(30_000));

  it('short output stays inline, with no file', async () => {
    const { hand, files } = setup();
    const result = await hand.run({ command: `${node} -e "process.stdout.write('y'.repeat(${String(KEEP_HEAD + KEEP_TAIL)}))"` }, context().ctx);
    expect(result).toEqual({ ok: true, text: 'y'.repeat(KEEP_HEAD + KEEP_TAIL) });
    expect(existsSync(files)).toBe(false);
  });
});

describe('ending a command', () => {
  it('past its time, it and everything it started are ended', async () => {
    const { hand, project } = setup();
    const began = Date.now();
    const result = await hand.run({ command: '(sleep 2; echo late > late.txt) & sleep 30', timeout: 1 }, context().ctx);
    expect(Date.now() - began).toBeLessThan(5000);
    expect(result).toEqual({ ok: false, text: '(stopped after 1 s: it ran past its time)' });
    await new Promise((wait) => setTimeout(wait, 2500));
    expect(existsSync(join(project, 'late.txt'))).toBe(false);
  });

  it('a stop ends it, with what it printed so far', async () => {
    const { hand } = setup();
    const stop = new AbortController();
    const result = await hand.run({ command: 'echo begun; sleep 30' }, { ...context('c1.1', stop.signal).ctx, live: () => stop.abort() });
    expect(result).toEqual({ ok: false, text: 'begun\n(stopped)' });
  });

  it('something left running in the background: the call comes back, and says so', async () => {
    const { hand } = setup({ linger: 200 });
    const began = Date.now();
    const holding = await hand.run({ command: 'echo up; sleep 3 &' }, context().ctx);
    expect(Date.now() - began).toBeLessThan(2000);
    expect(holding).toEqual({ ok: true, text: 'up\n(the shell exited; something it started is still running, and what it prints from now on is not collected)' });
    const quiet = await hand.run({ command: 'echo up; sleep 3 > /dev/null 2>&1 &' }, context('c1.2').ctx);
    expect(quiet).toEqual({ ok: true, text: 'up\n(the shell exited; something it started is still running, and what it prints from now on is not collected)' });
  });
});

const here = findConfinement();
describe.skipIf(!here.working)('shut in by this computer\'s lock, what a command leaves running', () => {
  /** One asked to end ends, and one is deaf to that. Seen by what they write: under Linux their numbers are their own. */
  const LEFT = `(while sleep 0.1; do echo x >> plain; done) > /dev/null 2>&1 &
(trap '' TERM; while :; do echo x >> deaf; sleep 0.1; done) > /dev/null 2>&1 &`;
  const written = (project: string, name: string): number => (existsSync(join(project, name)) ? statSync(join(project, name)).size : 0);
  const goesOn = async (project: string, name: string): Promise<boolean> => {
    const before = written(project, name);
    await new Promise((wait) => setTimeout(wait, 500));
    return written(project, name) > before;
  };
  const both = async (project: string): Promise<boolean[]> => Promise.all(['plain', 'deaf'].map((name) => goesOn(project, name)));
  /** Asked first; ended two seconds later. */
  const ended = (project: string): Promise<void> => vi.waitFor(async () => expect(await both(project)).toEqual([false, false]), { timeout: 8_000 });

  it('runs on once the call is back, among the background jobs, until it is stopped', async () => {
    const { hand, project } = setup({ linger: 100, confinement: here });
    expect((await hand.run({ command: LEFT }, context().ctx)).text).toContain('still running');
    expect(await both(project)).toEqual([true, true]);
    expect(hand.jobs.list()).toMatchObject([{ id: 'c1.1', moved: 'left' }]);
    expect(hand.jobs.stop('c1.1', 'by the person')).toBe('stopping');
    await ended(project);
    await vi.waitFor(() => expect(hand.jobs.running()).toBe(0), { timeout: NOTICED_MS });
  }, atLeast(30_000));

  it.each([
    ['the call is stopped', {}],
    ['it runs past its time', { timeout: 2 }],
  ])('is ended with the command when %s', async (_how, more) => {
    const { hand, project } = setup({ linger: 100, confinement: here });
    const stop = new AbortController();
    const runs = hand.run({ command: `${LEFT}\nsleep 30`, ...more }, context('c1.1', stop.signal).ctx);
    await vi.waitFor(() => expect([written(project, 'plain') > 0, written(project, 'deaf') > 0]).toEqual([true, true]), { timeout: 5_000 });
    if (!('timeout' in more)) stop.abort();
    expect((await runs).ok).toBe(false);
    await ended(project);
    expect(hand.jobs.running()).toBe(0);
  }, 30_000);

  it('is ended when the session closes, and so is a background command', async () => {
    const { hand, project } = setup({ linger: 100, confinement: here });
    await hand.run({ command: LEFT }, context('c1.1').ctx);
    await hand.run({ command: 'while :; do echo x >> job; sleep 0.1; done', background: true }, context('c1.2').ctx);
    expect([...(await both(project)), await goesOn(project, 'job')]).toEqual([true, true, true]);
    hand.close();
    await ended(project);
    expect(await goesOn(project, 'job')).toBe(false);
  }, atLeast(30_000));

  it('is ended when sccode is killed', async () => {
    const root = real(mkdtempSync(join(tmpdir(), 'sccode-shell-')));
    made.push(root);
    const project = join(root, 'project');
    mkdirSync(project);
    const module = (path: string): string => JSON.stringify(new URL(path, import.meta.url).href);
    const played = spawn(process.execPath, ['--input-type=module', '-e', `
const [{ findConfinement }, { lockOf }, { placesFor }, { shellHand }] = await Promise.all([import(${module('./lock/confine.ts')}), import(${module('./lock/lock.ts')}), import(${module('./lock/places.ts')}), import(${module('./shell.ts')})]);
const [project, files, home] = ${JSON.stringify([project, join(root, 'files'), join(root, 'home')])};
const lock = lockOf({ places: placesFor({ project, home }), confinement: findConfinement(), mode: () => 'ask', ask: async () => undefined });
const hand = shellHand({ lock, project, files, shell: '/bin/sh', env: process.env, linger: 100 });
await hand.run({ command: ${JSON.stringify(LEFT)} }, { signal: new AbortController().signal, call: 'c1.1', gate: () => {}, live: () => {} });
console.log('left');
setInterval(() => {}, 1000);`], { stdio: ['ignore', 'pipe', 'inherit'] });
    await new Promise((done) => played.stdout.once('data', done));
    expect(await both(project)).toEqual([true, true]);
    played.kill('SIGKILL');
    await ended(project);
  }, atLeast(30_000));

  it.skipIf(here.kind !== 'bwrap')('under Linux one that left the command\'s group is found, and ended, too', async () => {
    const { hand, project } = setup({ linger: 100, confinement: here });
    await hand.run({ command: `setsid sh -c 'while :; do echo x >> apart; sleep 0.1; done' > /dev/null 2>&1 &` }, context().ctx);
    expect(await goesOn(project, 'apart')).toBe(true);
    expect(hand.jobs.running()).toBe(1);
    hand.jobs.stop('c1.1', 'by the person');
    await vi.waitFor(() => expect(hand.jobs.running()).toBe(0), { timeout: 8_000 });
    expect(await goesOn(project, 'apart')).toBe(false);
  }, atLeast(30_000));
});

describe('what is printed in the computer’s older encoding', () => {
  /** Words in this computer's own older encoding that cannot be UTF-8: 目录中没有该文件 (what `dir` says on a Chinese Windows), 中文, 日本語, 한글; elsewhere Système. */
  const WORDS: Readonly<Record<string, string>> = { gb18030: 'c4bfc2bcd6d0c3bbd3d0b8c3cec4bcfe', big5: 'a4a4a4e5', shift_jis: '93fa967b8cea', 'euc-kr': 'c7d1b1db' };
  const bytes = Buffer.from(WORDS[olderHere().output] ?? '53797374e86d65', 'hex');
  const PRINTED = `printf "${[...bytes].map((byte) => `\\${byte.toString(8).padStart(3, '0')}`).join('')}\\n"`;
  const MEANT = new TextDecoder(olderHere().output).decode(bytes);

  it('it is read, on both streams, beside UTF-8; the live view shows what is kept', async () => {
    const { hand } = setup();
    const { ctx, live } = context();
    const result = await hand.run({ command: `echo '编译完成 ✓'; ${PRINTED}; ${PRINTED} >&2` }, ctx);
    expect(result.text!.split('\n').sort()).toEqual(['编译完成 ✓', MEANT, MEANT].sort());
    expect(live.join('')).toContain(MEANT);
    expect(live.join('')).not.toContain('\ufffd');
  });

  it('long output is kept in UTF-8, whatever it was printed in', async () => {
    const { hand, files } = setup();
    const result = await hand.run({ command: `i=0; while [ $i -lt 8000 ]; do ${PRINTED}; i=$((i+1)); done` }, context().ctx);
    expect(readFileSync(join(files, result.file!.replace(/^files\//, '')), 'utf8')).toBe(`${MEANT}\n`.repeat(8000));
  });
});

describe('ending what is left', () => {
  it('a stop that came first: nothing runs', async () => {
    const { hand, project } = setup();
    const stop = new AbortController();
    stop.abort();
    expect(await hand.run({ command: 'touch ran.txt' }, context('c1.1', stop.signal).ctx)).toEqual({ ok: false, text: 'Not run: stopped.' });
    expect(existsSync(join(project, 'ran.txt'))).toBe(false);
  });

  it('closing ends what commands left running in the background', async () => {
    const { hand, project } = setup({ linger: 200 });
    const left = await hand.run({ command: '(sleep 1.5; echo late > late.txt) &' }, context().ctx);
    expect(left.text).toContain('still running');
    hand.close();
    await new Promise((wait) => setTimeout(wait, 2500));
    expect(existsSync(join(project, 'late.txt'))).toBe(false);
  });

  it.each([
    ['holds its output open', '(while sleep 0.1; do echo x >> late.txt; done) &'],
    ['has its output in a file', '(while sleep 0.1; do echo x >> late.txt; done) > log 2>&1 &'],
  ])('what a command left running, when it %s: among the background commands until it is stopped, and ended by a close', async (_how, command) => {
    const { hand, project } = setup({ linger: 100 });
    const news: string[] = [];
    hand.jobs.onEnd((_job, words) => news.push(words));
    const lines = (): number => (existsSync(join(project, 'late.txt')) ? readFileSync(join(project, 'late.txt'), 'utf8').length : 0);
    const still = async (): Promise<boolean> => {
      const before = lines();
      await new Promise((wait) => setTimeout(wait, 400));
      return lines() > before;
    };
    expect((await hand.run({ command }, context('c1.1').ctx)).text).toContain('still running');
    // Among them before the call comes back: what was left may make calls of its own.
    expect(hand.jobs.list()).toMatchObject([{ id: 'c1.1', command, moved: 'left', bytes: 0, tail: '' }]);
    expect(hand.jobs.running()).toBe(1);
    expect(await still()).toBe(true);
    expect(hand.jobs.stop('c1.1', 'by the person')).toBe('stopping');
    await vi.waitFor(() => expect(hand.jobs.running()).toBe(0), { timeout: NOTICED_MS });
    expect(await still()).toBe(false);
    expect(news).toEqual([expect.stringMatching(/^Background job c1\.1 \(left running by a command that had exited\) was stopped \(by the person\) after \d+ s: .*\nWhat it printed was not collected\.$/)]);
    await hand.run({ command }, context('c1.2').ctx);
    hand.close('the person set read-only');
    await vi.waitFor(() => expect(hand.jobs.running()).toBe(0), { timeout: NOTICED_MS });
    expect(await still()).toBe(false);
  }, 60_000);

  it('a command that may leave something running is known by its words, also after a group or a loop', () => {
    for (const command of ['sleep 1 &', '(a; b) > log 2>&1 &', '{ a; b; } &', 'for i in 1 2; do x; done &', 'a & b', 'a& b', '(a &)', 'nohup x>log 2>&1 &\necho $!']) expect([command, LEAVES.test(command)]).toEqual([command, true]);
    for (const command of ['a && b', 'a 2>&1', 'a &> log', 'a |& b', 'curl "https://x.example/?a=1&b=2"', 'a >& log', 'exec 3<&0']) expect([command, LEAVES.test(command)]).toEqual([command, false]);
  });

  it('what was left running ends by itself: it is no longer among those running, and is told of', async () => {
    const { hand } = setup();
    await hand.run({ command: `sleep ${windows ? '4' : '1'} > /dev/null 2>&1 &` }, context('c1.1').ctx);
    expect(hand.jobs.running()).toBe(1);
    await vi.waitFor(() => expect(hand.jobs.running()).toBe(0), { timeout: NOTICED_MS });
    expect(hand.jobs.news('c1.1')).toMatch(/^Background job c1\.1 \(left running by a command that had exited\) ended after \d+ s: sleep \d > /);
  }, atLeast(30_000));

  it('a background command whose shell has ended: told of at once, and what it left stays until that has ended', async () => {
    const { hand } = setup();
    const news: string[] = [];
    hand.jobs.onEnd((job, words) => news.push(`${String(job.wake)} ${words}`));
    await hand.run({ command: `sleep ${windows ? '5' : '2'} > /dev/null 2>&1 & echo up; exit 3`, background: true, wake: true }, context('c1.1').ctx);
    await vi.waitFor(() => expect(news).toHaveLength(1), { timeout: windows ? 4_000 : 1_000 });
    expect(news[0]).toMatch(/^true Background job c1\.1 ended with exit code 3 after \d+ s: .*\nIts output \(3 bytes\) is in .*\nIt ended with:\nup\nSomething it started is still running: jobs\.list shows it, jobs\.stop ends it\.$/);
    expect(hand.jobs.list()).toMatchObject([{ id: 'c1.1', tail: 'up\n', moved: 'left', wake: false }]);
    expect(hand.jobs.running()).toBe(1);
    await vi.waitFor(() => expect(hand.jobs.running()).toBe(0), { timeout: NOTICED_MS });
    expect(news).toHaveLength(2);
    expect(news[1]).toMatch(/^false Background job c1\.1 \(left running by a command that had exited\) ended after /);
  }, atLeast(30_000));

  it('a background command given a time is stopped then, with what it started; one that ends before is not', async () => {
    const { hand } = setup();
    const news: string[] = [];
    hand.jobs.onEnd((_job, words) => news.push(words));
    // Longer than a shell takes to start there, and than the answer waits for what is printed first.
    const limit = windows ? 4 : 1;
    const began = await hand.run({ command: 'echo up; sleep 30', background: true, timeout: limit }, context('c1.1').ctx);
    expect(began.text).toMatch(/^Running in the background as job c1\.1\. What it prints goes to .*; it is stopped after [14] s, and you are told when it ends, in this turn or with the next one: none begins for it\.\nSo far it printed:\nup$/);
    await hand.run({ command: `sleep ${String(limit * 2)} > /dev/null 2>&1 & echo up`, background: true, timeout: limit }, context('c1.2').ctx);
    await vi.waitFor(() => expect(hand.jobs.running()).toBe(0), { timeout: NOTICED_MS });
    expect(news).toHaveLength(3);
    expect(news.filter((words) => words.includes('job c1.1'))).toEqual([expect.stringMatching(/^Background job c1\.1 was stopped \(it ran past its time\) after \d s: echo up; sleep 30\n/)]);
    expect(news.filter((words) => words.includes('job c1.2'))).toEqual([expect.stringMatching(/^Background job c1\.2 ended with exit code 0 after /), expect.stringMatching(/^Background job c1\.2 \(left running by a command that had exited\) ended after /)]);
  }, atLeast(30_000));

  it('closing ends a command running now; its result says why, and what it would have done later is not done', async () => {
    const { hand, project } = setup();
    const result = await hand.run({ command: 'echo begun; sleep 1; touch late.txt' }, { ...context().ctx, live: () => hand.close('the person set read-only') });
    expect(result).toEqual({ ok: false, text: 'begun\n(stopped: the person set read-only)' });
    await new Promise((wait) => setTimeout(wait, 1500));
    expect(existsSync(join(project, 'late.txt'))).toBe(false);
  });

  it('so many run in the background beside each other: one more is not started, and is again once one has ended', async () => {
    const { hand } = setup();
    const start = (n: number) => hand.run({ command: 'sleep 60', background: true }, context(`c6.${String(n)}`).ctx);
    await Promise.all(Array.from({ length: 16 }, (_, n) => start(n)));
    expect(hand.jobs.running()).toBe(16);
    expect(await start(16)).toEqual({ ok: false, text: 'Not started: 16 commands of this session run in the background, the most there can be at once. jobs.list shows them, jobs.stop ends one.' });
    hand.jobs.stop('c6.0', 'by you');
    await vi.waitFor(() => expect(hand.jobs.running()).toBe(15), { timeout: 5_000 });
    expect((await start(17)).ok).toBe(true);
    hand.close();
  });

  it('a stopped job has ended though something that left its group still holds its output', async () => {
    const { hand, project } = setup();
    writeFileSync(join(project, 'serve.cjs'), "const { pid } = require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 20000)'], { detached: true, stdio: 'inherit' });\nconsole.log('left', pid);\nsetInterval(() => {}, 1000);\n");
    const started = await hand.run({ command: `${node} serve.cjs`, background: true }, context('c5.1').ctx);
    await vi.waitFor(() => expect(hand.jobs.list()[0]?.tail).toMatch(/left \d+/), { timeout: 3_000 });
    const away = Number(/left (\d+)/.exec(hand.jobs.list()[0]!.tail)![1]);
    try {
      expect(started.ok).toBe(true);
      const news: string[] = [];
      hand.jobs.onEnd((_job, words) => news.push(words));
      expect(hand.jobs.stop('c5.1', 'by you')).toBe('stopping');
      await vi.waitFor(() => expect(news).toHaveLength(1), { timeout: 4_500, interval: 50 });
      expect(news[0]).toMatch(/^Background job c5\.1 was stopped \(by you\) after \d+ s: /);
      expect(hand.jobs.running()).toBe(0);
    } finally {
      // On Windows what left goes with its parent all the same.
      try {
        process.kill(away, 'SIGKILL');
      } catch {
        // Already gone.
      }
    }
  });

  it('a command the lock let through before a close does not start after it', async () => {
    const { places, project, files } = setup();
    let hand: ReturnType<typeof shellHand> | undefined;
    const lock = lockOf({
      places,
      confinement: { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] },
      mode: () => 'ask',
      ask: async () => {
        hand!.close('the person set read-only');
        return true;
      },
    });
    hand = shellHand({ lock, project, files, shell: posixShell, env: process.env });
    const { ctx, gates } = context();
    expect(await hand.run({ command: 'touch ran.txt; git push' }, ctx)).toEqual({ ok: false, text: 'Not run: the person set read-only.' });
    expect(gates).toHaveLength(1);
    expect(existsSync(join(project, 'ran.txt'))).toBe(false);
  });

  it('long output that cannot be kept (no room, no permission) is said, not thrown', async () => {
    const { root } = setup();
    const blocked = join(root, 'not-a-folder');
    writeFileSync(blocked, '');
    const lock = lockOf({ places: placesFor({ project: root, home: join(root, 'home') }), confinement: { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] }, mode: () => 'trust', ask: async () => true });
    const broken = shellHand({ lock, project: root, files: join(blocked, 'files'), shell: posixShell, env: process.env });
    const result = await broken.run({ command: `${node} -e "process.stdout.write('x'.repeat(30000))"` }, context().ctx);
    expect(result.ok).toBe(true);
    expect(result.text).toMatch(/characters in between; they could not be kept: .*(?:ENOTDIR|EEXIST|ENOENT)/);
  });
});

/** The computer's own clock, where a test has one of its own: what a command does takes a moment of this. */
const really = globalThis.setTimeout;
const seen = async (is: () => boolean): Promise<void> => {
  for (let n = 0; !is(); n += 1) {
    if (n > NOTICED_MS / 5) throw new Error(`never came to be: ${String(is)}`);
    await new Promise((done) => really(done, 5));
  }
};

describe('how long a turn waits for a command, by a clock of the test\'s own', () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] }));
  afterEach(() => void vi.useRealTimers());
  const MINUTE = 60_000;
  const HOLDS = 'while [ ! -e go ]; do sleep 0.05; done; echo late';
  /** A command that runs until the test ends it, once it has begun; `told`: when each time was said to be over, in minutes. */
  const begin = async (args: { readonly timeout?: number }, command = HOLDS) => {
    const from = Date.now();
    const told: number[] = [];
    const its = setup({ front: { ms: FRONT_MS, over: () => told.push((Date.now() - from) / MINUTE) } });
    let came: string | undefined;
    const result = its.hand.run({ command, ...args }, context().ctx).then(({ text }) => (came = text));
    await seen(() => its.hand.letGo('c1.1') !== undefined);
    const over = (): boolean => its.hand.jobs.list()[0]?.ended !== undefined;
    // What was ended may take a moment of this clock to be gone.
    return { ...its, told, result, from, came: () => came, job: () => its.hand.jobs.list()[0], letGo: () => its.hand.letGo('c1.1'), over, ends: () => seen(() => (vi.advanceTimersByTime(20), over())), back: () => seen(() => (vi.advanceTimersByTime(20), came !== undefined)) };
  };

  it('two minutes, where it has a longer time of its own; in the background it is stopped at that time all the same', async () => {
    const { told, result, letGo, job, over, ends, from } = await begin({ timeout: 600 });
    vi.advanceTimersByTime(2 * MINUTE - 1);
    expect([told, letGo()?.over]).toEqual([[], false]);
    vi.advanceTimersByTime(1);
    expect([told, letGo()?.over]).toEqual([[2], true]);
    letGo()!.go('time');
    expect(await result).toMatch(/\(still running after 120 s: it goes on in the background as job c1\.1; its whole output is in .*, it is stopped after 600 s, and you are told when it ends, by a turn of its own if none runs then\)$/);
    expect(job()).toMatchObject({ moved: 'time', wake: true, until: new Date(from + 10 * MINUTE).toISOString() });
    expect(waitedFor(job()!)).toBe(true);
    expect(letGo()).toBeUndefined();
    vi.advanceTimersByTime(8 * MINUTE - 1);
    expect(over()).toBe(false);
    vi.advanceTimersByTime(1);
    await ends();
    expect(job()!.ended).toMatchObject({ stopped: 'it ran past its time' });
  });

  it('what the person takes to answer something it asks is not of that time, nor of its own, before or after it is moved', async () => {
    const { told, result, letGo, job, over, ends, from, hand } = await begin({ timeout: 600 });
    vi.advanceTimersByTime(MINUTE / 2);
    const goOn = hand.hold('c1.1');
    vi.advanceTimersByTime(3 * MINUTE);
    expect([told, letGo()]).toEqual([[], undefined]);
    goOn();
    vi.advanceTimersByTime(1.5 * MINUTE - 1);
    expect([told, letGo()?.over]).toEqual([[], false]);
    vi.advanceTimersByTime(1);
    expect(told).toEqual([5]);
    letGo()!.go('time');
    // Both by the clock on the wall: it was asked something for three minutes of the five.
    expect(await result).toMatch(/still running after 300 s: .*, it is stopped after 780 s, and you are told/);
    expect(job()!.until).toBe(new Date(from + 13 * MINUTE).toISOString());
    const again = hand.hold('c1.1');
    vi.advanceTimersByTime(30 * MINUTE);
    expect(over()).toBe(false);
    again();
    expect(job()!.until).toBe(new Date(from + 43 * MINUTE).toISOString());
    vi.advanceTimersByTime(8 * MINUTE - 1);
    expect(over()).toBe(false);
    vi.advanceTimersByTime(1);
    await ends();
  });

  it('what its own time is spared for (a picture being drawn) is waited for no longer than anything else', async () => {
    const { told, result, letGo, job, over, ends, hand } = await begin({ timeout: 60 });
    const goOn = hand.spare('c1.1');
    vi.advanceTimersByTime(2 * MINUTE + 1000);
    expect([told.length, letGo()?.over]).toEqual([1, true]);
    letGo()!.go('time');
    // When it is stopped is not known while its time stands still.
    expect(await result).toMatch(/still running after 121 s: it goes on in the background as job c1\.1; its whole output is in \S+, and you are told/);
    vi.advanceTimersByTime(10 * MINUTE);
    expect(over()).toBe(false);
    goOn();
    expect(job()!.until).toBe(new Date(Date.now() + MINUTE).toISOString());
    vi.advanceTimersByTime(MINUTE);
    await ends();
    // So is a command without a time of its own.
    const other = await begin({});
    other.hand.spare('c1.1');
    vi.advanceTimersByTime(2 * MINUTE);
    expect(await other.result).toMatch(/still running after 120 s: it goes on in the background as job c1\.1; its whole output is in \S+, and you are told/);
  });

  // One that will not end when asked to takes longer over it than one that does.
  it.each([HOLDS, ...(process.platform === 'win32' ? [] : [`trap '' TERM; ${HOLDS}`])])('its own time as long as that, or shorter: it is stopped then, asked something meanwhile or not (%s)', async (command) => {
    const { told, result, job, letGo, back } = await begin({ timeout: 120 }, command);
    vi.advanceTimersByTime(2 * MINUTE);
    // Stopped, and not let go of, however long it takes to be gone.
    expect([told, letGo()]).toEqual([[], undefined]);
    await back();
    expect([await result, job()]).toEqual(['(stopped after 120 s: it ran past its time)', undefined]);
    const asks = await begin({ timeout: 120 }, command);
    vi.advanceTimersByTime(MINUTE / 3);
    const goOn = asks.hand.hold('c1.1');
    vi.advanceTimersByTime(MINUTE);
    goOn();
    vi.advanceTimersByTime(MINUTE * (5 / 3));
    expect([asks.told, asks.letGo()]).toEqual([[], undefined]);
    await asks.back();
    expect([await asks.result, asks.job()]).toEqual(['(stopped after 120 s: it ran past its time)', undefined]);
  });

  it('without a time of its own it goes there by itself then, and may never end: it is not waited for', async () => {
    const { told, result, job, hand, letGo } = await begin({});
    vi.advanceTimersByTime(MINUTE);
    const goOn = hand.hold('c1.1');
    vi.advanceTimersByTime(5 * MINUTE);
    expect(letGo()).toBeUndefined();
    goOn();
    expect(letGo()?.over).toBe(false);
    vi.advanceTimersByTime(MINUTE);
    expect(await result).toMatch(/still running after 120 s: it goes on in the background as job c1\.1; its whole output is in \S+, and you are told/);
    // By its own clock: no one had to be told, and no one else moves it.
    expect(told).toEqual([]);
    expect(job()).toMatchObject({ moved: 'time', wake: true });
    expect(job()).not.toHaveProperty('until');
    expect(waitedFor(job()!)).toBe(false);
  });

  it('moved by the person it has no time any more; one that is ending is not moved', async () => {
    const { hand, result, job, over } = await begin({ timeout: 60 });
    expect(hand.background('c1.1')).toBe(true);
    expect(await result).not.toContain('it is stopped after');
    expect(hand.background('c1.1')).toBe(false);
    expect(job()).not.toHaveProperty('until');
    vi.advanceTimersByTime(60 * MINUTE);
    await new Promise((done) => really(done, 100));
    expect(over()).toBe(false);
    const late = await begin({ timeout: 60 });
    vi.advanceTimersByTime(MINUTE);
    expect([late.hand.background('c1.1'), late.letGo(), await late.result]).toEqual([false, undefined, '(stopped after 60 s: it ran past its time)']);
  });

  it('what it leaves running when it ends in time is not ended at that time', async () => {
    const { letGo, result, job, project } = await begin({ timeout: 600 }, 'while [ ! -e go ]; do sleep 0.05; done; sleep 300 > /dev/null 2>&1 &');
    vi.advanceTimersByTime(2 * MINUTE);
    letGo()!.go('time');
    await result;
    writeFileSync(join(project, 'go'), '');
    await seen(() => (vi.advanceTimersByTime(1), job()?.moved === 'left'));
    expect(job()).not.toHaveProperty('until');
    vi.advanceTimersByTime(8 * MINUTE);
    await new Promise((done) => really(done, 100));
    expect(job()).toMatchObject({ moved: 'left', wake: false });
    expect(job()).not.toHaveProperty('ended');
  });

  it.each([
    ['with a time of its own', { timeout: 600 }],
    ['without one', {}],
  ])('its shell ended there, what it left holding its output open (%s): told of then, as it is when the turn waits, and what it left is not ended with its time', async (_how, args) => {
    const { hand, letGo, result, job, over, ends, project } = await begin(args, 'while [ ! -e go ]; do sleep 0.05; done; echo up; sleep 300 & exit 3');
    vi.advanceTimersByTime(2 * MINUTE);
    letGo()?.go('time');
    await result;
    const news: string[] = [];
    hand.jobs.onEnd((one, words) => news.push(`${String(one.wake)} ${words}`));
    writeFileSync(join(project, 'go'), '');
    await seen(() => (vi.advanceTimersByTime(20), news.length > 0));
    expect(news).toEqual([expect.stringMatching(/^true Background job c1\.1 ended with exit code 3 after \d+ s: .*\nIts output \(3 bytes\) is in .*\nIt ended with:\nup\nSomething it started is still running: jobs\.list shows it, jobs\.stop ends it\.$/)]);
    expect(job()).toMatchObject({ moved: 'left', wake: false });
    vi.advanceTimersByTime(20 * MINUTE);
    await new Promise((done) => really(done, 100));
    expect([over(), news.length]).toEqual([false, 1]);
    hand.jobs.stop('c1.1', 'by you');
    await ends();
    expect(news[1]).toMatch(/^false Background job c1\.1 \(left running by a command that had exited\) was stopped \(by you\) after /);
    expect(news).toHaveLength(2);
  });
});

describe('under the lock', () => {
  it('a refusal: not run, and the decision is recorded without the table', async () => {
    const { hand, project, asked } = setup({ answer: false });
    const { ctx, gates } = context();
    const result = await hand.run({ command: 'touch ran.txt && git push' }, ctx);
    expect(result.ok).toBe(false);
    expect(result.text).toMatch(/^Not run\. The person said no: reaches beyond this computer/);
    expect(gates).toEqual([{ allow: false, by: 'person', note: 'The person said no: reaches beyond this computer: touch ran.txt && git push' }]);
    expect(asked).toHaveLength(1);
    expect(existsSync(join(project, 'ran.txt'))).toBe(false);
  });

  it('stopped while the person is being asked: not run, and no decision recorded', async () => {
    const stop = new AbortController();
    const { places, project, files } = setup();
    const lock = lockOf({
      places,
      confinement: { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] },
      mode: () => 'ask',
      ask: async () => {
        stop.abort();
        return undefined;
      },
    });
    const hand = shellHand({ lock, project, files, shell: posixShell, env: process.env });
    const { ctx, gates } = context('c1.1', stop.signal);
    expect(await hand.run({ command: 'touch ran.txt; git push' }, ctx)).toEqual({ ok: false, text: 'Not run: stopped.' });
    expect(gates).toEqual([]);
    expect(existsSync(join(project, 'ran.txt'))).toBe(false);
  });

  it('each command is shut in to the table the decision gave: the usual one, or read-only\'s', async () => {
    const usual = setup();
    await usual.hand.run({ command: 'true' }, context().ctx);
    expect(usual.tables).toEqual([usual.places]);
    // What it leaves running is not to end with it.
    expect(usual.leaving).toEqual([true]);
    const reading = setup({ mode: 'read-only' });
    await reading.hand.run({ command: 'true' }, context().ctx);
    expect(reading.tables).toEqual([readOnly(reading.places)]);
  });
});

describe('which shell', () => {
  it('on Windows: Git for Windows\' bash when it is there, otherwise PowerShell, never cmd.exe', () => {
    const env = { ProgramFiles: 'C:\\Program Files', LOCALAPPDATA: 'C:\\Users\\a\\AppData\\Local', ComSpec: 'C:\\Windows\\system32\\cmd.exe' };
    const gitBash = 'C:\\Program Files\\Git\\bin\\bash.exe';
    expect(defaultShell('win32', env, (path) => path === gitBash)).toBe(gitBash);
    const userBash = 'C:\\Users\\a\\AppData\\Local\\Programs\\Git\\bin\\bash.exe';
    expect(defaultShell('win32', env, (path) => path === userBash)).toBe(userBash);
    expect(defaultShell('win32', env, () => false)).toBe('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
  });

  it('elsewhere: the person\'s own shell, or sh', () => {
    expect(defaultShell('darwin', { SHELL: '/bin/zsh' }, () => true)).toBe('/bin/zsh');
    expect(defaultShell('linux', { SHELL: '/nowhere/fish' }, () => false)).toBe('/bin/sh');
    expect(defaultShell('linux', {}, () => true)).toBe('/bin/sh');
  });
});

/** What a program of Windows makes of an argument when it starts another (Node's own way, `libuv`). */
function quotedForWindows(arg: string): string {
  if (arg !== '' && !/[ \t"]/.test(arg)) return arg;
  return `"${arg.replace(/(\\*)"/g, '$1$1\\"').replace(/\\+$/, '$&$&')}"`;
}
/** What Git's bash takes that for: in quotes, a stroke before a quote or another stroke goes, but not where a drive begins it. */
function takenByGitBash(word: string): string {
  const drive = /^["']?[A-Za-z]:/.test(word);
  if (!/["'?*[(){}]/.test(word)) return word;
  let taken = '';
  for (let at = 0; at < word.length; at += 1) {
    const quote = word[at]!;
    if (quote !== '"' && quote !== "'") {
      taken += quote;
      continue;
    }
    for (at += 1; at < word.length && word[at] !== quote; at += 1) {
      if (!drive && word[at] === '\\' && (word[at + 1] === quote || word[at + 1] === '\\')) at += 1;
      taken += word[at]!;
    }
  }
  return taken;
}

describe('how each shell is asked', () => {
  it('Git’s bash on Windows runs what was written, however many strokes and quotes are in it', () => {
    const asked = (command: string): string => commandLine('C:\\Program Files\\Git\\bin\\bash.exe', command).argv.at(-1)!;
    const taken = (command: string): string => takenByGitBash(quotedForWindows(asked(command)));
    // As it was asked before: a stroke fewer, and one that begins with a drive cut at its first quote.
    expect(takenByGitBash(quotedForWindows(`printf 'a\\\\nb'`))).toBe(`printf 'a\\nb'`);
    expect(takenByGitBash(quotedForWindows('C:/x.exe "a b"'))).not.toBe('C:/x.exe "a b"');
    fc.assert(fc.property(fc.string({ unit: fc.constantFrom('\\', '"', "'", ' ', 'a', ':', '*', '\n', '\t') }), (command) => void expect(taken(command)).toBe(` ${command}`)));
    for (const other of ['/bin/bash', '/usr/bin/sh']) expect(commandLine(other, 'a\\\\b').argv.at(-1)).toBe('a\\\\b');
  });

  it('a command reaches the shell as it was written: strokes, quotes, a drive in front', async () => {
    const { hand } = setup();
    const hard = ['a\\\\nb', 'C:\\\\Program Files\\\\x', '\\\\\\\\server\\\\share', '{"at":"C:\\\\x","says":"\\\"hi\\\""}', 'one \\ two', 'ends with \\\\'];
    for (const text of hard) expect((await hand.run({ command: `printf '%s' '${text}'` }, context().ctx)).text).toBe(text);
    if (windows) expect((await hand.run({ command: `${process.execPath.replaceAll('\\', '/').replace(/ /g, '\\ ')} -p '"a b"'` }, context().ctx)).text).toBe('a b');
  });

  it('sh-like shells take -c; cmd takes /c with the command quoted as written; PowerShell takes -Command', () => {
    expect(commandLine('/bin/bash', 'ls')).toEqual({ argv: ['/bin/bash', '-c', 'ls'], verbatim: false });
    expect(commandLine('C:\\Windows\\System32\\cmd.exe', 'dir "a b"')).toEqual({ argv: ['C:\\Windows\\System32\\cmd.exe', '/d', '/s', '/c', '"dir "a b""'], verbatim: true });
    expect(commandLine('pwsh', 'ls')).toMatchObject({ argv: ['pwsh', '-NoProfile', '-Command', expect.stringMatching(/\nls$/)], verbatim: false });
  });

  it('PowerShell is asked to print UTF-8 before the command, unless the command has to come first', () => {
    const asked = commandLine('powershell.exe', 'Get-Content 说明.txt').argv.at(-1)!;
    expect(asked).toMatch(/^try \{.*\[Console\]::OutputEncoding.*\} catch \{\}\nGet-Content 说明\.txt$/);
    // A line of its own: what PowerShell says of a place in the command is right but for the line's number.
    expect(asked.split('\n')).toHaveLength(2);
    const calls = commandLine('powershell.exe', 'sccode list', true).argv.at(-1)!;
    expect(calls).toMatch(/^try \{.*\} catch \{\}; function sccode \{.*\}\nsccode list$/);
    for (const first of ['using namespace System.IO\n[File]::Exists("a")', 'param($a = 1) $a', '  # note\nusing module x', '[CmdletBinding()] param()']) expect(commandLine('pwsh', first).argv.at(-1)).toBe(first);
  });

  it.skipIf(!existsSync('/bin/zsh'))('zsh: a word that begins with =, and a pattern that matches nothing, stand as written', () => {
    const { argv } = commandLine('/bin/zsh', 'echo ==== && echo --include=*.nope');
    expect(spawnSync(argv[0]!, argv.slice(1), { encoding: 'utf8' }).stdout).toBe('====\n--include=*.nope\n');
  });

  it('the way to the servers comes before what the shell itself puts first on PATH', () => {
    const way = (bin: string) => ({ bin, functions: 'function ssh { }' });
    const git = commandLine('C:\\Program Files\\Git\\bin\\bash.exe', 'ssh web-1 uptime', false, way("C:\\Users\\a b\\it's\\bin")).argv.at(-1)!;
    expect(takenByGitBash(quotedForWindows(git))).toBe(` PATH='/c/Users/a b/it'\\''s/bin':$PATH; ssh web-1 uptime`);
    expect(commandLine('/usr/bin/fish', 'ssh web-1', false, way("/tmp/it's/bin")).argv.at(-1)).toBe("set -gx PATH '/tmp/it\\'s/bin' $PATH; ssh web-1");
    expect(commandLine('powershell.exe', 'ssh web-1', false, way('C:\\bin')).argv.at(-1)).toMatch(/; function ssh \{ \}\nssh web-1$/);
    // Nothing runs before the command in these: what they are started with stands.
    for (const other of ['/bin/bash', '/bin/sh']) expect(commandLine(other, 'ssh web-1', false, way('/tmp/bin')).argv.at(-1)).toBe('ssh web-1');
  });

  it.skipIf(windows || !existsSync('/bin/zsh'))('zsh: an ssh that a start-up file of the person’s puts first does not stand before the way to the servers', async () => {
    const root = real(mkdtempSync(join(tmpdir(), 'sccode-way-')));
    made.push(root);
    const other = join(root, 'other');
    mkdirSync(other);
    for (const [path, says] of [[join(other, 'ssh'), 'another'], [join(root, 'stand'), 'the way']] as const) writeFileSync(path, `#!/bin/sh\necho ${says}\n`, { mode: 0o755 });
    writeFileSync(join(root, '.zshenv'), `export PATH='${other}':$PATH\n`);
    const way = wayTo(root, join(root, 'config'), { ssh: { program: join(root, 'stand') } });
    const signal = new AbortController().signal;
    expect(await personsCommand('ssh web-1', { cwd: root, files: root, shell: '/bin/zsh', env: { ...process.env, ZDOTDIR: root }, way, name: 'c1', live: () => undefined, signal })).toMatchObject({ ok: true, text: 'the way' });
  });
});

describe('folders outside the project opened to a command', () => {
  it('each asked for, and only they are opened, for that command; a no to one, and nothing runs', async () => {
    const { root, hand, tables, asked } = setup({ answer: true });
    const own = join(root, 'person', '.own');
    mkdirSync(own, { recursive: true });
    const gone = context();
    expect(await hand.run({ command: 'echo ran', writable: [own, `${own}/run`] }, gone.ctx)).toMatchObject({ ok: true, text: 'ran' });
    // They lie in a temporary folder, which may be written anyway: nothing is asked for them.
    expect(asked).toEqual([]);
    expect(tables).toHaveLength(1);
    expect(await hand.run({ command: 'echo ran', writable: [join(root, 'home')] }, gone.ctx)).toMatchObject({ ok: false });
    writeFileSync(join(root, 'file'), '');
    expect(await hand.run({ command: 'echo ran', writable: [join(root, 'file')] }, gone.ctx)).toEqual({ ok: false, text: `Not run: writable names folders, and ${join(root, 'file')} is a file.` });
    expect(tables).toHaveLength(1);
  });

  it('outside any temporary folder: the person\'s yes is what is recorded, their no runs nothing; what the lock refused is said', async () => {
    const outside = join(homedir(), '.sccode-shell-test-not-there', 'run');
    const yes = setup({ answer: true });
    const { ctx, gates } = context();
    expect(await yes.hand.run({ command: 'echo ran', ...(process.platform === 'linux' ? {} : { writable: [outside] }) }, ctx)).toMatchObject({ ok: true });
    if (process.platform !== 'linux') {
      expect(yes.asked).toEqual([`write in a folder outside the project: ${outside}`]);
      expect(gates).toEqual([expect.objectContaining({ allow: true, by: 'person' })]);
      expect([outside, join(homedir(), '.sccode-shell-test-other')].map((path) => writeVerdict(path, yes.tables[0]!))).toEqual(['writable', 'outside']);
    }
    const no = setup({ answer: false });
    expect(await no.hand.run({ command: 'echo ran', writable: [outside] }, context().ctx)).toEqual({ ok: false, text: `Not run. The person said no: write in a folder outside the project: ${outside}` });
    expect(no.tables).toEqual([]);
    const path = join(homedir(), '.sccode-shell-test-not-there');
    const said = await no.hand.run({ command: `echo "sh: ${path}: Operation not permitted"; exit 1` }, context().ctx);
    expect(said.text).toBe(`sh: ${path}: Operation not permitted\n(exit code 1)\n(the lock lets nothing be written at ${path}, outside the project; writable opens the folders it names)`);
  });
});
