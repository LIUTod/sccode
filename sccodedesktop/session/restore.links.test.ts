/** A link in the place of a folder: what is seen through it is a file of another place, and nothing there is put back, or taken away. */

import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { openHome } from '@sccode/home/store';
import { real, type Confinement } from '@sccode/hands';
import type { Answer, Model } from '@sccode/kernel';

import { APP_SEED, openSession, type Session } from './session.ts';
import { posixShell, waitedFor } from './testing.ts';

const made: string[] = [];
const open: Session[] = [];
afterAll(async () => {
  for (const session of open) await session.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const done: Answer = { said: [{ type: 'text', text: 'Done.' }], calls: [], cost: {}, finish: 'end' };
/** One made just before a turn may be that turn's, by its times (`whose.ts`). */
const AGO_MS = 1_100;

/** A turn that does nothing, then one for each command; `stood`: what there was after each of them. `behind`: the folder the project is in is a link. */
async function scene(commands: readonly string[], files: Readonly<Record<string, string>>, behind = false) {
  const root = mkdtempSync(join(tmpdir(), 'sccode-links-'));
  made.push(root);
  const home = openHome(join(root, '.sccode'), APP_SEED);
  mkdirSync(join(root, 'in', 'project'), { recursive: true });
  if (behind) symlinkSync('in', join(root, 'link'));
  const given = join(root, behind ? 'link' : 'in', 'project');
  const project = real(given);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(project, path)), { recursive: true });
    writeFileSync(join(project, path), content);
  }
  const answers: Answer[] = [done, ...commands.flatMap((command): Answer[] => [{ said: [], calls: [{ tool: 'shell', args: { command } }], cost: {}, finish: 'calls' }, done])];
  const model: Model = { ask: async () => answers.shift()! };
  const session = openSession({ home, project: given, model, confinement: notShutIn, shell: posixShell, env: process.env, timeZone: 'UTC', mode: 'trust', ask: async () => true, snapshots: waitedFor(root, project) });
  open.push(session);
  /** Everything there: what is in each file, and where each link leads. */
  const all = (at = project, under = ''): Record<string, string> =>
    Object.assign(
      {},
      ...readdirSync(at).map((name) => {
        const [path, its] = [join(at, name), `${under}${name}`];
        const found = lstatSync(path);
        return found.isSymbolicLink() ? { [its]: `-> ${readlinkSync(path)}` } : found.isDirectory() ? all(path, `${its}/`) : { [its]: readFileSync(path, 'utf8') };
      }),
    );
  await new Promise((ago) => setTimeout(ago, AGO_MS));
  await session.send('nothing yet');
  const stood = [all()];
  for (const _ of commands) {
    await session.send('go on');
    stood.push(all());
  }
  return { project, session, all, stood, at: (path: string): string => join(project, path) };
}

const MOVED = 'mkdir -p packages/app && mv src packages/app/src && ln -s packages/app/src src';
const SOURCES = { 'src/a.ts': 'a\n', 'src/lib/b.ts': 'b\n', 'README.md': 'x\n' };

describe.skipIf(process.platform === 'win32')('a folder that gave way to a link', () => {
  it('moved, the link left in its place: undone, the files are where they were, and gone from where they went', async () => {
    const { session, all, stood } = await scene([MOVED], SOURCES);
    expect((await session.planUndo(1)).files.filter((file) => file.kept !== undefined)).toEqual([]);
    expect((await session.undo(1)).kept).toEqual([]);
    expect(all()).toEqual(stood[0]);
  });

  it('the same in a project that is itself reached through a link', async () => {
    const { session, all, stood } = await scene([MOVED], SOURCES, true);
    await session.undo(1);
    expect(all()).toEqual(stood[0]);
  });

  it('and a file changed there in the same turn; undone, done again and undone', async () => {
    const { session, all, stood } = await scene([`${MOVED} && echo more >> src/a.ts`], SOURCES);
    await session.undo(1);
    expect(all()).toEqual(stood[0]);
    await session.undo(2);
    expect(all()).toEqual(stood[1]);
    await session.undo(1);
    expect(all()).toEqual(stood[0]);
  });

  it('given up for one with the same files in it', async () => {
    const { session, all, stood } = await scene(['rm -rf config && ln -s shared/config config'], { 'config/a.json': '{}\n', 'shared/config/a.json': '{}\n' });
    await session.undo(1);
    expect(all()).toEqual(stood[0]);
  });

  it('the other way: the link becomes the folder, and the link comes back', async () => {
    const { session, all, stood } = await scene([MOVED, 'rm src && mv packages/app/src src'], SOURCES);
    await session.undo(2);
    expect(all()).toEqual(stood[1]);
  });

  it('where the link stays, the files stay away: said, and nothing is written through it', async () => {
    const { session, all, stood, at } = await scene(['rm -rf config && ln -s shared/config config'], { 'config/a.json': '{}\n', 'shared/config/b.json': '{}\n' });
    // Left by the person's word: the plan had it go.
    const told = await session.undo(1, [], { keep: [at('config')] });
    expect(told.restored).toEqual([]);
    expect(told.kept.map(({ path, reason }) => [path, reason])).toEqual([[at('config'), 'asked'], [at('config/a.json'), 'refused']]);
    expect(all()).toEqual(stood[1]);
  });

  it('made another by the person since: the plan says that the files stay away', async () => {
    const { session, at } = await scene(['rm -rf config && ln -s shared/config config'], { 'config/a.json': '{}\n', 'shared/config/b.json': '{}\n', 'other/b.json': '{}\n' });
    rmSync(at('config'));
    symlinkSync('other', at('config'));
    expect((await session.planUndo(1)).files.map(({ path, kept }) => [path, kept])).toEqual([[at('config'), 'changed'], [at('config/a.json'), 'changed']]);
  });

  it('moved out of the project by the person, a link left: nothing goes, or is written, out there', async () => {
    const { session, project, at } = await scene(['mkdir gen && echo x > gen/x.txt && echo y > gen/y.txt', 'echo more >> gen/y.txt'], { 'README.md': 'x\n' });
    const outside = join(dirname(project), 'kept');
    renameSync(at('gen'), outside);
    symlinkSync(outside, at('gen'));
    const there = (): string[] => readdirSync(outside).map((name) => `${name}: ${readFileSync(join(outside, name), 'utf8')}`);
    const had = there();
    // One file alone, then a turn, then all of it: asked for as strongly as can be.
    expect(await session.takeBack({ path: 'gen/y.txt', to: 'before', turn: 3, force: true })).toMatchObject({ kept: 'refused' });
    expect(await session.takeBack({ path: 'gen/x.txt', to: 'before', turn: 2, force: true })).not.toHaveProperty('line');
    await session.undo(2, [at('gen/x.txt'), at('gen/y.txt')]);
    expect(there()).toEqual(had);
    await session.undo(1, [at('gen/x.txt'), at('gen/y.txt')]);
    expect(there()).toEqual(had);
  });

  it('one file of it put back alone: not through the link', async () => {
    const { session, all, stood } = await scene([MOVED], SOURCES);
    expect(await session.takeBack({ path: 'src/a.ts', to: 'before', force: true })).toMatchObject({ kept: 'refused', why: 'a link is in the place of its folder' });
    expect(all()).toEqual(stood[1]);
  });
});
