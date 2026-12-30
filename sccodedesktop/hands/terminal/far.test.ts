/** The agent's terminals on a server its project lies on, and what the person's run there. */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { HandResult } from '@sccode/kernel';
import { homeAt } from '@sccode/home/store';
import { afterAll, afterEach, describe, expect, it } from 'vitest';

import { atLeast, patience } from '../../limits.ts';
import { farLookup } from '../far/disk.ts';
import { agentsThere, inAnyShell, personsThere } from '../far/terminal.ts';
import { canBeFar, madeUpMachine, madeUpPlace } from '../far/testing.ts';
import { lockOf, type Asking, type Mode } from '../lock/lock.ts';
import { placesFor } from '../lock/places.ts';
import { takeAway } from '../testing.ts';
import { terminalHands } from './hands.ts';
import { terminalEnvironment } from './shells.ts';
import { Terminals } from './terminals.ts';

const made: string[] = [];
const tables: Terminals[] = [];
afterEach(async () => {
  for (const table of tables.splice(0)) await table.closeAll();
});
afterAll(() => takeAway(made));

const node = `'${process.execPath}'`;

function setup(mode: Mode = 'ask', yes = false) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'sccode-farterm-')));
  made.push(base);
  const home = homeAt(join(base, 'home'));
  mkdirSync(home.root);
  const its = madeUpMachine();
  const place = madeUpPlace(home, its);
  mkdirSync(join(its.folder, 'src'));
  writeFileSync(join(its.folder, 'src', 'a.txt'), 'one\n');
  const terminals = new Terminals();
  tables.push(terminals);
  const asked: Asking[] = [];
  let now = mode;
  const lock = lockOf({
    places: placesFor({ project: place.project, home: home.root, far: place.root }),
    confinement: { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] },
    mode: () => now,
    ask: async (question) => (asked.push(question), yes),
    on: { name: 'web-1', place, user: () => its.user, there: farLookup(its.machine, place) },
  });
  const hands = terminalHands({ lock, terminals, project: place.project, session: 's', shell: '/bin/zsh', place: join(base, 'shell'), far: { machine: its.machine, folder: its.folder } });
  const call = async (name: string, args: unknown): Promise<HandResult> => {
    const hand = hands.find((one) => one.name === `terminal.${name}`)!;
    return hand.run(args, { signal: new AbortController().signal, call: 'c', gate: async () => undefined, live: () => undefined } as never);
  };
  return { its, terminals, asked, call, place, turn: (to: Mode) => void (now = to) };
}

describe.skipIf(!canBeFar)('a terminal of the agent’s on a server', () => {
  it('stands in the project there, says what runs in it and how it ended, and where it went', async () => {
    const { its, terminals, asked, call } = setup();
    const opened = await call('open', {});
    expect(opened.text).toMatch(/^Opened terminal 1 on web-1\.\nTerminal 1, yours · at the prompt/);
    const [one] = terminals.list();
    expect(one!.view()).toMatchObject({ on: 'web-1', cwd: its.folder, by: 'agent', confined: false, busy: false });
    expect((await call('type', { terminal: 1, text: 'pwd; echo "from $SSH_CONNECTION"', enter: true })).text).toContain(`${its.folder}\nfrom 192.0.2.1`);
    expect((await call('type', { terminal: 1, text: 'cd src && false', enter: true })).text).toMatch(/exit code 1 · in src/);
    // A program: its line is what runs, till it ends.
    writeFileSync(join(its.folder, 'asks.mjs'), "process.stdout.write('name? '); process.stdin.once('data', (d) => { console.log('hello ' + d.toString().trim()); process.exit(3); });\n");
    expect((await call('type', { terminal: 1, text: `${node} ../asks.mjs`, enter: true })).text).toMatch(/running .*asks\.mjs[^]*name\?/);
    expect(one!.busy).toBe(true);
    const answered = await call('type', { terminal: 1, text: 'ana', enter: true });
    expect(answered.text).toContain('hello ana');
    expect((await call('wait', { terminal: 1, until: 'ended' })).text).toContain('exit code 3');
    expect(asked).toEqual([]);
    // Nothing of sccode's was put there, and nothing is kept of what was typed.
    expect(existsSync(join(its.user, '.bash_history'))).toBe(false);
    expect((await call('type', { terminal: 1, text: 'echo "[$PROMPT_COMMAND$SCCODE_PROMPT$HISTFILE]"', enter: true })).text).toContain('\n[]\n');
    expect((await call('close', { terminal: 1 })).text).toBe('Closed terminal 1.');
    expect(terminals.list()).toEqual([]);
  }, atLeast(30_000));

  it('what is typed at its prompt is asked about as a command there', async () => {
    const { asked, call, its, turn } = setup();
    await call('open', {});
    for (const command of ['ls -la /etc', 'touch src/new', 'tail -n 1 src/a.txt']) await call('type', { terminal: 1, text: command, enter: true });
    expect(asked).toEqual([]);
    expect(existsSync(join(its.folder, 'src/new'))).toBe(true);
    const said = await call('type', { terminal: 1, text: 'sudo systemctl restart nginx', enter: true });
    expect(said).toMatchObject({ ok: false, text: expect.stringMatching(/^Not typed\. The person said no: changes more of the server than the project: sudo/) as string });
    // The line typed and not entered is what Enter enters.
    await call('type', { terminal: 1, text: 'rm -rf src' });
    expect((await call('press', { terminal: 1, key: 'enter' })).ok).toBe(false);
    expect(asked.map(({ why, on, dangers }) => [why.split(':')[0], on?.name, dangers?.map(({ kind }) => kind)])).toEqual([
      ['changes more of the server than the project', 'web-1', undefined],
      ['cannot be taken back', 'web-1', ['delete']],
    ]);
    expect(existsSync(join(its.folder, 'src/a.txt'))).toBe(true);
    await call('press', { terminal: 1, key: 'ctrl+u' });
    turn('read-only');
    expect(await call('type', { terminal: 1, text: 'touch other', enter: true })).toMatchObject({ ok: false, text: 'Not typed. Read-only: terminals are only read now.' });
    expect(await call('open', {})).toMatchObject({ ok: false, text: 'Not opened. Read-only: terminals are only read now.' });
    turn('careful');
    await call('type', { terminal: 1, text: 'touch other', enter: true });
    expect(asked.at(-1)!.why).toBe('run: touch other');
  }, atLeast(30_000));

  it('in a shell run in it, and in a program: the same is asked, words that are no command go in', async () => {
    const { asked, call, its } = setup();
    writeFileSync(join(its.folder, 'box.mjs'), "process.stdin.on('data', (d) => console.log('took ' + d.toString().trim()));\n");
    await call('open', { command: 'sh' });
    await call('type', { terminal: 1, text: 'systemctl stop nginx', enter: true });
    expect(asked.at(-1)!.why).toBe('changes more of the server than the project: systemctl stop nginx');
    await call('type', { terminal: 1, text: 'exit', enter: true });
    await call('type', { terminal: 1, text: `${node} box.mjs`, enter: true });
    asked.length = 0;
    const took = await call('type', { terminal: 1, text: "don't stop; look at the price page", enter: true });
    expect(took.text).toContain("took don't stop");
    expect(asked).toEqual([]);
    await call('type', { terminal: 1, text: 'git push origin main', enter: true });
    expect(asked.at(-1)!.why).toBe('reaches beyond the server: git push origin main');
  }, atLeast(30_000));

  it('opened with a command, in a folder, under a name; a folder that is not there, and a server out of reach, are said', async () => {
    const { asked, call, its, terminals } = setup();
    const opened = await call('open', { command: 'cat a.txt', cwd: 'src', name: 'log' });
    expect(opened.text).toMatch(/^Opened terminal 1 on web-1\.[^]*in src[^]*one/);
    expect(terminals.list()[0]!.view()).toMatchObject({ name: 'log', cwd: join(its.folder, 'src') });
    expect(await call('open', { cwd: '/nowhere' })).toEqual({ ok: false, text: 'Not opened: there is no folder /nowhere.' });
    expect(await call('open', { command: 'systemctl restart nginx' })).toMatchObject({ ok: false, text: expect.stringContaining('changes more of the server') as string });
    expect(asked).toHaveLength(1);
    its.down('ssh: connect to host 192.0.2.9 port 22: Connection refused');
    its.cut();
    expect(await call('open', {})).toEqual({ ok: false, text: 'Not opened: web-1 cannot be reached: ssh: connect to host 192.0.2.9 port 22: Connection refused.' });
    // The one that was open ended with its connection.
    await terminals.list()[0]!.settled({ until: () => false, maxMs: patience(25_000, 5000) });
    expect(terminals.list()[0]!.exited).toBeDefined();
  }, atLeast(30_000));
});

describe.skipIf(process.platform === 'win32')('what runs there', () => {
  it('goes through whatever shell the account has as it is', () => {
    const shells = ['/bin/sh', '/bin/bash', '/bin/zsh', '/bin/csh', '/bin/tcsh', '/usr/bin/fish', '/opt/homebrew/bin/fish', '/bin/dash'].filter((path) => existsSync(path));
    expect(shells.length).toBeGreaterThan(1);
    const text = `it's "$HOME" \`x\` \\n %s ! 页\n* ~ {a,b}`;
    for (const shell of shells) expect(execFileSync(shell, ['-c', inAnyShell(`printf '%s' '${text.replaceAll("'", `'\\''`)}'`)], { encoding: 'utf8' }), shell).toBe(text);
  });

  it('the person’s own shell, as a login, in that folder; where it is gone, in their own', async () => {
    const base = realpathSync(mkdtempSync(join(tmpdir(), 'sccode-farterm-')));
    made.push(base);
    const folder = join(base, "the client's shop");
    mkdirSync(folder);
    const shell = join(base, 'shell');
    writeFileSync(shell, '#!/bin/sh\necho "args $*"; pwd > "$HOME/stood"; exec cat\n', { mode: 0o755 });
    const terminals = new Terminals();
    tables.push(terminals);
    const start = (at: string) => terminals.open({ project: base, cwd: at, on: { server: 'web-1' }, by: 'person', name: 'web-1', shell: 'sh', confined: false, start: { argv: ['/bin/sh', '-c', personsThere(at)], env: terminalEnvironment({ PATH: process.env['PATH'], HOME: base, SHELL: shell }) } });
    const one = start(folder);
    await one.settled({ until: () => one.screen.text().join('\n').includes('args -l'), maxMs: patience(25_000, 5000) });
    expect(readFileSync(join(base, 'stood'), 'utf8').trim()).toBe(folder);
    expect(one.view()).toMatchObject({ on: 'web-1', cwd: folder, name: 'web-1' });
    const other = start(join(base, 'gone'));
    await other.settled({ until: () => other.screen.text().join('\n').includes('args -l'), maxMs: patience(25_000, 5000) });
    expect(other.screen.text().join('\n')).toMatch(/gone/);
    expect(other.exited).toBeUndefined();
  });

  it('the agent’s where there is no bash: sh, which does not say what runs in it', async () => {
    const terminals = new Terminals();
    tables.push(terminals);
    const base = realpathSync(mkdtempSync(join(tmpdir(), 'sccode-farterm-')));
    made.push(base);
    const its = terminals.open({ project: base, cwd: base, on: { server: 'web-1' }, by: 'agent', session: 's', shell: 'sh', confined: false, start: { argv: ['/bin/sh', '-c', agentsThere({ folder: base, bash: false, env: { SHOP: "ana's" } })], env: terminalEnvironment({ PATH: process.env['PATH'], HOME: base }) } });
    await its.settled({ until: () => its.screen.text().join('').includes('$'), maxMs: patience(25_000, 5000) });
    its.enter('echo "$SHOP in $PWD"\r');
    await its.settled({ until: () => its.screen.text().join('\n').includes(`ana's in ${base}`), maxMs: patience(25_000, 5000) });
    expect(its.screen.text().join('\n')).toContain(`ana's in ${base}`);
    expect(its.screen.at).toBe('unknown');
  });
});
