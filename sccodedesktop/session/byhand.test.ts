/** Files the person changes in the window: written only over what they had in front of them, recorded, told once, and never taken for the agent's doing. */

import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { check, writeLine } from '@sccode/home/format';
import { addRule, openHome } from '@sccode/home/store';
import { hashOf, oneAtATime, real, type Confinement } from '@sccode/hands';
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
const run = (command: string): Answer => ({ said: [], calls: [{ tool: 'shell', args: { command } }], cost: {}, finish: 'calls' });
const done: Answer = { said: [{ type: 'text', text: 'Done.' }], calls: [], cost: {}, finish: 'end' };

function setup(answers: (Answer | (() => Promise<Answer>))[], files: Readonly<Record<string, string>> = {}, home = '.sccode') {
  const root = mkdtempSync(join(tmpdir(), 'sccode-byhand-'));
  made.push(root);
  const project = real(join(root, 'project'));
  mkdirSync(project);
  for (const [path, content] of Object.entries(files)) writeFileSync(join(project, path), content);
  const asked: string[] = [];
  const model: Model = {
    async ask(request) {
      asked.push(JSON.stringify(request.messages));
      const next = answers.shift();
      if (next === undefined) throw new Error('the script ran out');
      return typeof next === 'function' ? next() : next;
    },
  };
  const session = openSession({ home: openHome(join(root, home), APP_SEED), project, model, confinement: notShutIn, shell: posixShell, env: process.env, timeZone: 'UTC', snapshots: waitedFor(root, project) });
  open.push(session);
  session.setMode('trust');
  const at = (path: string): string => join(project, path);
  const read = (path: string): string => readFileSync(at(path), 'utf8');
  /** As the window does it: over what is there now, unless `was` says otherwise. */
  const edit = async (path: string, text: string, was: string | undefined = existsSync(at(path)) ? hashOf(readFileSync(at(path))) : undefined) => (await session.edit({ path, text, ...(was === undefined ? {} : { was }) })).edited;
  const sound = (): void => expect(check(session.lines()).broken).toEqual([]);
  return { root, project, session, asked, at, read, edit, sound };
}
/** Of a question as it was sent, the lines that say it. */
const told = (asked: string | undefined): string[] => (asked?.match(/"(?:[^"\\]|\\.)*"/g) ?? []).flatMap((text) => (JSON.parse(text) as string).split('\n')).flatMap((line) => line.match(/The person edited files by hand: .*/g) ?? []);

describe('a file changed by hand', () => {
  it('is written with its own line ends and rights, and is in the record', async () => {
    const { session, at, edit, read, sound } = setup([], { 'run.sh': 'echo 1\r\necho 2\r\n' });
    statSync(at('run.sh'));
    const { chmodSync } = await import('node:fs');
    chmodSync(at('run.sh'), 0o755);
    expect(await edit('run.sh', 'echo 1\necho 3')).toEqual({ hash: hashOf('echo 1\r\necho 3\r\n') });
    expect(read('run.sh')).toBe('echo 1\r\necho 3\r\n');
    // Windows has no such rights.
    if (process.platform !== 'win32') expect(statSync(at('run.sh')).mode & 0o777).toBe(0o755);
    const line = session.lines().at(-1)!;
    expect(line).toMatchObject({ kind: 'edit', by: 'person', changed: [{ path: at('run.sh') }] });
    if (line.kind === 'edit') expect(readFileSync(join(session.folder.dir, line.changed[0]!.before!), 'utf8')).toBe('echo 1\r\necho 2\r\n');
    sound();
    // The same again is nothing.
    const lines = session.lines().length;
    expect(await edit('run.sh', 'echo 1\necho 3')).toEqual({ hash: hashOf('echo 1\r\necho 3\r\n') });
    expect(session.lines().length).toBe(lines);
  });

  it('also where a rule of theirs forbids writing: that is about the agent', async () => {
    const { root, edit, at, read } = setup([], { 'settled.md': 'one\n' });
    addRule(openHome(join(root, '.sccode'), APP_SEED), { deny: 'write', path: at('settled.md') });
    expect(await edit('settled.md', 'two')).toEqual({ hash: hashOf('two\n') });
    expect(read('settled.md')).toBe('two\n');
  });

  it('while something else is changing it, waits for that, and is not written over it', async () => {
    const { at, edit, read } = setup([], { 'a.txt': 'one\n' });
    const agents = oneAtATime(at('a.txt'), async () => {
      await new Promise((wait) => setTimeout(wait, 100));
      writeFileSync(at('a.txt'), 'two\n');
    });
    expect(await edit('a.txt', 'mine')).toMatchObject({ why: 'changed', hash: hashOf('two\n') });
    await agents;
    expect(read('a.txt')).toBe('two\n');
  });

  it('is not written over what someone else wrote meanwhile: what is there is given back', async () => {
    const { session, at, edit, read } = setup([], { 'a.txt': 'one\n' });
    const was = hashOf(readFileSync(at('a.txt')));
    writeFileSync(at('a.txt'), 'two\n');
    expect(await edit('a.txt', 'mine', was)).toEqual({ why: 'changed', hash: hashOf('two\n'), now: { bytes: 4, text: 'two\n' } });
    expect(read('a.txt')).toBe('two\n');
    // The other wrote the same: nothing to choose.
    expect(await edit('a.txt', 'two', was)).toEqual({ hash: hashOf('two\n') });
    rmSync(at('a.txt'));
    expect(await edit('a.txt', 'mine', was)).toEqual({ why: 'gone' });
    expect(existsSync(at('a.txt'))).toBe(false);
    expect(session.lines().some((line) => line.kind === 'edit')).toBe(false);
    // Asked for with nothing there: made.
    expect(await edit('a.txt', 'mine', undefined)).toEqual({ hash: hashOf('mine') });
    expect(read('a.txt')).toBe('mine');
  });

  it('stays in the project, and out of what is kept shut', async () => {
    const { root, session, at, edit } = setup([], { 'a.txt': 'one\n' }, 'project/.sccode');
    mkdirSync(at('.git'));
    writeFileSync(at('.git/config'), 'x\n');
    writeFileSync(join(root, 'outside.txt'), 'x\n');
    symlinkSync(join(root, 'outside.txt'), at('link.txt'));
    linkSync(at('.sccode/keys.json'), at('harmless.json'));
    for (const path of ['../outside.txt', 'link.txt', '.git/config', '.sccode/seed.md', '.sccode/keys.json', 'harmless.json', '.', join(root, 'outside.txt')]) expect(await edit(path, 'mine', 'x'), path).toMatchObject({ why: 'refused' });
    expect(readFileSync(join(root, 'outside.txt'), 'utf8')).toBe('x\n');
    expect(session.lines().some((line) => line.kind === 'edit')).toBe(false);
  });

  it('through a link of the project, the file it leads to is written and the link stays', async () => {
    const { at, edit, read, session } = setup([], { 'a.txt': 'one\n' });
    symlinkSync('a.txt', at('b.txt'));
    expect(await edit('b.txt', 'two')).toEqual({ hash: hashOf('two\n') });
    expect(read('a.txt')).toBe('two\n');
    expect(session.lines().at(-1)).toMatchObject({ kind: 'edit', changed: [{ path: at('a.txt') }] });
  });

  it('says which letters an old encoding does not have', async () => {
    const { at, edit } = setup([], {});
    writeFileSync(at('a.txt'), Buffer.from('b3acca b1 0a'.replaceAll(' ', ''), 'hex'));
    // GB 18030 has them all; what it has none for is half a letter.
    expect(await edit('a.txt', '超时\ud83d')).toMatchObject({ why: 'letters' });
  });
});

describe('the agent is told', () => {
  it('before its next question, once, with the lines', async () => {
    const { session, asked, at, edit, sound } = setup([run('true'), done, done, done], { 'a.txt': '1\n2\n3\n4\n5\n', 'b.txt': 'x\n' });
    await session.send('go');
    await edit('a.txt', '1\ntwo\n3\n4\n5');
    await edit('a.txt', '1\ntwo\n3\n4\nfive\nsix');
    await edit('b.txt', 'y');
    await edit('b.txt', 'x');
    await session.send('next');
    expect(told(asked[2])).toEqual([`The person edited files by hand: ${at('a.txt')} (lines 2, 5-6).`]);
    await session.send('more');
    expect(told(asked[3])).toHaveLength(1);
    sound();
  });

  it('in the turn that runs, too', async () => {
    let edited: () => Promise<unknown> = async () => undefined;
    const { session, asked, at, edit, sound } = setup([run('true'), async () => (await edited(), run('true')), done], { 'a.txt': '1\n2\n' });
    edited = () => edit('a.txt', '1');
    await session.send('go');
    expect(told(asked[1])).toEqual([]);
    expect(told(asked[2])).toEqual([`The person edited files by hand: ${at('a.txt')} (line after 1).`]);
    sound();
  });
});

describe('undoing a turn', () => {
  it('leaves what the person changed while it ran, and does not count it as the turn\'s', async () => {
    let edited: () => Promise<unknown> = async () => undefined;
    const { session, at, edit, read } = setup([run("printf 'agent\\n' > made.txt"), async () => (await edited(), done)], { 'a.txt': '1\n' });
    edited = () => edit('a.txt', 'mine');
    await session.send('go');
    const [turn] = await changesIn(session).turns([1]);
    expect(turn!.files.map((file) => file.path)).toEqual([at('made.txt')]);
    expect((await changesIn(session).all()).files).toMatchObject([{ path: at('a.txt'), turns: [] }, { path: at('made.txt'), turns: [1] }]);
    expect((await session.planUndo(0)).files.map((file) => file.path)).toEqual([at('made.txt')]);
    await session.undo(0);
    expect(existsSync(at('made.txt'))).toBe(false);
    expect(read('a.txt')).toBe('mine\n');
  });

  it('says so where the agent changed the same file, in the same turn or one after', async () => {
    let edited: () => Promise<unknown> = async () => undefined;
    const { session, at, edit, read } = setup([run("printf 'agent\\n' >> a.txt"), async () => (await edited(), done), run("printf 'again\\n' >> b.txt"), done, run("printf 'more\\n' >> b.txt"), done], { 'a.txt': '1\n', 'b.txt': '1\n' });
    edited = () => edit('a.txt', '1\nagent\nmine');
    await session.send('one');
    await session.send('two');
    await edit('b.txt', '1\nagain\nmine');
    await session.send('three');
    const plan = await session.planUndo(0);
    expect(plan.files).toMatchObject([
      { path: at('a.txt'), kept: 'changed' },
      { path: at('b.txt'), kept: 'changed' },
    ]);
    // Only the last: what the person wrote before it is in what it goes back to.
    expect((await session.planUndo(2)).files[0]).not.toHaveProperty('kept');
    await session.undo(2);
    expect(read('b.txt')).toBe('1\nagain\nmine\n');
    const undone = await session.undo(0, [at('a.txt')]);
    expect(undone.restored).toEqual([at('a.txt')]);
    expect(read('a.txt')).toBe('1\n');
    expect(read('b.txt')).toBe('1\nagain\nmine\n');
  });

  it('putting one file back asks first', async () => {
    const { session, edit, read } = setup([run("printf 'one\\n' >> a.txt"), done, run("printf 'two\\n' >> a.txt"), done], { 'a.txt': '1\n' });
    await session.send('one');
    await edit('a.txt', '1\none\nmine');
    await session.send('two');
    expect(await session.takeBack({ path: 'a.txt', to: 'before' })).toMatchObject({ kept: 'changed', byHand: true });
    expect(read('a.txt')).toBe('1\none\nmine\ntwo\n');
  });

  it('also where the person changed it in the middle of the only turn that did', async () => {
    let edited: () => Promise<unknown> = async () => undefined;
    const { session, edit, read } = setup([run("printf 'one\\n' >> a.txt"), async () => (await edited(), done)], { 'a.txt': '1\n' });
    edited = () => edit('a.txt', '1\none\nmine');
    await session.send('one');
    expect(await session.takeBack({ path: 'a.txt', to: 'before' })).toMatchObject({ kept: 'changed', byHand: true });
    expect(await session.takeBack({ path: 'a.txt', to: 'before', force: true })).toHaveProperty('line');
    expect(read('a.txt')).toBe('1\n');
  });
});

it('a record with an edit in it is read by what does not know the kind', () => {
  expect(writeLine({ kind: 'edit', at: '2026-12-23T00:00:00.000Z', by: 'person', changed: [] })).toContain('"kind":"edit"');
});
