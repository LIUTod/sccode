/** Names a disk takes for one and the same: written in another case (macOS, Windows), or with the marks of its letters apart (macOS). */

import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { check } from '@sccode/home/format';
import { openHome } from '@sccode/home/store';
import { real, type Confinement } from '@sccode/hands';
import type { Answer, Model } from '@sccode/kernel';

import { changesIn } from './changes.ts';
import { APP_SEED, openSession, type Session } from './session.ts';
import { posixShell, waitedFor } from './testing.ts';

const made: string[] = [];
const open: Session[] = [];
afterAll(async () => {
  for (const session of open) await session.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
type Call = { readonly tool: string; readonly args: unknown };
const run = (command: string): Call => ({ tool: 'shell', args: { command } });
const done: Answer = { said: [{ type: 'text', text: 'Done.' }], calls: [], cost: {}, finish: 'end' };

/**
 * When the last file was made. One made just before a turn may be that turn's, by its times (`whose.ts`): so all that
 * the scenes begin with is made before the first of them runs, and that one waits for it to be some time ago.
 */
let last = 0;
const AGO_MS = 1_100;
/** Each turn: what is called in it, one after the other. */
function setup(turns: readonly (readonly Call[])[], files: Readonly<Record<string, string>>) {
  const root = mkdtempSync(join(tmpdir(), 'sccode-names-'));
  made.push(root);
  const home = openHome(join(root, '.sccode'), APP_SEED);
  const project = real(join(root, 'project'));
  mkdirSync(project);
  const write = (path: string, content: string): void => {
    mkdirSync(dirname(join(project, path)), { recursive: true });
    writeFileSync(join(project, path), content);
  };
  for (const [path, content] of Object.entries(files)) write(path, content);
  last = Date.now();
  const answers = [done, ...turns.flatMap((all) => [...all.map((one): Answer => ({ said: [], calls: [one], cost: {}, finish: 'calls' })), done])];
  const model: Model = { ask: async () => answers.shift()! };
  const session = openSession({ home, project, model, confinement: notShutIn, shell: posixShell, env: process.env, timeZone: 'UTC', mode: 'trust', ask: async () => true, snapshots: waitedFor(root, project) });
  open.push(session);
  const at = (path: string): string => join(project, path);
  /** Everything there, by the names the disk has: what is in each file, and the folders. */
  const all = (): Record<string, string> =>
    Object.fromEntries((readdirSync(project, { recursive: true }) as string[]).sort().map((path) => [path.replaceAll('\\', '/'), lstatSync(at(path)).isDirectory() ? '(a folder)' : readFileSync(at(path), 'utf8')]));
  return {
    project,
    session,
    at,
    write,
    all,
    /** The turns, one after another, after one that did nothing; how things stood before each, and at the end. */
    async turns(): Promise<Record<string, string>[]> {
      const stood: Record<string, string>[] = [];
      await new Promise((ago) => setTimeout(ago, last + AGO_MS - Date.now()));
      await session.send('nothing yet');
      for (const _ of turns) {
        stood.push(all());
        await session.send('go on');
      }
      return [...stood, all()];
    },
    /** What a plan says, a file a line. */
    told: async (to: number) => (await session.planUndo(to)).files.map((file) => `${file.path.slice(project.length + 1).replaceAll('\\', '/')}: ${file.does}${file.kept === undefined ? '' : `, kept: ${file.kept}`}`),
  };
}
/** A check whose files are made at once, with those of all the others. */
const scene = (name: string, turns: readonly (readonly Call[])[], files: Readonly<Record<string, string>>, check: (at: ReturnType<typeof setup>) => Promise<void>): void => {
  const at = setup(turns, files);
  it(name, () => check(at));
};
const probe = mkdtempSync(join(tmpdir(), 'sccode-names-'));
made.push(probe);
writeFileSync(join(probe, 'Case'), '');
/** Whether this disk takes two names for one that differ in case alone. */
const oneCase = existsSync(join(probe, 'cASE'));

const HAND = { edit: (path: string, from: string, to: string): Call => ({ tool: 'edit', args: { path, old_string: from, new_string: to } }), read: (path: string): Call => ({ tool: 'read', args: { path } }), write: (path: string, content: string): Call => ({ tool: 'write', args: { path, content } }) };

describe.skipIf(!oneCase)('a name written in another case', () => {
  const SCENES: readonly [string, readonly (readonly Call[])[], Readonly<Record<string, string>>][] = [
    ['taken away by a command, and another made by the hand that writes', [[run('rm Button.tsx')], [HAND.write('button.tsx', 'new\n')]], { 'Button.tsx': 'one\n' }],
    ['renamed by a command, then edited', [[run('mv Button.tsx button.tsx'), HAND.read('button.tsx'), HAND.edit('button.tsx', 'one', 'two')]], { 'Button.tsx': 'one\n' }],
    ['renamed and nothing else', [[run('mv Button.tsx button.tsx')]], { 'Button.tsx': 'one\n' }],
    ['renamed twice', [[run('mv Button.tsx button.tsx')], [run('mv button.tsx BUTTON.tsx; echo two >> BUTTON.tsx')]], { 'Button.tsx': 'one\n' }],
    ['letters git does not know the case of', [[run('mv Отчёт.txt отчёт.txt')]], { 'Отчёт.txt': 'раз\n' }],
    ['a folder, and a file in it changed', [[run('mv Comp comp; echo b >> comp/a.ts')]], { 'Comp/a.ts': 'a\n', 'Comp/b.ts': 'b\n' }],
    ['a folder in a folder, one file of it gone, one new, and one git leaves out', [[run('mv Comp comp; mv comp/Sub comp/sub; rm comp/a.ts; echo n > comp/new.ts')]], { '.gitignore': '.env\n', 'Comp/a.ts': 'a\n', 'Comp/.env': 'KEY=1\n', 'Comp/Sub/s.ts': 's\n' }],
  ];
  for (const [name, turns, files] of SCENES) scene(`${name}: undone, all is as it was, names too; undone again, as it was then`, turns, files, async ({ session, all, turns: go }) => {
    const stood = await go();
    for (let back = turns.length - 1; back >= 0; back -= 1) {
      const { kept } = await session.undo(back + 1);
      expect([back, kept, all()]).toEqual([back, [], stood[back]]);
    }
    const { kept } = await session.undo(turns.length + 1);
    expect([kept, all()]).toEqual([[], stood.at(-1)]);
    expect(check(session.lines()).broken).toEqual([]);
  });

  scene('what the person wrote in the file since, under its new name, is not written over', [[run('mv Button.tsx button.tsx')]], { 'Button.tsx': 'one\n' }, async ({ session, all, write, told, turns, at }) => {
    await turns();
    write('button.tsx', 'mine\n');
    expect(await told(1)).toEqual(['Button.tsx: recreate, kept: changed', 'button.tsx: remove, kept: changed']);
    expect((await session.undo(1, [at('Button.tsx')])).restored).toEqual([]);
    expect(all()).toEqual({ 'button.tsx': 'mine\n' });
  });

  scene('the person says of both that they go back: they do', [[run('mv Button.tsx button.tsx')]], { 'Button.tsx': 'one\n' }, async ({ session, all, write, turns, at }) => {
    await turns();
    write('button.tsx', 'mine\n');
    await session.undo(1, [at('Button.tsx'), at('button.tsx')]);
    expect(all()).toEqual({ 'Button.tsx': 'one\n' });
  });

  scene('a file the turn changed, and the person gave another case since: its contents go back, the name the person gave stays', [[run('echo two >> Comp/Button.tsx')]], { 'Comp/Button.tsx': 'one\n' }, async ({ session, all, turns, at }) => {
    await turns();
    renameSync(at('Comp/Button.tsx'), at('Comp/button.tsx'));
    renameSync(at('Comp'), at('comp'));
    expect((await session.undo(1)).kept).toEqual([]);
    expect(all()).toEqual({ comp: '(a folder)', 'comp/button.tsx': 'one\n' });
  });

  scene('is a rename among the changes, and taken back alone from there', [[run('mv Button.tsx button.tsx')]], { 'Button.tsx': 'one\n' }, async ({ session, all, turns, at }) => {
    await turns();
    const [turn] = await changesIn(session).turns([2]);
    expect(turn!.files).toMatchObject([{ from: at('Button.tsx'), path: at('button.tsx') }]);
    const back = await session.takeBack({ path: at('button.tsx'), from: at('Button.tsx'), to: 'before' });
    expect(back.kept).toBeUndefined();
    expect(all()).toEqual({ 'Button.tsx': 'one\n' });
    await session.takeBack({ again: [back.line!] });
    expect(all()).toEqual({ 'button.tsx': 'one\n' });
  });

  scene('what git leaves out for its name in another case stays left out', [[run('echo 1 > a.txt; mkdir build; echo 1 > build/out.js')], [run('echo 2 > build/more.js; echo 2 > b.txt')]], { '.gitignore': 'Build/\n' }, async ({ session, turns }) => {
    await turns();
    const changed = await changesIn(session).turns([2, 3]);
    expect(changed.map((turn) => turn.files.map((file) => file.path.split(/[\\/]/).at(-1)))).toEqual([['a.txt'], ['b.txt']]);
  });
});

describe.skipIf(process.platform !== 'darwin')('a name whose letters have their marks apart', () => {
  for (const [name, apart] of ['が.txt', 'café.txt', 'résumé/né.md'].map((one) => [one, one.normalize('NFD')] as const)) scene(`${name}: edited by the hand, undone, and undone again`, [[HAND.read(name), HAND.edit(name, 'one', 'two')], [run(`echo three >> '${apart}'`)]], { [apart]: 'one\n' }, async ({ session, all, turns: go }) => {
    const stood = await go();
    expect(stood[1]![apart]).toBe('two\n');
    // From after both at once, then one after the other.
    expect([(await session.undo(1)).kept, all()]).toEqual([[], stood[0]]);
    expect([(await session.undo(3)).kept, all()]).toEqual([[], stood[2]]);
    for (const back of [1, 0]) {
      const { kept } = await session.undo(back + 1);
      expect([back, kept, all()]).toEqual([back, [], stood[back]]);
    }
    await session.undo(3);
    expect(all()).toEqual(stood[2]);
  });

  scene('that change alone is taken back', [[HAND.read('café.txt'), HAND.edit('café.txt', 'one', 'two')]], { ['café.txt'.normalize('NFD')]: 'one\n' }, async ({ session, all, turns }) => {
    const [before] = await turns();
    const [turn] = await changesIn(session).turns([2]);
    expect((await session.takeBack({ path: turn!.files[0]!.path, to: 'before' })).kept).toBeUndefined();
    expect(all()).toEqual(before);
  });
});
