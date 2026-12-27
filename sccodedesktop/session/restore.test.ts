/** An undo said before it is done, and done as it was said. */

import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { check } from '@sccode/home/format';
import { openHome } from '@sccode/home/store';
import { real, type Confinement } from '@sccode/hands';
import type { Answer, Model, Request } from '@sccode/kernel';

import { APP_SEED, openSession, type Session } from './session.ts';
import type { UndoPlan } from './restore.ts';
import { openSnapshots } from './snapshot.ts';
import { posixShell, until } from './testing.ts';

const made: string[] = [];
const open: Session[] = [];
afterAll(async () => {
  for (const session of open) await session.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const calls = (...all: { tool: string; args: unknown }[]): Answer => ({ said: [], calls: all, cost: {}, finish: 'calls' });
const run = (command: string): Answer => calls({ tool: 'shell', args: { command } });
const done: Answer = { said: [{ type: 'text', text: 'Done.' }], calls: [], cost: {}, finish: 'end' };

function setup(answers: (Answer | ((request: Request) => Promise<Answer>))[], files: Readonly<Record<string, string>> = {}, snapshots?: false) {
  const root = mkdtempSync(join(tmpdir(), 'sccode-restore-'));
  made.push(root);
  const home = openHome(join(root, '.sccode'), APP_SEED);
  const project = real(join(root, 'project'));
  mkdirSync(project);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(project, path)), { recursive: true });
    writeFileSync(join(project, path), content);
  }
  const model: Model = {
    async ask(request) {
      const next = answers.shift();
      if (next === undefined) throw new Error('the script ran out');
      return typeof next === 'function' ? next(request) : next;
    },
  };
  // A turn goes on without the first snapshot after a while, and its undo then knows of no command: here it is waited for, however busy the computer is.
  const patient = openSnapshots(join(root, 'snapshots'), project, { firstMs: 60_000, waitMs: 60_000 });
  const session = openSession({ home, project, model, confinement: notShutIn, shell: posixShell, env: process.env, timeZone: 'UTC', snapshots: snapshots ?? patient });
  open.push(session);
  const at = (path: string): string => join(project, path);
  const read = (path: string): string => readFileSync(at(path), 'utf8');
  /** Each file of a plan in one line. */
  const told = (plan: UndoPlan): string[] => plan.files.map((file) => `${file.path.slice(project.length + 1).replaceAll('\\', '/')}: ${file.does}, turn ${file.turns.join(' and ')}${file.byCommand === true ? ', a command' : ''}${file.unsure === true ? ', unsure' : ''}${file.kept === undefined ? '' : `, kept: ${file.kept}`}`);
  return { project, session, at, read, told };
}

describe('an undo, before it is done', () => {
  it('says each file, what putting it back does, whose change it was, and which will be left and why; nothing is touched', async () => {
    const { session, at, read, told } = setup(
      [run('echo 1 > a.txt'), done, calls({ tool: 'write', args: { path: 'b.txt', content: 'b\n' } }, { tool: 'shell', args: { command: 'echo made > c.txt; rm d.txt; echo 2 > e.txt; echo 2 > f.txt' } }), done, run('echo 3 > a.txt'), done],
      { 'd.txt': 'd\n', 'e.txt': '1\n', 'f.txt': '1\n' },
    );
    await session.send('one');
    await session.send('two');
    await session.send('three');
    writeFileSync(at('e.txt'), 'by hand\n');
    rmSync(at('f.txt'));
    const record = session.lines().length;
    const plan = await session.planUndo(1);
    expect(plan).toMatchObject({ to: 1, from: 3, turns: [2, 3] });
    expect(told(plan)).toEqual([
      'a.txt: restore, turn 3, a command',
      'b.txt: remove, turn 2',
      'c.txt: remove, turn 2, a command',
      'd.txt: recreate, turn 2, a command',
      'e.txt: restore, turn 2, a command, kept: changed',
      'f.txt: restore, turn 2, a command, kept: gone',
    ]);
    expect(plan.partial).toBeUndefined();
    expect(session.lines()).toHaveLength(record);
    expect(read('a.txt')).toBe('3\n');
    // Done, it does what it said.
    const undone = await session.undo(1, [at('f.txt')]);
    expect(undone.restored).toEqual([at('a.txt'), at('b.txt'), at('c.txt'), at('d.txt'), at('f.txt')]);
    expect(undone.kept).toEqual([{ path: at('e.txt'), why: 'it was changed after the agent last changed it', reason: 'changed' }]);
    expect(session.lines().at(-1)).toMatchObject({ kind: 'undo', to: 1, kept: [{ path: at('e.txt'), why: 'changed' }] });
    expect([read('a.txt'), read('d.txt'), read('e.txt'), read('f.txt')]).toEqual(['1\n', 'd\n', 'by hand\n', '1\n']);
    expect(existsSync(at('b.txt')) || existsSync(at('c.txt'))).toBe(false);
    expect(check(session.lines()).broken).toEqual([]);
  });

  it('an undo is undone the same way: back to the turn it stood at, said first', async () => {
    const { session, at, read, told } = setup([run('echo 1 > a.txt'), done, run('echo 2 > a.txt; echo n > n.txt'), done]);
    await session.send('one');
    await session.send('two');
    await session.undo(1);
    expect(existsSync(at('n.txt'))).toBe(false);
    const plan = await session.planUndo(2);
    expect(plan).toMatchObject({ to: 2, from: 1, turns: [], returning: [2] });
    expect(told(plan)).toEqual(['a.txt: restore, turn 2, a command', 'n.txt: recreate, turn 2, a command']);
    await session.undo(2);
    expect([read('a.txt'), read('n.txt')]).toEqual(['2\n', 'n\n']);
  });

  it('a file that is already as it should be needs nothing, and is not said to be kept', async () => {
    const { session, at, told } = setup([run('echo 2 > a.txt; echo 2 > b.txt'), done], { 'a.txt': '1\n', 'b.txt': '1\n' });
    await session.send('one');
    writeFileSync(at('a.txt'), '1\n');
    expect(told(await session.planUndo(0))).toEqual(['b.txt: restore, turn 1, a command']);
    expect(await session.undo(0)).toEqual({ restored: [at('b.txt')], kept: [] });
  });

  // On Windows a file that a program has open does not go; here, one in a folder nothing may be taken from.
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('a file that cannot be taken away stays, and is said; the others go back, and the undo is in the record', async () => {
    const { session, at, read } = setup([run('mkdir held; echo 1 > held/new.txt; echo 2 > z.txt'), done], { 'z.txt': '1\n' });
    await session.send('one');
    chmodSync(at('held'), 0o555);
    try {
      const undone = await session.undo(0);
      expect(undone.restored).toEqual([at('z.txt')]);
      expect(undone.kept).toMatchObject([{ path: at('held/new.txt'), reason: 'refused' }]);
    } finally {
      chmodSync(at('held'), 0o755);
    }
    expect(read('z.txt')).toBe('1\n');
    expect(session.lines().at(-1)).toMatchObject({ kind: 'undo', to: 0, kept: [{ path: at('held/new.txt'), why: 'refused' }] });
  });

  it('while a turn runs: what it has done so far is in it, and it says the turn will be stopped', async () => {
    let go!: () => void;
    const held = new Promise<Answer>((then) => (go = () => then(done)));
    const { session, told } = setup([done, run('echo 1 > a.txt'), () => held]);
    // A session's first picture of the files is waited for only shortly: on a busy computer that turn has none.
    await session.send('one');
    const turn = session.send('two');
    try {
      while (!session.lines().some((line) => line.kind === 'result')) await new Promise((wait) => setTimeout(wait, 20));
      const plan = await session.planUndo(1);
      expect(plan.running).toBe(true);
      expect(told(plan)).toEqual(['a.txt: remove, turn 2, a command']);
    } finally {
      go();
      await turn;
    }
  });

  it('without snapshots: only what the hands recorded, and it says so', async () => {
    const { session, told } = setup([calls({ tool: 'write', args: { path: 'a.txt', content: 'a\n' } }, { tool: 'shell', args: { command: 'echo b > b.txt' } }), done], {}, false);
    await session.send('one');
    const plan = await session.planUndo(0);
    expect(told(plan)).toEqual(['a.txt: remove, turn 1']);
    expect(plan.partial).toEqual({ turns: [1], why: 'snapshots are off for this session' });
    await expect(session.planUndo(7)).rejects.toThrow('there is no turn 7');
  });
});

describe('files too big for a snapshot', () => {
  const film = (name: string): string => `head -c 10000001 /dev/zero > ${name}`;
  it('made in the turns taken back stay, and are said; those there before are not', async () => {
    const { session, at, told } = setup([run(`mkdir -p old && ${film('old/before.bin')}`), done, run(`${film('old/film.bin')}; ${film('gone.bin')}; echo 1 > a.txt`), done, run('echo'), done]);
    for (const turn of ['one', 'two', 'three']) await session.send(turn);
    rmSync(at('gone.bin'));
    const plan = await session.planUndo(1);
    expect([told(plan), plan.partial]).toEqual([['a.txt: remove, turn 2, a command'], undefined]);
    expect(plan.tooBig).toEqual([{ path: at('old/film.bin'), bytes: 10_000_001 }]);
    expect((await session.undo(1)).restored).toEqual([at('a.txt')]);
    expect(existsSync(at('old/film.bin'))).toBe(true);
    // Bringing the turn back does nothing to it, and says nothing of it.
    expect((await session.planUndo(3)).tooBig).toBeUndefined();
  }, 60_000);

  it('are known while the turn that makes them still runs', async () => {
    let go!: () => void;
    const held = new Promise<Answer>((then) => (go = () => then(done)));
    const { session, at } = setup([run(film('film.bin')), () => held]);
    const turn = session.send('one');
    while (!session.lines().some((line) => line.kind === 'result')) await new Promise((wait) => setTimeout(wait, 20));
    expect((await session.planUndo(0)).tooBig).toEqual([{ path: at('film.bin'), bytes: 10_000_001 }]);
    go();
    await turn;
  }, 60_000);
});

describe('what a file is besides its contents', () => {
  it.skipIf(process.platform === 'win32')('comes back too: that it can be run, that it is a link', async () => {
    const { session, at, read, told } = setup([run('rm go.sh link; chmod +x plain.sh; echo x > made && ln -s made other'), done], { 'go.sh': 'go\n', 'plain.sh': 'plain\n', 'target.txt': 't\n' });
    chmodSync(at('go.sh'), 0o755);
    symlinkSync('target.txt', at('link'));
    await session.send('one');
    expect(told(await session.planUndo(0))).toEqual(['go.sh: recreate, turn 1, a command', 'link: recreate, turn 1, a command', 'made: remove, turn 1, a command', 'other: remove, turn 1, a command', 'plain.sh: restore, turn 1, a command']);
    const undone = await session.undo(0);
    expect(undone.kept).toEqual([]);
    expect(statSync(at('go.sh')).mode & 0o111).toBe(0o111);
    expect(statSync(at('plain.sh')).mode & 0o111).toBe(0);
    expect(lstatSync(at('link')).isSymbolicLink()).toBe(true);
    expect(readlinkSync(at('link'))).toBe('target.txt');
    expect(read('link')).toBe('t\n');
    expect(existsSync(at('other')) || existsSync(at('made'))).toBe(false);
  });
});

// Windows has no such permissions, and an administrator is stopped by none.
describe.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('files that cannot be looked at', () => {
  const FILES = { 'shut/a.txt': '1\n', 'shut/deep/gone.txt': 'gone\n', 'b.txt': '1\n', 'z.txt': '1\n' };
  const names = ['shut/a.txt', 'shut/deep/gone.txt', 'shut/new.txt'];

  it('in a folder that is shut: each is left and said, asked for or not; the others go back, and the undo is in the record', async () => {
    const { session, at, read } = setup([run('echo 2 > shut/a.txt; rm shut/deep/gone.txt; echo n > shut/new.txt; echo 2 > b.txt; echo 2 > z.txt'), done], FILES);
    await session.send('one');
    const left = names.map((name) => ({ path: at(name), why: expect.any(String), reason: 'refused' }));
    for (const force of [[], names.map(at)]) {
      chmodSync(at('shut'), 0o000);
      try {
        expect(await session.undo(0, force)).toEqual({ restored: [at('b.txt'), at('z.txt')], kept: left });
      } finally {
        chmodSync(at('shut'), 0o755);
      }
      expect(session.lines().at(-1)).toMatchObject({ kind: 'undo', restored: [at('b.txt'), at('z.txt')], kept: names.map((name) => ({ path: at(name), why: 'refused' })) });
      expect([read('b.txt'), read('z.txt'), read('shut/a.txt'), read('shut/new.txt')]).toEqual(['1\n', '1\n', '2\n', 'n\n']);
      // What stayed is as that turn left it.
      expect(await session.undo(1)).toEqual({ restored: [at('b.txt'), at('z.txt')], kept: [] });
    }
    expect((await session.undo(0)).kept).toEqual([]);
    expect([read('shut/a.txt'), read('shut/deep/gone.txt'), existsSync(at('shut/new.txt'))]).toEqual(['1\n', 'gone\n', false]);
    expect(check(session.lines()).broken).toEqual([]);
  });

  it('one that is itself shut: left and said, and put back when they say so', async () => {
    const { session, at, read } = setup([run('echo 2 > a.txt; echo 2 > b.txt'), done], { 'a.txt': '1\n', 'b.txt': '1\n' });
    await session.send('one');
    chmodSync(at('a.txt'), 0o000);
    expect(await session.undo(0)).toEqual({ restored: [at('b.txt')], kept: [{ path: at('a.txt'), why: expect.any(String), reason: 'refused' }] });
    await session.undo(1);
    expect(await session.undo(0, [at('a.txt')])).toEqual({ restored: [at('a.txt'), at('b.txt')], kept: [] });
    expect(read('a.txt')).toBe('1\n');
  });

  it('without snapshots too', async () => {
    const write = (path: string): { tool: string; args: unknown } => ({ tool: 'write', args: { path, content: '2\n' } });
    const { session, at, read } = setup([calls(write('shut/new.txt'), write('z.txt')), done], { 'shut/a.txt': '1\n' }, false);
    await session.send('one');
    chmodSync(at('shut'), 0o000);
    try {
      expect(await session.undo(0)).toMatchObject({ restored: [at('z.txt')], kept: [{ path: at('shut/new.txt'), reason: 'refused' }] });
    } finally {
      chmodSync(at('shut'), 0o755);
    }
    expect(read('shut/new.txt')).toBe('2\n');
  });
});

describe('a file and a folder, one put in the place of the other', () => {
  const toFolder = run('rm docs && mkdir -p docs/deep && echo 1 > docs/one.txt && echo 2 > docs/deep/two.txt');
  const toFile = run('rm -r docs && echo new > docs');
  const FOLDER = { 'docs/one.txt': '1\n', 'docs/deep/two.txt': '2\n' };

  it('a folder where a file was: it goes with all that was made in it, and the file is back; undone and done again too', async () => {
    const { session, at, read, told } = setup([toFolder, done], { docs: 'one file\n' });
    await session.send('one');
    expect(told(await session.planUndo(0))).toEqual(['docs: recreate, turn 1, a command', 'docs/deep/two.txt: remove, turn 1, a command', 'docs/one.txt: remove, turn 1, a command']);
    const all = [at('docs'), at('docs/deep/two.txt'), at('docs/one.txt')];
    expect(await session.undo(0)).toEqual({ restored: all, kept: [] });
    expect(read('docs')).toBe('one file\n');
    expect(session.lines().at(-1)).toMatchObject({ kind: 'undo', restored: all });
    expect(await session.undo(1)).toEqual({ restored: all, kept: [] });
    expect([read('docs/one.txt'), read('docs/deep/two.txt')]).toEqual(['1\n', '2\n']);
    // What the system leaves in a folder that was looked at is nobody's.
    writeFileSync(at('docs/.DS_Store'), 'seen');
    expect(await session.undo(0)).toEqual({ restored: all, kept: [] });
    expect(read('docs')).toBe('one file\n');
    expect(check(session.lines()).broken).toEqual([]);
  });

  it('a file where a folder was: the folder is back with all that was in it; undone and done again too', async () => {
    const { session, at, read, told } = setup([toFile, done], FOLDER);
    await session.send('one');
    expect(told(await session.planUndo(0))).toEqual(['docs: remove, turn 1, a command', 'docs/deep/two.txt: recreate, turn 1, a command', 'docs/one.txt: recreate, turn 1, a command']);
    const all = [at('docs'), at('docs/deep/two.txt'), at('docs/one.txt')];
    expect(await session.undo(0)).toEqual({ restored: all, kept: [] });
    expect([read('docs/one.txt'), read('docs/deep/two.txt')]).toEqual(['1\n', '2\n']);
    expect(await session.undo(1)).toEqual({ restored: all, kept: [] });
    expect(read('docs')).toBe('new\n');
    expect(await session.undo(0)).toEqual({ restored: all, kept: [] });
    expect([read('docs/one.txt'), read('docs/deep/two.txt')]).toEqual(['1\n', '2\n']);
  });

  it('a folder the person has put something of their own in stays with it, asked for or not; the file that has no place is said, and is back once the folder is free', async () => {
    const { session, at, read, told } = setup([toFolder, done], { docs: 'one file\n' });
    await session.send('one');
    writeFileSync(at('docs/deep/mine.md'), 'their words\n');
    expect(told(await session.planUndo(0))).toEqual(['docs: recreate, turn 1, a command, kept: changed', 'docs/deep/two.txt: remove, turn 1, a command', 'docs/one.txt: remove, turn 1, a command']);
    const made = [at('docs/deep/two.txt'), at('docs/one.txt')];
    expect(await session.undo(0)).toEqual({ restored: made, kept: [{ path: at('docs'), why: expect.any(String), reason: 'changed' }] });
    expect([read('docs/deep/mine.md'), existsSync(at('docs/one.txt'))]).toEqual(['their words\n', false]);
    // The folder stands: there is no file to take away.
    expect(await session.undo(1)).toEqual({ restored: made, kept: [] });
    expect(await session.undo(0, [at('docs')])).toEqual({ restored: made, kept: [{ path: at('docs'), why: 'a folder with other files in it is in its place', reason: 'refused' }] });
    expect(read('docs/deep/mine.md')).toBe('their words\n');
    await session.undo(1);
    rmSync(at('docs/deep/mine.md'));
    expect((await session.undo(0)).kept).toEqual([]);
    expect(read('docs')).toBe('one file\n');
  });

  it('a file the person has written in since stays; those of the folder have no place then, and are said; it goes when they say so', async () => {
    const { session, at, read } = setup([toFile, done], FOLDER);
    await session.send('one');
    writeFileSync(at('docs'), 'their words\n');
    const inside = [at('docs/deep/two.txt'), at('docs/one.txt')];
    expect(await session.undo(0)).toMatchObject({ restored: [], kept: [{ path: at('docs'), reason: 'changed' }, ...inside.map((path) => ({ path, why: 'a file is in the place of its folder', reason: 'refused' }))] });
    expect(read('docs')).toBe('their words\n');
    await session.undo(1);
    expect(await session.undo(0, [at('docs')])).toEqual({ restored: [at('docs'), ...inside], kept: [] });
    expect([read('docs/one.txt'), read('docs/deep/two.txt')]).toEqual(['1\n', '2\n']);
  });
});

describe('many files', () => {
  it('a command that rewrote hundreds: all of them back, in a moment', async () => {
    const files = Object.fromEntries(Array.from({ length: 150 }, (_, i) => [`f${String(i)}.txt`, `${String(i)}\n`]));
    const { session, read } = setup([run('for f in f*.txt; do echo changed > $f; done'), done], files);
    await session.send('rewrite');
    const started = performance.now();
    expect((await session.planUndo(0)).files).toHaveLength(150);
    // One git for all of them, not one for each: generous, other work shares this computer.
    expect(performance.now() - started).toBeLessThan(2000);
    expect((await session.undo(0)).restored).toHaveLength(150);
    expect([read('f0.txt'), read('f149.txt')]).toEqual(['0\n', '149\n']);
  }, 60_000);

  it('a file something else changed while the turn ran only its own hands is left, and said; ticked, it goes too', async () => {
    const { session, at, read, told } = setup([
      calls({ tool: 'write', args: { path: 'mine.txt', content: 'mine\n' } }),
      async () => {
        writeFileSync(at('theirs.txt'), 'from their editor\n');
        return done;
      },
    ]);
    await session.send('one');
    const plan = await session.planUndo(0);
    expect(told(plan)).toEqual(['mine.txt: remove, turn 1', 'theirs.txt: remove, turn 1, a command, kept: others']);
    expect((await session.undo(0)).kept).toMatchObject([{ reason: 'others' }]);
    expect(existsSync(at('mine.txt'))).toBe(false);
    expect(read('theirs.txt')).toBe('from their editor\n');
  });

  it('a command left running from before may have changed it: it goes with the rest, and that it still runs is said', async () => {
    const { session, at, told } = setup([
      calls({ tool: 'shell', args: { command: 'until [ -e ../go ]; do sleep 0.05; done; echo late > late.txt; sleep 20', background: true } }),
      done,
      async () => {
        // The question is asked while the picture of the turn's beginning is still being taken: what is written before it is there is not the turn's.
        await until(() => session.lines().some((line) => line.kind === 'snapshot' && line.turn === 2 && line.edge === 'start'));
        writeFileSync(at('../go'), '');
        await until(() => existsSync(at('late.txt')));
        return done;
      },
    ]);
    await session.send('one');
    await session.send('two');
    const plan = await session.planUndo(1);
    expect(plan.jobs).toMatchObject([{ session: session.id, job: 'c1.1', command: expect.stringContaining('late.txt') as unknown }]);
    expect(told(plan)).toEqual(['late.txt: remove, turn 2, a command']);
  });
});

describe('whose a change was, in a turn that ran commands', () => {
  const background = (command: string, wake = false): Answer => calls({ tool: 'shell', args: { command, background: true, wake } });
  const pause = (ms: number): Promise<void> => new Promise((wait) => setTimeout(wait, ms));

  it('a file written while none of them ran is left, new or changed; what they wrote goes', async () => {
    const { session, at, read, told } = setup(
      [
        run('echo made > made.txt; echo 2 > old.txt'),
        async () => {
          await pause(150);
          writeFileSync(at('theirs.md'), 'from their editor\n');
          writeFileSync(at('plan.md'), 'their words\n');
          await pause(150);
          return run('echo again > again.txt; ls');
        },
        done,
      ],
      { 'old.txt': '1\n', 'plan.md': 'before\n' },
    );
    await session.send('one');
    const plan = await session.planUndo(0);
    expect(told(plan)).toEqual([
      'again.txt: remove, turn 1, a command',
      'made.txt: remove, turn 1, a command',
      'old.txt: restore, turn 1, a command',
      'plan.md: restore, turn 1, a command, kept: others',
      'theirs.md: remove, turn 1, a command, kept: others',
    ]);
    expect((await session.undo(0)).kept.map((file) => file.why)).toEqual(['it was written while no command of this session ran', 'it was written while no command of this session ran']);
    expect([read('old.txt'), read('plan.md'), read('theirs.md')]).toEqual(['1\n', 'their words\n', 'from their editor\n']);
    expect(existsSync(at('made.txt')) || existsSync(at('again.txt'))).toBe(false);
  });

  it('while a command ran for long it cannot be told: a new file it does not name is left, a changed one goes back unless the person keeps it', async () => {
    const { session, at, read, told } = setup(
      [
        background('echo out > named.txt; sleep 30'),
        async () => {
          while (!existsSync(at('named.txt'))) await pause(20);
          writeFileSync(at('new.md'), 'whose?\n');
          writeFileSync(at('a.md'), 'whose?\n');
          writeFileSync(at('b.md'), 'whose?\n');
          return calls({ tool: 'write', args: { path: 'mine.txt', content: 'mine\n' } });
        },
        done,
      ],
      { 'a.md': 'a\n', 'b.md': 'b\n' },
    );
    await session.send('one');
    expect(told(await session.planUndo(0))).toEqual([
      'a.md: restore, turn 1, a command, unsure',
      'b.md: restore, turn 1, a command, unsure',
      'mine.txt: remove, turn 1',
      'named.txt: remove, turn 1, a command',
      'new.md: remove, turn 1, a command, kept: unclear',
    ]);
    const undone = await session.undo(0, [], { keep: [at('b.md')] });
    expect(undone.restored).toEqual([at('a.md'), at('mine.txt'), at('named.txt')]);
    expect(undone.kept).toEqual([
      { path: at('b.md'), why: 'the person kept it', reason: 'asked' },
      { path: at('new.md'), why: 'whether a command of this session made it cannot be told', reason: 'unclear' },
    ]);
    expect(session.lines().at(-1)).toMatchObject({ kind: 'undo', kept: [{ why: 'asked' }, { why: 'unclear' }] });
    expect([read('a.md'), read('b.md'), read('new.md')]).toEqual(['a\n', 'whose?\n', 'whose?\n']);
    expect(check(session.lines()).broken).toEqual([]);
  });

  it('a file the agent wrote and something else changed after it, in the same turn, is left', async () => {
    const { session, at, told } = setup([
      calls({ tool: 'write', args: { path: 'a.txt', content: 'the agent\n' } }, { tool: 'write', args: { path: 'b.txt', content: 'the agent\n' } }),
      async () => {
        writeFileSync(at('a.txt'), 'the agent, and the person\n');
        return done;
      },
    ]);
    await session.send('one');
    expect(told(await session.planUndo(0))).toEqual(['a.txt: remove, turn 1, kept: changed', 'b.txt: remove, turn 1']);
  });

  it('a file someone changed between two turns that changed it holds their words too: it is left', async () => {
    const { session, at, read, told } = setup([run('echo one > a.txt; echo one > b.txt'), done, run('echo two >> a.txt; echo two >> b.txt'), done], { 'a.txt': '0\n', 'b.txt': '0\n' });
    await session.send('one');
    writeFileSync(at('a.txt'), 'one\ntheirs\n');
    await session.send('two');
    expect(read('a.txt')).toBe('one\ntheirs\ntwo\n');
    expect(told(await session.planUndo(0))).toEqual(['a.txt: restore, turn 1 and 2, a command, kept: changed', 'b.txt: restore, turn 1 and 2, a command']);
    // Going back over the second turn alone takes nothing of it.
    expect(told(await session.planUndo(1))).toEqual(['a.txt: restore, turn 2, a command', 'b.txt: restore, turn 2, a command']);
  });

  it('what a member wrote is known from its own record, whatever else ran meanwhile', async () => {
    const { session, told } = setup([
      background('sleep 30'),
      calls({ tool: 'member', args: { task: 'write it', name: 'helper' } }),
      calls({ tool: 'write', args: { path: 'member.txt', content: 'by the member\n' } }),
      done,
      done,
    ]);
    await session.send('one');
    expect(told(await session.planUndo(0))).toEqual(['member.txt: remove, turn 1, a command']);
  });

  it('commands left running are stopped first when the person says so; none of them begins a turn, and the model hears only of those it still knows', async () => {
    const heard: string[] = [];
    const { session, at, told } = setup([background('sleep 30 # known'), done, background('while :; do echo x >> log.txt; sleep 0.05; done', true), done, () => {
      heard.push(...session.lines().slice(session.lines().findLastIndex((line) => line.kind === 'turn-start')).flatMap((line) => (line.kind === 'said' && line.who === 'app' ? [line.text ?? ''] : [])));
      return Promise.resolve(done);
    }]);
    await session.send('one');
    await session.send('two');
    while (!existsSync(at('log.txt'))) await pause(20);
    const plan = await session.planUndo(1);
    expect(plan.jobs?.map(({ job }) => job)).toEqual(['c1.1', 'c2.1']);
    // Only the first of its lines was there when the turn ended, or none: what it wrote since is a change made after it.
    expect(told(plan).filter((file) => !file.startsWith('log.txt'))).toEqual([]);
    await session.undo(1, [at('log.txt')], { stop: plan.jobs!.map(({ session: of, job }) => ({ session: of, job })) });
    expect(session.jobs()).toBe(0);
    expect(session.running).toBe(false);
    await pause(200);
    expect(session.running).toBe(false);
    expect(session.lines().at(-1)).toMatchObject({ kind: 'undo', to: 1 });
    await session.send('three');
    expect(heard.join('\n')).toContain('Background job c1.1 was stopped (by the person)');
    expect(heard.join('\n')).not.toContain('c2.1');
  }, 60_000);

  it('an undo undone brings back what it took away, whatever the times of the files are then', async () => {
    const { session, at, read, told } = setup(
      [
        background('sleep 30'),
        async () => {
          writeFileSync(at('a.md'), 'whose?\n');
          writeFileSync(at('new.md'), 'whose?\n');
          return done;
        },
      ],
      { 'a.md': 'a\n' },
    );
    await session.send('one');
    await session.undo(0, [at('new.md')]);
    expect(told(await session.planUndo(1))).toEqual(['a.md: restore, turn 1, a command', 'new.md: recreate, turn 1, a command']);
    await session.undo(1);
    expect([read('a.md'), read('new.md')]).toEqual(['whose?\n', 'whose?\n']);
  });

  describe('what the hands wrote, with no command near it', () => {
    const wrote = (path: string, content: string): Answer => calls(...(path in files ? [{ tool: 'read', args: { path } }] : []), { tool: 'write', args: { path, content } });
    const files = { 'a.md': 'a\n', 'b.md': 'b\n' };
    const setOut = () => setup([wrote('a.md', 'a2\n'), wrote('new-a.md', 'n\n'), done, wrote('b.md', 'b2\n'), wrote('new-b.md', 'n\n'), done, wrote('c.md', 'c\n'), done], files);

    it('taken back turn by turn, and brought back at once: all of it is there again', async () => {
      const { session, at, read, told } = setOut();
      await session.send('one');
      await session.send('two');
      expect((await session.undo(1)).kept).toEqual([]);
      expect((await session.undo(0)).kept).toEqual([]);
      expect([read('a.md'), read('b.md'), existsSync(at('new-a.md')), existsSync(at('new-b.md'))]).toEqual(['a\n', 'b\n', false, false]);
      expect(told(await session.planUndo(2))).toEqual(['a.md: restore, turn 1', 'b.md: restore, turn 2', 'new-a.md: recreate, turn 1', 'new-b.md: recreate, turn 2']);
      expect((await session.undo(2)).kept).toEqual([]);
      expect(['a.md', 'b.md', 'new-a.md', 'new-b.md'].map(read)).toEqual(['a2\n', 'b2\n', 'n\n', 'n\n']);
    });

    it('taken back, another turn after that, and then back to it: it is there again, and what that turn did is not', async () => {
      const { session, at, read, told } = setOut();
      await session.send('one');
      await session.send('two');
      await session.undo(1);
      await session.send('three');
      expect(told(await session.planUndo(2))).toEqual(['b.md: restore, turn 2', 'c.md: remove, turn 3', 'new-b.md: recreate, turn 2']);
      expect((await session.undo(2)).kept).toEqual([]);
      expect([read('b.md'), read('new-b.md'), existsSync(at('c.md'))]).toEqual(['b2\n', 'n\n', false]);
    });

    it('taken back, written in by the person, and changed by another turn: back at the first, what they wrote would go, and it is asked about', async () => {
      const { session, at, read, told } = setup([wrote('a.md', 'A\n2\n3\n'), done, wrote('a.md', '1\n2\nmine\nC\n'), done], { 'a.md': '1\n2\n3\n' });
      await session.send('one');
      await session.undo(0);
      writeFileSync(at('a.md'), '1\n2\nmine\n');
      await session.send('two');
      expect(told(await session.planUndo(1))).toEqual(['a.md: restore, turn 1 and 2, kept: changed']);
      await session.undo(1);
      expect(read('a.md')).toBe('1\n2\nmine\nC\n');
    });

    it('taken back, and written by the person since in the same way it was before: that is theirs, and is left', async () => {
      const { session, at, read, told } = setOut();
      await session.send('one');
      await session.send('two');
      await session.undo(1);
      writeFileSync(at('b.md'), 'mine\n');
      expect(told(await session.planUndo(2))).toEqual(['b.md: restore, turn 2, kept: changed', 'new-b.md: recreate, turn 2']);
      await session.undo(2);
      expect(read('b.md')).toBe('mine\n');
    });
  });

  it('a member\'s background command is among those still running, by its name, and is stopped the same way', async () => {
    // The two are asked at the same time: each answer is for who asks.
    const next = async (request: Request): Promise<Answer> => (request.messages[0]?.role === 'user' && request.messages[0].who === 'lead' && request.messages.length === 1 ? background('sleep 30', true) : done);
    const { session } = setup([calls({ tool: 'member', args: { task: 'serve', name: 'helper', wait: false } }), ...Array.from({ length: 6 }, () => next)]);
    await session.send('one');
    const plan = async () => (await session.planUndo(0)).jobs ?? [];
    while ((await plan()).length === 0 || session.members().some((one) => one.working)) await pause(50);
    const [job] = await plan();
    expect(job).toMatchObject({ job: 'c1.1', command: 'sleep 30', member: 'helper', session: session.members()[0]!.session });
    await session.undo(0, [], { stop: [job!] });
    expect(await plan()).toEqual([]);
    await pause(200);
    expect(session.members().some((one) => one.working)).toBe(false);
  }, 60_000);

  it('not said to stop, they go on', async () => {
    const { session } = setup([background('sleep 30'), done]);
    await session.send('one');
    await session.undo(0);
    expect(session.jobs()).toBe(1);
  });

  it('closed while it is being done, the session waits for it: what was put back is in its record', async () => {
    const { session, at, read } = setup([run('echo 1 > a.txt; echo 2 > b.txt'), done], { 'a.txt': '0\n' });
    await session.send('one');
    const undoing = session.undo(0);
    undoing.catch(() => undefined);
    await session.close();
    expect((await undoing).restored).toEqual([at('a.txt'), at('b.txt')]);
    expect(read('a.txt')).toBe('0\n');
    expect(existsSync(at('b.txt'))).toBe(false);
    expect(session.lines().findLast((line) => line.kind === 'undo')).toMatchObject({ to: 0, restored: [at('a.txt'), at('b.txt')] });
  });
});
