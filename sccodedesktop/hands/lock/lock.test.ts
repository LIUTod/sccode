/** The lock: the table, what each mode decides, and the sandbox rules made from it. */

import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, parse } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { homeNamed, shutNamed } from './ours.ts';
import { bwrapArguments, findConfinement, seatbeltProfile, type Confinement } from './confine.ts';
import { lockOf, type Action, type Ask, type Asking, type Mode } from './lock.ts';
import { servicePlace } from '@sccode/home/place';
import type { Rule } from '@sccode/home/store';
import { CACHES, entries, inside, looking, openedTo, placesFor, readable, readOnly, real, unlocked, writeVerdict, type Places } from './places.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});
function folder(name: string): string {
  const dir = real(mkdtempSync(join(tmpdir(), `sccode-${name}-`)));
  made.push(dir);
  return dir;
}

/**
 * A project, an sccode home and a person's home folder, all in one temporary folder. The system's temporary folders
 * are taken out of scratch, or everything here would be scratch.
 */
function world() {
  const root = folder('world');
  const project = join(root, 'project');
  const home = join(root, 'sccode-home');
  const user = join(root, 'person');
  for (const dir of [project, home, user, join(home, 'sessions'), join(home, 'skills'), join(user, '.npm')]) mkdirSync(dir, { recursive: true });
  const all = placesFor({ project, home, user });
  const places: Places = { ...all, scratch: [] };
  return { root, project, home, user, places };
}

describe('the table', () => {
  it('the project, the agent\'s own wall and tool caches are writable; the rest is outside', () => {
    const { project, home, user, places } = world();
    expect(writeVerdict(join(project, 'src', 'new', 'file.ts'), places)).toBe('writable');
    expect(writeVerdict(join(home, 'skills', 'deploy', 'deploy.py'), places)).toBe('writable');
    expect(writeVerdict(join(user, '.npm', '_cacache', 'x'), places)).toBe('writable');
    expect(writeVerdict(join(user, '.zshrc'), places)).toBe('outside');
  });

  it('the whole home is a wall, whatever is or will be in it, and the folders above it cannot be renamed', () => {
    const { home, places } = world();
    for (const path of ['sessions/s/records.jsonl', 'history/x', 'derived/x', 'notes/person.md', 'seed.md', 'models.json', 'keys.json', 'something-new/x']) {
      expect([path, writeVerdict(join(home, path), places)]).toEqual([path, 'wall']);
    }
    expect(writeVerdict(home, places)).toBe('wall');
    expect(writeVerdict(join(home, '..'), places)).toBe('wall');
    expect(places.fixed.at(-1)).toBe(parse(home).root);
  });

  it('a cache folder replaced by a link is not writable: the link could point at the person\'s whole home', () => {
    const { project, home, user } = world();
    // What a command shut in to the caches can do: remove its cache folder and put a link to the home folder there.
    rmSync(join(user, '.npm'), { recursive: true });
    symlinkSync(user, join(user, '.npm'));
    const next = { ...placesFor({ project, home, user }), scratch: [] };
    expect(writeVerdict(join(user, '.zshrc'), next)).toBe('outside');
    expect(writeVerdict(join(user, 'Library', 'LaunchAgents', 'x.plist'), next)).toBe('outside');
    expect(next.writable).not.toContain(user);
  });

  it('what installs and builds of common tools keep in the person\'s folder is writable; their settings, sign-ins and programs are not', () => {
    const { user, places } = world();
    const verdict = (path: string): string => writeVerdict(join(user, path), places);
    for (const path of ['.gradle/caches/x', '.gradle/daemon/8/x.log', '.gradle/wrapper/dists/x', '.m2/wrapper/x', '.nuget/packages/x', 'go/pkg/sumdb/x', '.yarn/berry/index/x', '.cocoapods/repos/x', '.docker/buildx/x']) expect([path, verdict(path)]).toEqual([path, 'writable']);
    for (const path of ['.gradle/gradle.properties', '.gradle/init.d/x.gradle', '.m2/settings.xml', '.docker/config.json', '.kube/config', '.cargo/config.toml', '.cargo/bin/x', 'go/bin/x', '.nuget/NuGet/NuGet.Config', '.composer/auth.json', '.terraformrc', '.android/debug.keystore', '.yarnrc.yml', '.npmrc', '.config/x/y', '.local/bin/x', '.zshrc', '.ssh/x', 'Library/LaunchAgents/x.plist']) {
      expect([path, verdict(path)]).toEqual([path, 'outside']);
    }
  });

  it('no folder on PATH is writable: pnpm\'s global folder holds programs, only its store is a cache', () => {
    const { user, places } = world();
    expect(CACHES.some((cache) => /(^|\/)pnpm$/.test(cache))).toBe(false);
    expect(writeVerdict(join(user, 'Library', 'pnpm', 'git'), places)).toBe('outside');
    expect(writeVerdict(join(user, 'Library', 'pnpm', 'store', 'v3', 'x'), places)).toBe('writable');
    expect(writeVerdict(join(user, '.local', 'share', 'pnpm', 'git'), places)).toBe('outside');
    for (const dir of (process.env['PATH'] ?? '').split(':').filter((path) => path.startsWith(homedir()))) {
      const mine = placesFor({ project: '/nonexistent/project', home: '/nonexistent/home' });
      expect([dir, writeVerdict(join(dir, 'git'), mine)]).not.toEqual([dir, 'writable']);
    }
  });

  it('the most specific entry decides; at the same path, a wall', () => {
    const { root, home } = world();
    // A project inside a temporary folder is still the work, and read-only walls it even there.
    const inTemp = placesFor({ project: join(root, 'project'), home });
    expect(writeVerdict(join(root, 'project', 'a.ts'), inTemp)).toBe('writable');
    expect(writeVerdict(join(root, 'elsewhere.ts'), inTemp)).toBe('scratch');
    expect(writeVerdict(join(root, 'project', 'a.ts'), readOnly(inTemp))).toBe('wall');
    // A project that is the home itself is still walled; its skills are not.
    const atHome = placesFor({ project: home, home });
    expect(writeVerdict(join(home, 'history', 'x'), atHome)).toBe('wall');
    expect(writeVerdict(join(home, 'skills', 'x'), atHome)).toBe('writable');
    const order = entries({ writable: ['/a', '/a/b/c'], scratch: ['/a'], walls: ['/a/b', '/a'], fixed: [], unreadable: [], closed: [] });
    expect(order.map((entry) => `${entry.kind}:${entry.path}`)).toEqual(['scratch:/a', 'writable:/a', 'wall:/a', 'wall:/a/b', 'writable:/a/b/c']);
  });

  it('read-only walls the work and the caches; unlocked opens everything but the home', () => {
    const { places, project, home, user } = world();
    expect(writeVerdict(join(project, 'a'), readOnly(places))).toBe('wall');
    expect(writeVerdict(join(user, '.npm', 'x'), readOnly(places))).toBe('wall');
    expect(writeVerdict(join(home, 'skills', 'x'), readOnly(places))).toBe('wall');
    expect(writeVerdict(join(user, '.zshrc'), unlocked(places))).toBe('writable');
    expect(writeVerdict(join(home, 'seed.md'), unlocked(places))).toBe('wall');
    expect(writeVerdict(join(home, 'skills', 'x'), unlocked(places))).toBe('writable');
  });

  it('unlocked on Windows is every drive, whichever one sccode stands on, and the network folder the work is in', () => {
    const { places } = world();
    const { writable } = unlocked({ ...places, writable: ['D:\\work', '\\\\server\\share\\work'] }, 'win32');
    for (const root of ['C:\\', 'D:\\', 'Z:\\', '\\\\server\\share\\']) expect(writable, root).toContain(root);
    expect(unlocked(places, 'linux').writable[0]).toBe('/');
  });

  it('a link inside the project that points outside is judged by where it points', async () => {
    const { project, user, places } = world();
    const { symlinkSync } = await import('node:fs');
    symlinkSync(user, join(project, 'escape'));
    expect(writeVerdict(join(project, 'escape', '.zshrc'), places)).toBe('outside');
  });

  it('sccode\'s keys cannot be read, nor the outside services\' settings that hold theirs, nor what the browser keeps (sign-ins); its other files can', () => {
    const { home, places } = world();
    expect(readable(join(home, 'keys.json'), places)).toBe(false);
    expect(readable(join(home, 'mcp.json'), places)).toBe(false);
    expect(readable(join(home, 'signins.json'), places)).toBe(false);
    for (const path of ['browser', 'browser/Default/Cookies', 'browser/Local State']) expect(readable(join(home, path), places), path).toBe(false);
    expect(readable(join(home, 'browser-notes'), places)).toBe(true);
    expect(readable(join(home, 'models.json'), places)).toBe(true);
  });

  it('folders opened to what one thing runs: those outside, once each; none that is a wall or in one', () => {
    const { places, project, home, user } = world();
    const own = join(user, 'its own');
    const opened = openedTo(places, [own, own, join(project, 'src'), home, join(home, 'keys.json'), join(home, 'sessions', 'x')]);
    expect(opened.opened).toEqual([real(own)]);
    expect(writeVerdict(join(own, 'a'), opened)).toBe('writable');
    expect(writeVerdict(join(own, 'a'), places)).toBe('outside');
    // Nor one that holds the home: it could be renamed, and the home with it.
    expect(openedTo(places, [home, dirname(home)])).toBe(places);
    expect(writeVerdict(join(own, 'a'), readOnly(opened))).toBe('wall');
  });

  it.skipIf(process.platform === 'win32')('a folder opened by a link: the person\'s own is followed, not one made where something shut in may write', () => {
    const { places, project, user } = world();
    const elsewhere = join(user, 'elsewhere');
    mkdirSync(elsewhere);
    symlinkSync(elsewhere, join(user, 'theirs'));
    symlinkSync(elsewhere, join(project, 'data'));
    symlinkSync(user, join(project, 'up'));
    expect(openedTo(places, [join(user, 'theirs')]).opened).toEqual([real(elsewhere)]);
    expect(openedTo(places, [join(project, 'data'), join(project, 'up', 'elsewhere')])).toBe(places);
    // Nor in another of those opened at once.
    const own = join(user, 'its own');
    mkdirSync(own);
    symlinkSync(elsewhere, join(own, 'cache'));
    expect(openedTo(places, [own, join(own, 'cache')]).opened).toEqual([real(own)]);
  });
});

describe('what cannot be taken back', () => {
  const working: Confinement = { kind: 'seatbelt', working: true, wrap: (argv) => [...argv] };
  const signal = new AbortController().signal;
  function lock(mode: Mode, answer: Awaited<ReturnType<Ask>>, rules: readonly Rule[] = []) {
    const asked: Asking[] = [];
    const { places, project } = world();
    writeFileSync(join(project, '.env'), 'KEY=1');
    const l = lockOf({
      places,
      confinement: working,
      mode: () => mode,
      rules: () => rules,
      undo: { project, lost: async (paths) => paths.map((path) => ({ path, why: 'ignored' })) },
      ask: async (question) => {
        asked.push(question);
        return answer;
      },
    });
    const run = (command: string) => l.check({ kind: 'run', command, unconfined: false, shell: { cwd: project } }, signal);
    const entered = (line: string, more: { readonly unconfined?: boolean } = {}) => l.check({ kind: 'type', what: `review-bot (terminal 1): ${line}`, program: 'review-bot', line, shell: { cwd: project }, ...more }, signal);
    return { run, entered, ask: (action: Action) => l.check(action, signal), asked, project };
  }

  it('several at once are asked about in the order they came, whatever it takes to judge each', async () => {
    const { run, asked } = lock('careful', true);
    const all = ['node --test server', 'mkdir -p out && git log --oneline -3', 'mkdir -p out && wc -l a.ts b.ts', 'rm -rf .env', 'touch a.ts'];
    await Promise.all(all.map(run));
    expect(asked.map(({ action }) => (action.kind === 'run' ? action.command : ''))).toEqual(all);
  });

  it('is asked about in ask mode too, with what it does, and where in the line; an everyday command is not', async () => {
    const { run, asked } = lock('ask', true);
    expect((await run('pnpm build && rm .env')).allow).toBe(true);
    expect(asked).toMatchObject([{ why: 'cannot be taken back: pnpm build && rm .env', dangers: [{ kind: 'delete', what: ['.env'], why: 'ignored' }], marks: [{ start: 14, end: 21 }] }]);
    expect(await run('pnpm test')).toMatchObject({ allow: true, by: 'rule' });
    expect(asked).toHaveLength(1);
  });

  it('no rule of theirs answers for it, and a yes keeps none; a rule that refuses still does', async () => {
    const { run, asked } = lock('careful', { yes: true, kept: 'always' }, [{ allow: 'run', command: 'git push' }, { allow: 'run', command: 'rm' }]);
    expect(await run('git push --force')).toMatchObject({ allow: true, by: 'person' });
    expect(await run('git push --force')).not.toHaveProperty('kept');
    expect(await run('rm .env')).toMatchObject({ allow: true, by: 'person' });
    expect(asked).toHaveLength(3);
    expect(await run('git push origin main')).toMatchObject({ allow: true, by: 'rule', rule: 'yours' });
    const refused = lock('ask', true, [{ deny: 'run', command: 'git push' }]);
    expect(await refused.run('git push --force')).toMatchObject({ allow: false, by: 'rule', rule: 'yours' });
    expect(refused.asked).toEqual([]);
  });

  it('a line in a terminal that may be read in more ways is asked about once, by the way that needs it', async () => {
    const { asked, project, ask } = lock('ask', true, [{ allow: 'run', command: 'echo' }, { deny: 'run', command: 'git stash' }]);
    const shell = { cwd: project };
    expect(await ask({ kind: 'run', command: "echo it's", also: ['rm .env', 'git push'], unconfined: false, shell, typed: true })).toMatchObject({ allow: true, by: 'person' });
    expect(await ask({ kind: 'type', what: 'review-bot (terminal 1): Enter', program: 'review-bot', line: '> ', also: ['git push'], shell })).toMatchObject({ allow: true, by: 'person' });
    expect(asked.splice(0).map(({ why }) => why)).toEqual(['cannot be taken back: rm .env', 'reaches beyond this computer: git push']);
    expect(await ask({ kind: 'run', command: 'echo a', also: ['git stash'], unconfined: false, shell, typed: true })).toMatchObject({ allow: false, rule: 'yours' });
    // Refused in one reading, it is not asked about for what it is in another.
    expect(await ask({ kind: 'run', command: 'git push', also: ['git stash'], unconfined: false, shell, typed: true })).toMatchObject({ allow: false, rule: 'yours' });
    expect(await ask({ kind: 'run', command: 'echo a', also: ['cat .env'], unconfined: false, shell, typed: true })).toMatchObject({ allow: true, by: 'person' });
    expect(asked.splice(0).map(({ why }) => why)).toEqual(['print a file that holds keys: cat .env']);
    expect(await ask({ kind: 'run', command: 'echo a', also: ['echo b'], unconfined: false, shell, typed: true })).toMatchObject({ allow: true, by: 'rule' });
    expect(asked).toEqual([]);
    // Not shown whole: no rule of theirs answers for it, and none is offered.
    expect(await ask({ kind: 'run', command: 'echo a', unconfined: false, shell, typed: true, unread: true })).toMatchObject({ allow: true, by: 'person' });
    expect(asked).toMatchObject([{ why: 'run in a terminal, whose line does not show all that was typed: echo a' }]);
    expect(asked[0]).not.toHaveProperty('offers');
  });

  it('a no tells the model why it was a question of its own, and what the person said', async () => {
    const { run } = lock('ask', { yes: false, words: ' keep it, it is the only copy ' });
    const decision = await run('rm .env');
    expect(decision).toMatchObject({ allow: false, by: 'person', words: 'keep it, it is the only copy' });
    expect(decision.note).toBe('The person said no: cannot be taken back: rm .env\nIt cannot be taken back (deletes what an undo does not bring back: .env): the person is asked about each such command, and no rule answers for them.\nThey said: keep it, it is the only copy');
    const alone = lock('ask', undefined);
    expect((await alone.run('rm .env')).note).toContain('no one can be asked now');
  });

  it('a line entered in a program in a terminal is held to the same: the shell gets it if the program ends first', async () => {
    const { entered, asked } = lock('ask', { yes: true, kept: 'always' }, [{ allow: 'type' }, { allow: 'run', command: 'rm' }, { allow: 'run', command: 'git push' }]);
    const decision = await entered('rm .env');
    expect(decision).toMatchObject({ allow: true, by: 'person' });
    expect(decision).not.toHaveProperty('kept');
    expect(asked).toMatchObject([{ why: 'cannot be taken back: rm .env', action: { kind: 'run', command: 'rm .env', unconfined: false }, dangers: [{ kind: 'delete', what: ['.env'] }], marks: [{ start: 0, end: 7 }] }]);
    expect(await entered('git push --force')).toMatchObject({ allow: true, by: 'person' });
    expect(asked).toHaveLength(2);
    // Their rule answers for a push that takes nothing away, but not in a terminal without the lock.
    expect(await entered('git push origin main')).toMatchObject({ allow: true, by: 'rule', rule: 'yours' });
    expect(await entered('git push origin main', { unconfined: true })).toMatchObject({ allow: true, by: 'person' });
    expect(await entered('yes, delete the old note')).toMatchObject({ allow: true, by: 'rule', rule: 'types' });
    expect(asked).toHaveLength(3);
  });

  it('trust asks nothing: that is what the person chose', async () => {
    const { run, asked } = lock('trust', false);
    expect(await run('rm .env')).toMatchObject({ allow: true, rule: 'trust' });
    expect(asked).toEqual([]);
  });

  it('a push said in a message is not a push', async () => {
    const { run, asked } = lock('ask', false);
    expect(await run('git commit -m "ready to push"')).toMatchObject({ allow: true });
    expect(asked).toEqual([]);
    expect(await run('git push origin main')).toMatchObject({ allow: false, by: 'person' });
    expect(asked[0]).toMatchObject({ why: 'reaches beyond this computer: git push origin main', marks: [{ start: 0, end: 20 }] });
  });
});

describe('the lock\'s decisions', () => {
  const working: Confinement = { kind: 'seatbelt', working: true, offline: true, wrap: (argv) => [...argv] };
  const broken: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
  function lock(mode: Mode, answer: boolean | undefined, confinement = working, rules: readonly Rule[] = []) {
    const asked: string[] = [];
    const ask: Ask = async (question) => {
      asked.push(question.why);
      return answer;
    };
    const { places, project, home, user } = world();
    return { lock: lockOf({ places, confinement, mode: () => mode, ask, rules: () => rules }), asked, places, project, home, user };
  }
  const signal = new AbortController().signal;
  const run = (command: string, unconfined = false) => ({ kind: 'run', command, unconfined }) as const;

  it('the work and any command the system shuts in: yes, by rule, without asking, with the table to use', async () => {
    const { lock: l, asked, project, places } = lock('ask', false);
    expect(await l.check({ kind: 'write', path: join(project, 'a.ts') }, signal)).toEqual({ allow: true, by: 'rule', rule: 'writable', within: places });
    expect(await l.check(run('pnpm test'), signal)).toEqual({ allow: true, by: 'rule', rule: 'confined', within: places });
    expect(asked).toEqual([]);
  });

  it('outside the work, without the lock, or reaching beyond this computer: the person gives a key', async () => {
    const yes = lock('ask', true);
    expect(await yes.lock.check({ kind: 'write', path: join(yes.user, '.zshrc') }, signal)).toMatchObject({ allow: true, by: 'person', within: unlocked(yes.places) });
    expect(await yes.lock.check(run('git push origin main'), signal)).toMatchObject({ allow: true, by: 'person', within: yes.places });
    expect(await yes.lock.check(run('npm i -g x', true), signal)).toMatchObject({ allow: true, by: 'person', within: unlocked(yes.places) });
    expect(yes.asked).toHaveLength(3);
    const no = lock('ask', false);
    expect(await no.lock.check(run('git push'), signal)).toMatchObject({ allow: false, by: 'person' });
    const nobody = lock('ask', undefined);
    expect(await nobody.lock.check(run('git push'), signal)).toMatchObject({ allow: false, by: 'rule', rule: 'no-one-to-ask' });
  });

  it('the person\'s rules: an allow answers for them in place of asking; a deny refuses, in trust mode too; read-only still holds', async () => {
    const { places, user } = world();
    const asked: string[] = [];
    const ask: Ask = async (question) => (asked.push(question.why), false);
    const rules = [{ allow: 'run', command: 'git push' }, { allow: 'write', path: join(user, 'notes') }, { deny: 'run', command: 'rm -rf' }] as const;
    const make = (mode: Mode) => lockOf({ places, confinement: working, mode: () => mode, ask, rules: () => rules });
    expect(await make('ask').check(run('git push origin main'), signal)).toMatchObject({ allow: true, by: 'rule', rule: 'yours', note: 'the person\'s rule: commands beginning "git push"', within: places });
    expect(await make('ask').check({ kind: 'write', path: join(user, 'notes', 'day.md') }, signal)).toMatchObject({ allow: true, by: 'rule', rule: 'yours' });
    expect(asked).toEqual([]);
    expect(await make('ask').check(run('git push && curl https://elsewhere'), signal)).toMatchObject({ allow: false, by: 'person' });
    expect(asked).toHaveLength(1);
    expect(await make('trust').check(run('cd dist && rm -rf build'), signal)).toMatchObject({ allow: false, by: 'rule', rule: 'yours', note: 'the person\'s rule: never commands beginning "rm -rf"' });
    expect(await make('read-only').check({ kind: 'write', path: join(user, 'notes', 'day.md') }, signal)).toMatchObject({ allow: false, rule: 'read-only' });
  });

  it('a yes kept for a write outside the project is for that file, for one inside for its folder; a folder\'s rule never answers for a file that holds keys', async () => {
    const { user, project, places } = world();
    const asked: Asking[] = [];
    const rules: Rule[] = [];
    const lock = lockOf({ places, confinement: working, mode: () => 'careful', ask: async (question) => (asked.push(question), true), rules: () => rules });
    const write = (path: string) => lock.check({ kind: 'write', path }, signal);
    await write(join(user, '.zshrc'));
    await write(join(project, 'src', 'a.ts'));
    await write(join(user, '.review-bot', 'settings.json'));
    expect(asked.map(({ offers }) => offers)).toEqual([[{ allow: 'write', path: join(user, '.zshrc') }], [{ allow: 'write', path: join(project, 'src') }], [{ allow: 'write', path: join(user, '.review-bot', 'settings.json') }]]);
    // A folder opened for a terminal is asked about, and kept, as that folder.
    await lock.check({ kind: 'write', path: join(user, '.review-bot'), folder: true }, signal);
    expect(asked.at(-1)!.offers).toEqual([{ allow: 'write', path: join(user, '.review-bot'), opens: true }]);
    asked.length = 0;
    rules.push({ allow: 'write', path: user }, { allow: 'write', path: project }, { allow: 'read', path: user });
    expect(await write(join(user, '.zshrc'))).toMatchObject({ by: 'rule', rule: 'yours' });
    const keys = [join(user, '.ssh', 'id_ed25519'), join(user, '.aws', 'credentials'), join(project, '.env')];
    for (const path of keys) expect(await write(path)).toMatchObject({ by: 'person' });
    expect(await lock.check({ kind: 'read', path: keys[0]! }, signal)).toMatchObject({ by: 'person' });
    expect(asked.map(({ offers }) => offers)).toEqual([...keys.map((path) => [{ allow: 'write', path }]), [{ allow: 'read', path: keys[0] }]]);
    for (const path of keys) rules.push({ allow: 'write', path });
    for (const path of keys) expect(await write(path)).toMatchObject({ by: 'rule', rule: 'yours' });
  });

  it('a folder the person keeps from being read: refused to the read hand in every mode, and out of reach of commands, unlocked ones too, from the moment the rule is there', async () => {
    const { user, project, places } = world();
    const rules: Rule[] = [];
    const lock = lockOf({ places, confinement: broken, mode: () => 'trust', ask: async () => true, rules: () => rules });
    const signal = new AbortController().signal;
    const diary = join(user, 'diary');
    expect((await lock.check({ kind: 'read', path: join(diary, 'today.md') }, signal)).allow).toBe(true);
    rules.push({ deny: 'read', path: diary });
    expect(await lock.check({ kind: 'read', path: join(diary, 'today.md') }, signal)).toMatchObject({ allow: false, rule: 'yours', note: `the person's rule: never reading in ${diary}` });
    expect((await lock.check({ kind: 'read', path: join(user, 'diary-2', 'x') }, signal)).allow).toBe(true);
    expect((await lock.check({ kind: 'read', path: join(project, 'a.ts') }, signal)).allow).toBe(true);
    for (const unconfined of [false, true]) {
      const run = await lock.check({ kind: 'run', command: 'ls', unconfined }, signal);
      expect(run.within?.unreadable).toContain(diary);
      expect(seatbeltProfile(run.within!)).toContain(`(subpath ${JSON.stringify(diary)})`);
    }
    // What a terminal, Python and the outside services are started with.
    expect(lock.places.unreadable).toEqual([...places.unreadable, diary]);
  });

  it('a folder the person forbids writing in: refused to the hand in every mode, and closed to what commands write, unlocked ones too, whatever in it is open otherwise', async () => {
    const { root, user, project, places } = world();
    const rules: Rule[] = [];
    const lock = (mode: Mode) => lockOf({ places: { ...places, scratch: [join(root, 'passing')] }, confinement: working, mode: () => mode, ask: async () => true, rules: () => rules });
    /** What a command's table says of each. */
    const said = async (mode: Mode, unconfined: boolean, ...paths: string[]): Promise<string[]> => {
      const { within } = await lock(mode).check({ kind: 'run', command: 'make', unconfined, shell: { cwd: project } }, signal);
      return paths.map((path) => writeVerdict(path, within!));
    };
    const [inIt, beside] = [join(project, 'private', 'new', 'a.txt'), join(project, 'privately.txt')];
    expect(await said('ask', false, inIt, beside)).toEqual(['writable', 'writable']);
    rules.push({ deny: 'write', path: join(project, 'private') });
    for (const mode of ['ask', 'trust'] as const) {
      expect(await lock(mode).check({ kind: 'write', path: inIt }, signal)).toMatchObject({ allow: false, rule: 'yours' });
      for (const unconfined of [false, true]) expect([mode, unconfined, await said(mode, unconfined, inIt, beside)]).toEqual([mode, unconfined, ['outside', 'writable']]);
    }
    // What a terminal, Python and the outside services are started with.
    expect(writeVerdict(inIt, lock('ask').places)).toBe('outside');

    // One that holds the project, the caches and a passing folder; and a rule that would open one in it to commands.
    rules.push({ deny: 'write', path: root }, { allow: 'write', path: join(user, '.tool'), opens: true });
    mkdirSync(join(user, '.tool'));
    const all = [beside, join(user, '.npm', 'x'), join(root, 'passing', 'x'), join(user, '.tool', 'x')];
    for (const unconfined of [false, true]) expect([unconfined, await said('ask', unconfined, ...all)]).toEqual([unconfined, all.map(() => 'outside')]);
  });

  it('starting the services a project\'s own file names is the person\'s to say in every mode, trust too; read-only does not start them', async () => {
    const starts = { kind: 'services', what: 'tracker: npx tracker-mcp', changed: false } as const;
    for (const mode of ['ask', 'trust'] as const) {
      const yes = lock(mode, true);
      expect(await yes.lock.check(starts, signal)).toMatchObject({ allow: true, by: 'person' });
      expect(yes.asked).toEqual(['start the outside services this project\'s .mcp.json names: tracker: npx tracker-mcp']);
      expect(await lock(mode, undefined).lock.check(starts, signal)).toMatchObject({ allow: false, rule: 'no-one-to-ask' });
    }
    const changed = lock('trust', false);
    expect(await changed.lock.check({ ...starts, changed: true }, signal)).toMatchObject({ allow: false, by: 'person' });
    expect(changed.asked[0]).toContain('changed since the person said yes');
    const readonly = lock('read-only', true);
    expect(await readonly.lock.check(starts, signal)).toMatchObject({ allow: false, rule: 'read-only' });
    expect(readonly.asked).toEqual([]);
  });

  it('the walls never open: not in trust mode, not with a yes; unlocked runs keep them', async () => {
    const trusting = lock('trust', true);
    for (const path of ['sessions/s/records.jsonl', 'seed.md', 'models.json']) {
      expect(await trusting.lock.check({ kind: 'write', path: join(trusting.home, path) }, signal)).toMatchObject({ allow: false, by: 'protected' });
    }
    expect(await trusting.lock.check({ kind: 'read', path: join(trusting.home, 'keys.json') }, signal)).toMatchObject({ allow: false, by: 'protected' });
    const within = (await trusting.lock.check(run('anything', true), signal)).within!;
    expect(writeVerdict(join(trusting.home, 'notes', 'x'), within)).toBe('wall');
    expect(trusting.asked).toEqual([]);
  });

  it('read-only: the work is not written, nothing leaves; a command runs shut in to scratch, or with the person\'s yes', async () => {
    const reading = lock('read-only', true);
    expect(await reading.lock.check({ kind: 'write', path: join(reading.project, 'a.ts') }, signal)).toMatchObject({ allow: false, rule: 'read-only' });
    expect(await reading.lock.check({ kind: 'write', path: join(reading.user, '.npm', 'x') }, signal)).toMatchObject({ allow: false, rule: 'read-only' });
    expect(await reading.lock.check(run('git push'), signal)).toMatchObject({ allow: false, rule: 'read-only' });
    expect(await reading.lock.check(run('ls'), signal)).toEqual({ allow: true, by: 'rule', rule: 'read-only', within: readOnly(reading.places) });
    // In a terminal opened before it was read-only, a line would run in the table that one was opened with.
    expect(await reading.lock.check({ ...run('ls'), typed: true }, signal)).toEqual({ allow: false, by: 'rule', rule: 'read-only', note: 'Read-only: terminals are only read now.' });
    const loose = lock('read-only', false, broken);
    expect(await loose.lock.check(run('ls'), signal)).toMatchObject({ allow: false, by: 'person' });
  });

  it('read-only in a session that learns: the agent\'s own skills are written, and nothing else is', async () => {
    const { project, home, user } = world();
    const places: Places = { ...placesFor({ project, home, user, learns: true }), scratch: [] };
    const make = (confinement: Confinement) => lockOf({ places, confinement, mode: () => 'read-only', ask: async () => undefined });
    const reading = make(working);
    const skill = join(home, 'skills', 'deploy', 'SKILL.md');
    expect(await reading.check({ kind: 'write', path: skill }, signal)).toEqual({ allow: true, by: 'rule', rule: 'writable', within: readOnly(places) });
    for (const path of [join(project, 'a.ts'), join(user, '.npm', 'x'), join(home, 'seed.md'), join(home, 'notes', 'person.md'), join(home, 'skills', 'deploy', '.env')]) expect(await reading.check({ kind: 'write', path }, signal)).toMatchObject({ allow: false });
    const within = readOnly(places);
    expect([skill, join(project, 'a.ts'), join(home, 'seed.md')].map((path) => writeVerdict(path, within))).toEqual(['writable', 'wall', 'wall']);
    expect(await reading.check(run('node try.js'), signal)).toEqual({ allow: true, by: 'rule', rule: 'read-only', within });
    // A command that only looks writes nowhere, here either.
    expect(writeVerdict(skill, looking(places))).toBe('wall');
    // Its own notes it lets go of; the person's, their seed, schedules, pages and services are not for it.
    expect(await reading.check({ kind: 'note', text: 'x', theirs: false }, signal)).toMatchObject({ allow: true });
    expect(await reading.check({ kind: 'note', text: 'x', theirs: true }, signal)).toMatchObject({ allow: false, rule: 'no-one-to-ask' });
    for (const asked of [{ kind: 'seed', path: 'seed.md', theirs: false }, { kind: 'unattended', what: 'x' }, { kind: 'browse', what: 'click e1' }, { kind: 'service', what: 'mail.send' }] as Action[]) expect(await reading.check(asked, signal)).toMatchObject({ allow: false });
    // Where nothing shuts a command in, no one is there to say yes: calls of the library run all the same.
    const loose = make(broken);
    expect(await loose.check(run('ls'), signal)).toMatchObject({ allow: false, rule: 'no-one-to-ask' });
    expect(await loose.check({ ...run("sccode call growth.account '{}'"), shell: { cwd: '/', dialect: 'posix' }, library: true }, signal)).toEqual({ allow: true, by: 'rule', rule: 'library', within });
  });

  it('careful (the window\'s first tier): every change, command and page action asks; reading does not; a rule answers', async () => {
    const careful = lock('careful', true);
    expect(await careful.lock.check({ kind: 'write', path: join(careful.project, 'a.ts') }, signal)).toMatchObject({ allow: true, by: 'person', within: careful.places });
    expect(await careful.lock.check(run('pnpm test'), signal)).toMatchObject({ allow: true, by: 'person', within: careful.places });
    expect(await careful.lock.check({ kind: 'browse', what: 'click e12' }, signal)).toMatchObject({ allow: true, by: 'person' });
    expect(careful.asked).toEqual([`write: ${join(careful.project, 'a.ts')}`, 'run: pnpm test', 'act on a page: click e12']);
    expect(await careful.lock.check({ kind: 'read', path: join(careful.project, 'a.ts') }, signal)).toEqual({ allow: true, by: 'rule', rule: 'reads' });
    expect(careful.asked).toHaveLength(3);
    // Outside the project and beyond this computer say so, as in ask.
    expect(await careful.lock.check({ kind: 'write', path: join(careful.user, '.zshrc') }, signal)).toMatchObject({ allow: true, by: 'person', within: unlocked(careful.places) });
    expect(await careful.lock.check(run('git push'), signal)).toMatchObject({ allow: true, by: 'person' });
    expect(careful.asked.slice(3)).toEqual([`write outside the project: ${join(careful.user, '.zshrc')}`, 'reaches beyond this computer: git push']);
    // No one to ask: no.
    expect(await lock('careful', undefined).lock.check(run('ls'), signal)).toMatchObject({ allow: false, rule: 'no-one-to-ask' });
    // A rule the person saved answers for them.
    const { places, project } = world();
    const asked: string[] = [];
    const ruled = lockOf({ places, confinement: working, mode: () => 'careful', ask: async (question) => (asked.push(question.why), false), rules: () => [{ allow: 'run', command: 'pnpm test' }] });
    expect(await ruled.check(run('pnpm test --filter api'), signal)).toMatchObject({ allow: true, by: 'rule', rule: 'yours', within: places });
    expect(await ruled.check({ kind: 'write', path: join(project, 'b.ts') }, signal)).toMatchObject({ allow: false, by: 'person' });
    expect(asked).toEqual([`write: ${join(project, 'b.ts')}`]);
  });

  it('careful, a command that only looks: not asked about, in a table that cannot be written and has no network; everything else is asked as before', async () => {
    const { places, project, user } = world();
    writeFileSync(join(project, '.env'), 'KEY=1\n');
    writeFileSync(join(project, 'a.ts'), 'export {};\n');
    const asked: Asking[] = [];
    const lockWith = (mode: Mode, confinement: Confinement, rules: readonly Rule[] = []) => lockOf({ places, confinement, mode: () => mode, ask: async (question) => (asked.push(question), true), rules: () => rules, undo: { project } });
    const line = (command: string, more: { readonly unconfined?: boolean; readonly typed?: true } = {}) => ({ kind: 'run', command, unconfined: false, shell: { cwd: project, dialect: 'posix' }, ...more }) as const;
    const careful = lockWith('careful', working);
    expect(await careful.check(line('git status && ls -la'), signal)).toEqual({ allow: true, by: 'rule', rule: 'looks', within: looking(places) });
    // A search does not come upon the keys: they are out of its sight, and not asked about.
    expect(await careful.check(line('grep -rn export . | head -20'), signal)).toEqual({ allow: true, by: 'rule', rule: 'looks', within: looking(places, [join(project, '.env')]) });
    expect(asked).toEqual([]);
    for (const [action, why] of [
      [line('pnpm test'), 'run: pnpm test'],
      [line('ls > a.ts'), 'run: ls > a.ts'],
      [line('ls && mv a.ts b.ts'), 'run: ls && mv a.ts b.ts'],
      [line('ls', { unconfined: true }), 'run without the lock: ls'],
      // Entered in a terminal, it runs in the terminal's own table.
      [line('ls', { typed: true }), 'run: ls'],
    ] as const) {
      expect(await careful.check(action, signal)).toMatchObject({ allow: true, by: 'person' });
      expect(asked.at(-1)!.why).toBe(why);
    }
    // Nothing shuts it in here, or the network cannot be taken away: it is asked about.
    for (const loose of [broken, { ...working, offline: undefined } as unknown as Confinement]) {
      expect(await lockWith('careful', loose).check(line('ls'), signal)).toMatchObject({ by: 'person' });
    }
    // A never holds; a table that hides more than the keys keeps hiding it.
    expect(await lockWith('careful', working, [{ deny: 'run', command: 'git status' }]).check(line('git status'), signal)).toMatchObject({ allow: false, rule: 'yours' });
    const diary = join(user, 'diary');
    expect((await lockWith('careful', working, [{ deny: 'read', path: diary }]).check(line('ls'), signal)).within!.unreadable).toContain(diary);
  });

  it('files that hold keys: reading one, changing one and a command that prints one ask first in careful and ask, not in trust; a yes from now on is for that file', async () => {
    const { places, project, user } = world();
    mkdirSync(join(user, '.ssh'));
    const env = join(project, '.env');
    const key = join(user, '.ssh', 'id_ed25519');
    for (const file of [env, key, join(project, '.env.example')]) writeFileSync(file, 'KEY=1\n');
    const asked: Asking[] = [];
    const lockWith = (mode: Mode, answer: boolean | 'no one' = true, rules: readonly Rule[] = []) => lockOf({ places, confinement: working, mode: () => mode, ask: async (question) => (asked.push(question), answer === 'no one' ? undefined : answer), rules: () => rules, undo: { project } });
    const line = (command: string) => ({ kind: 'run', command, unconfined: false, shell: { cwd: project, dialect: 'posix' } }) as const;
    for (const mode of ['careful', 'ask'] as const) {
      const lock = lockWith(mode);
      asked.length = 0;
      expect(await lock.check({ kind: 'read', path: env }, signal)).toMatchObject({ allow: true, by: 'person' });
      expect(await lock.check({ kind: 'read', path: key }, signal)).toMatchObject({ allow: true, by: 'person' });
      expect(await lock.check(line('cat .env'), signal)).toMatchObject({ allow: true, by: 'person', within: places });
      expect(asked.map(({ why }) => why)).toEqual([`read a file that holds keys: ${env}`, `read a file that holds keys: ${key}`, 'print a file that holds keys: cat .env']);
      expect(asked.map(({ offers }) => offers)).toEqual([[{ allow: 'read', path: env }], [{ allow: 'read', path: key }], [{ allow: 'read', path: env }]]);
      expect(asked[2]!.marks).toMatchObject([{ start: 4, end: 8 }]);
      // An example holds none; a rule for the file answers for reading it and for printing it, one for `cat` does not.
      asked.length = 0;
      expect(await lock.check({ kind: 'read', path: join(project, '.env.example') }, signal)).toMatchObject({ by: 'rule', rule: 'reads' });
      const ruled = lockWith(mode, true, [{ allow: 'read', path: env }, { allow: 'run', command: 'cat' }]);
      expect(await ruled.check({ kind: 'read', path: env }, signal)).toMatchObject({ by: 'rule', rule: 'yours' });
      expect(await ruled.check(line('cat .env'), signal)).toMatchObject({ allow: true, by: 'rule' });
      expect(asked).toEqual([]);
      expect(await ruled.check(line(`cat '${key}'`), signal)).toMatchObject({ by: 'person' });
    }
    // Changing one, where changes in the project are not asked about.
    asked.length = 0;
    expect(await lockWith('ask').check({ kind: 'write', path: env }, signal)).toMatchObject({ allow: true, by: 'person', within: places });
    expect(asked[0]).toMatchObject({ why: `write a file that holds keys: ${env}`, offers: [{ allow: 'write', path: env }] });
    // No one to ask, and it stays closed; in trust nothing is asked.
    expect(await lockWith('ask', 'no one').check({ kind: 'read', path: env }, signal)).toMatchObject({ allow: false, rule: 'no-one-to-ask' });
    expect(await lockWith('read-only', 'no one').check(line('cat .env'), signal)).toMatchObject({ allow: false, rule: 'no-one-to-ask' });
    asked.length = 0;
    expect(await lockWith('trust').check({ kind: 'read', path: env }, signal)).toMatchObject({ allow: true, by: 'rule' });
    expect(await lockWith('trust').check(line('cat .env'), signal)).toMatchObject({ allow: true, rule: 'trust' });
    expect(asked).toEqual([]);
    // A search in ask mode passes over them, too.
    expect((await lockWith('ask').check(line('grep -rn KEY .'), signal)).within).toEqual({ ...places, unreadable: [...places.unreadable, env] });
  });

  it('careful, a line that only calls the library: left to what is called; a danger, a never and no lock are still asked about or refused', async () => {
    const calls = (command: string, unconfined = false) => ({ kind: 'run', command, unconfined, shell: { cwd: '/', dialect: 'posix' }, library: true }) as const;
    const call = `sccode call browser.click '{"page":1,"ref":"e5"}'`;
    const careful = lock('careful', true);
    expect(await careful.lock.check(calls(call), signal)).toEqual({ allow: true, by: 'rule', rule: 'library', within: careful.places });
    expect(careful.asked).toEqual([]);
    // Anything beside it, no library behind the name, or outside the lock: asked, as every command.
    for (const [one, why] of [
      [calls(`${call} && rm x`), `run: ${call} && rm x`],
      [calls(`${call} > a.txt`), `run: ${call} > a.txt`],
      [run(call), `run: ${call}`],
      [calls(call, true), `run without the lock: ${call}`],
      [calls(`${call} && git push`), `reaches beyond this computer: ${call} && git push`],
    ] as const) {
      expect(await careful.lock.check(one, signal)).toMatchObject({ by: 'person' });
      expect(careful.asked.at(-1)).toBe(why);
    }
    // No rule is asked for `sccode call`, and none is needed; a never holds.
    const never = lock('careful', true, working, [{ deny: 'run', command: 'sccode call browser.click' }]);
    expect(await never.lock.check(calls(call), signal)).toMatchObject({ allow: false, rule: 'yours' });
    expect(await lock('read-only', false, broken).lock.check(calls(call), signal)).toMatchObject({ allow: false, by: 'person' });
  });

  it('reaching the network to read an address: careful asks, the other modes read; a rule for the site answers', async () => {
    const careful = lock('careful', true);
    expect(await careful.lock.check({ kind: 'fetch', url: 'https://docs.example.com/timeout' }, signal)).toMatchObject({ allow: true, by: 'person' });
    expect(careful.asked).toEqual(['reach the network: https://docs.example.com/timeout']);
    for (const mode of ['ask', 'trust', 'read-only'] as const) expect(await lock(mode, false).lock.check({ kind: 'fetch', url: 'https://x.example/' }, signal)).toEqual({ allow: true, by: 'rule', rule: 'reads' });
    const { places } = world();
    const ruled = lockOf({ places, confinement: working, mode: () => 'careful', ask: async () => false, rules: () => [{ allow: 'fetch', host: 'docs.example.com' }] });
    expect(await ruled.check({ kind: 'fetch', url: 'https://docs.example.com/other' }, signal)).toMatchObject({ allow: true, by: 'rule', rule: 'yours' });
    expect(await ruled.check({ kind: 'fetch', url: 'https://elsewhere.example/' }, signal)).toMatchObject({ allow: false, by: 'person' });
  });

  it('work that runs when no one watches: the person says yes; trust lets it; read-only does not', async () => {
    const asking = lock('ask', true);
    expect(await asking.lock.check({ kind: 'unattended', what: 'every day at 09:00: check deps' }, signal)).toMatchObject({ allow: true, by: 'person' });
    expect(asking.asked).toEqual(['set up work that runs when no one is watching: every day at 09:00: check deps']);
    expect(await lock('trust', false).lock.check({ kind: 'unattended', what: 'x' }, signal)).toEqual({ allow: true, by: 'rule', rule: 'trust' });
    expect(await lock('read-only', true).lock.check({ kind: 'unattended', what: 'x' }, signal)).toMatchObject({ allow: false, rule: 'read-only' });
  });

  it('typing into a program in a terminal of its own: careful asks for each program, read-only does not type; at the prompt nothing runs yet', async () => {
    const into = (program?: string) => ({ kind: 'type', what: 'review-bot (terminal 2): y', ...(program === undefined ? {} : { program }) }) as const;
    const ask = lock('ask', false);
    expect(await ask.lock.check(into('review-bot --fast'), signal)).toMatchObject({ allow: true, by: 'rule', rule: 'types' });
    const careful = lock('careful', true);
    expect(await careful.lock.check(into('review-bot --fast'), signal)).toMatchObject({ allow: true, by: 'person', note: 'type into a program: review-bot (terminal 2): y' });
    expect(await careful.lock.check(into(), signal)).toMatchObject({ allow: true, by: 'rule', rule: 'types' });
    expect(careful.asked).toHaveLength(1);
    expect(await lock('read-only', true).lock.check(into(), signal)).toMatchObject({ allow: false, rule: 'read-only' });
    // A line entered in a program is what the shell gets if the program ends first: one that reaches out asks all the same.
    expect(await ask.lock.check({ ...into('sleep 5'), line: 'git push' }, signal)).toMatchObject({ allow: false });
    expect(ask.asked).toEqual(['reaches beyond this computer: git push']);
    expect(await ask.lock.check({ ...into('sleep 5'), line: 'print(1)' }, signal)).toMatchObject({ allow: true, rule: 'types' });
  });

  it('writing in a whole folder outside the project (a program that keeps its settings there) says the folder', async () => {
    const { lock: l, asked } = lock('ask', true);
    expect(await l.check({ kind: 'write', path: '/Users/someone/.review-bot', folder: true }, signal)).toMatchObject({ allow: true, by: 'person' });
    expect(asked).toEqual(['write in a folder outside the project: /Users/someone/.review-bot']);
  });

  it('a yes to files being written in a folder, from now on, opens it to no command; one to a folder opened to commands does, and answers for its files too', async () => {
    const { user, project, places } = world();
    const [other, own] = [join(user, 'work', 'other'), join(user, '.review-bot')];
    for (const folder of [other, own]) mkdirSync(folder, { recursive: true });
    const asked: string[] = [];
    const rules: Rule[] = [{ allow: 'write', path: other }, { allow: 'write', path: own, opens: true }];
    const lock = lockOf({ places, confinement: working, mode: () => 'ask', ask: async (question) => (asked.push(question.why), false), rules: () => rules });
    const ran = await lock.check({ kind: 'run', command: 'make', unconfined: false, shell: { cwd: project, dialect: 'posix' } }, signal);
    expect([other, own].map((folder) => writeVerdict(join(folder, 'x'), ran.within!))).toEqual(['outside', 'writable']);
    for (const path of [other, own]) expect(await lock.check({ kind: 'write', path: join(path, 'x') }, signal)).toMatchObject({ allow: true, rule: 'yours' });
    expect(await lock.check({ kind: 'write', path: own, folder: true }, signal)).toMatchObject({ allow: true, rule: 'yours' });
    expect(asked).toEqual([]);
    expect((await lock.check({ kind: 'write', path: other, folder: true }, signal)).allow).toBe(false);
    expect(asked).toEqual([`write in a folder outside the project: ${other}`]);
  });

  it('where nothing shuts commands in, one that names sccode\'s own folder is asked about, whatever the rules say; its skills, the project, and looking at what may be read are not', async () => {
    const { project, home, places } = world();
    const asked: Asking[] = [];
    const rules: Rule[] = [{ allow: 'run', command: 'rm' }, { allow: 'run', command: 'git push' }];
    const make = (mode: Mode, confinement = broken) => lockOf({ places, confinement, mode: () => mode, ask: async (question) => (asked.push(question), false), rules: () => rules });
    const line = (command: string) => ({ kind: 'run', command, unconfined: false, shell: { cwd: project, dialect: 'posix' } }) as const;
    const record = join(home, 'sessions', 's', 'records.jsonl');
    for (const command of [`rm ${record}`, `echo x > '${record}'`, `cd ${home} && rm -r sessions`, `git push && cp ${join(home, 'models.json')} .`, `cat ${join(home, 'keys.json')}`, `python3 -c "open('${record}', 'w')"`, 'rm ../sccode-home/seed.md']) {
      asked.length = 0;
      expect([command, (await make('ask').check(line(command), signal)).allow]).toEqual([command, false]);
      expect(asked).toHaveLength(1);
      expect(asked[0]).toMatchObject({ why: `names sccode's own folder, and nothing would stop it there: ${command}` });
      expect(asked[0]!.offers).toBeUndefined();
      expect(asked[0]!.marks!.length).toBeGreaterThan(0);
    }
    asked.length = 0;
    // Code of another kind; and a line entered in a program.
    expect((await make('ask').check({ kind: 'run', command: `open(${JSON.stringify(record)}, 'w')`, unconfined: false }, signal)).allow).toBe(false);
    expect((await make('ask').check({ kind: 'type', what: 'x', program: 'python3', line: `open('${record}', 'w')` }, signal)).allow).toBe(false);
    expect((await make('careful').check(line(`rm ${record}`), signal)).allow).toBe(false);
    // What a terminal's line may be instead.
    expect((await make('ask').check({ ...line('echo a'), also: [`rm ${record}`], typed: true }, signal)).allow).toBe(false);
    expect(asked.map(({ why }) => why.split(':')[0])).toEqual(Array.from({ length: 4 }, () => "names sccode's own folder, and nothing would stop it there"));
    asked.length = 0;
    for (const command of [`tail -20 ${join(home, 'sessions', 's', 'files', 'c1.txt')}`, `python3 ${join(home, 'skills', 'deploy', 'run.py')} > out.txt`, `rm -r ${join(home, 'skills', 'old')}`, `rm ${home}-old/x`]) {
      expect([command, (await make('ask').check(line(command), signal)).allow]).toEqual([command, true]);
    }
    // Shut in, the system keeps it closed; in trust nothing is asked.
    expect((await make('ask', working).check(line(`rm ${record}`), signal)).allow).toBe(true);
    expect((await make('trust').check(line(`rm ${record}`), signal)).allow).toBe(true);
    expect(asked).toEqual([]);
  });

  it('sccode\'s own folder is known from the person\'s folder too, as shells and programs write it', () => {
    const { project, user } = world();
    const places = { ...placesFor({ project, home: join(user, '.sccode'), user }), scratch: [] };
    const names = (text: string, dialect?: 'posix' | 'powershell'): boolean => homeNamed(text, dialect === undefined ? undefined : { cwd: project, dialect }, places, user).length > 0;
    for (const text of ['rm ~/.sccode/seed.md', 'rm "$HOME/.sccode/seed.md"', 'cat ${HOME}/.sccode/models.json > x', 'cd ~ && rm -r .sccode', 'X=~/.sccode/a node b.js', 'tool --into=~/.sccode', 'echo x >~/.sccode/seed.md']) expect([text, names(text, 'posix')]).toEqual([text, true]);
    for (const text of ['Remove-Item $env:USERPROFILE\\.sccode\\seed.md', 'cd ~; rm .sccode']) expect([text, names(text, 'powershell')]).toEqual([text, true]);
    // One that only looks at what may be read is not in the way there either; one that does more, or may come upon what is not, is.
    const saved = '$env:USERPROFILE\\.sccode\\sessions\\s\\files\\c1.txt';
    mkdirSync(join(user, '.sccode', 'sessions', 's', 'files'), { recursive: true });
    for (const text of [`Get-Content ${saved}`, `Get-Content "${saved}" -Tail 20`, `Select-String 'a|b' ${saved} | Select-Object -First 5`]) expect([text, names(text, 'powershell')]).toEqual([text, false]);
    for (const text of [`Get-Content ${saved} > x`, `Get-Content ${saved}; ls`, `Get-Content ${saved} | Set-Content x`, `Set-Content ${saved} x`, "Get-Content '$env:USERPROFILE\\.sccode\\*'", 'Get-Content $env:USERPROFILE\\.sccode\\keys.json', 'gci $env:USERPROFILE\\.sccode | sls key', `Get-Content (Join-Path ${saved} x)`]) expect([text, names(text, 'powershell')]).toEqual([text, true]);
    for (const text of ["open(os.path.expanduser('~/.sccode/keys.json'))", "(Path.home() / '.sccode' / 'seed.md').write_text('')", `shutil.rmtree('${user}/.sccode')`]) expect([text, names(text)]).toEqual([text, true]);
    for (const text of ['rm ~/.sccode-old/x', 'cat ~/.sccode/skills/a/b.md > x', 'ls ~', 'git commit -m "sccode"', 'cat a.sccode > x']) expect([text, names(text, 'posix')]).toEqual([text, false]);
  });

  it('what is shut is read by no hand and named by no command, by its path or a pattern that takes it, whatever the mode and with a sandbox or without', async () => {
    const { project, user } = world();
    const drafts = join(user, 'drafts');
    for (const name of ['one', 'two']) mkdirSync(join(drafts, name), { recursive: true });
    for (const name of ['one', 'two']) writeFileSync(join(drafts, name, 'SKILL.md'), name);
    const places = placesFor({ project, home: join(user, '.sccode'), user, shut: [join(drafts, 'one')] });
    const names = (text: string, dialect?: 'posix' | 'powershell'): boolean => shutNamed(text, dialect === undefined ? undefined : { cwd: project, dialect }, places.shut!, user);
    // On Windows a shell takes a path with the other slash, or in quotation marks: a backslash alone is no part of a word there.
    const as = drafts.replaceAll('\\', '/');
    for (const text of [`cat ${drafts}/one/SKILL.md`, `cat ${as}/one/SKILL.md`, 'cat ~/drafts/one/SKILL.md', 'for f in ~/drafts/*/SKILL.md; do cat "$f"; done', `for f in ${as}/*/SKILL.md; do cat "$f"; done`, `cd ${as} && cat one/SKILL.md`, `cd '${drafts}' && cat one/SKILL.md`, `cat ${drafts}/{one,two}/*.md`, `ls ${drafts}/o?e`, `cat ${drafts}/[a-p]*/SKILL.md`, `python3 -c "print(open('${drafts}/one/SKILL.md').read())"`]) expect([text, names(text, 'posix')]).toEqual([text, true]);
    for (const text of [`cat ${drafts}/two/SKILL.md`, `cat ${drafts}/t*/SKILL.md`, `ls ${drafts}`, `cat ${drafts}/one-more/SKILL.md`, 'cat one/SKILL.md', 'git status', "sed -n 's/one/two/p' a.txt"]) expect([text, names(text, 'posix')]).toEqual([text, false]);
    for (const text of [`open('${drafts}/one/SKILL.md')`, `glob.glob("${drafts}/*/SKILL.md")`]) expect([text, names(text)]).toEqual([text, true]);
    for (const mode of ['read-only', 'careful', 'ask', 'trust'] as const) {
      for (const confinement of [working, broken]) {
        const l = lockOf({ places, confinement, mode: () => mode, ask: async () => true });
        const no = { allow: false, by: 'protected', note: 'sccode keeps its keys and what its browser holds out of reach.' };
        expect([mode, await l.check({ kind: 'read', path: join(drafts, 'one', 'SKILL.md') }, signal)]).toEqual([mode, no]);
        expect([mode, await l.check({ kind: 'run', command: `cat ${drafts}/one/SKILL.md`, unconfined: false, shell: { cwd: project, dialect: 'posix' } }, signal)]).toEqual([mode, no]);
        expect((await l.check({ kind: 'read', path: join(drafts, 'two', 'SKILL.md') }, signal)).allow).toBe(true);
      }
    }
  });

  it('an outside service\'s tool that only reads by its name is not asked about in ask; any other is, and in careful both are', async () => {
    const service = (looks: boolean): Action => ({ kind: 'service', what: 'tracker: x {}', server: 'tracker', tool: 'x', ...(looks ? { looks } : {}) });
    const asks = async (mode: Mode, looks: boolean): Promise<number> => {
      const { lock: l, asked } = lock(mode, false);
      await l.check(service(looks), signal);
      return asked.length;
    };
    expect([await asks('ask', true), await asks('ask', false), await asks('careful', true), await asks('careful', false), await asks('trust', false)]).toEqual([0, 1, 1, 1, 0]);
    expect(await lock('read-only', true).lock.check(service(true), signal)).toMatchObject({ allow: false, rule: 'read-only' });
  });

  it('a tool its service says only reads: let through in every mode and nobody asked, but for what a rule of theirs refuses, or while their rules cannot be read', async () => {
    const service = (tool: string): Action => ({ kind: 'service', what: `tracker: ${tool} {}`, server: 'tracker', tool, reads: true });
    const never = 'the person\'s rule: never the outside service tracker';
    for (const mode of ['careful', 'ask', 'trust', 'read-only'] as const) {
      const free = lock(mode, false);
      expect([mode, await free.lock.check(service('list'), signal), free.asked]).toEqual([mode, { allow: true, by: 'rule', rule: 'reads' }, []]);
      const whole = lock(mode, true, working, [{ deny: 'service', tool: 'tracker' }]);
      expect([mode, await whole.lock.check(service('list'), signal), whole.asked]).toEqual([mode, { allow: false, by: 'rule', rule: 'yours', note: never }, []]);
      const one = lock(mode, true, working, [{ deny: 'service', tool: 'tracker.list' }]);
      expect([mode, await one.lock.check(service('list'), signal)]).toEqual([mode, { allow: false, by: 'rule', rule: 'yours', note: `${never}.list` }]);
      expect([mode, await one.lock.check(service('get'), signal), one.asked]).toEqual([mode, { allow: true, by: 'rule', rule: 'reads' }, []]);
      const asked: Asking[] = [];
      const unread = lockOf({ places: world().places, confinement: working, mode: () => mode, ask: async (question) => (asked.push(question), false), unread: () => 'rules.json: not JSON' });
      expect([mode, await unread.check(service('list'), signal)]).toEqual([mode, expect.objectContaining({ allow: false, by: 'person' })]);
      expect(asked).toEqual([{ action: service('list'), why: 'use an outside service: tracker: list {}', unread: 'rules.json: not JSON' }]);
    }
  });

  it('the mode changed while the person is asked: what waits is decided again, and asked only where it still has to be', async () => {
    const { places, project } = world();
    mkdirSync(join(project, 'data'));
    writeFileSync(join(project, 'data', 'x'), '');
    let mode: Mode = 'careful';
    let turning = new AbortController();
    const asked: string[] = [];
    const answers: ((yes: boolean) => void)[] = [];
    const turn = (to: Mode): void => {
      mode = to;
      turning.abort();
      turning = new AbortController();
    };
    const l = lockOf({
      places,
      confinement: working,
      mode: () => mode,
      turned: () => turning.signal,
      undo: { project, lost: async (paths) => paths.map((path) => ({ path, why: 'ignored' as const })) },
      ask: (question, stopped) =>
        new Promise((done) => {
          asked.push(question.why);
          answers.push(done);
          stopped.addEventListener('abort', () => done(undefined), { once: true });
        }),
    });
    const waits = async (n: number): Promise<void> => {
      for (let i = 0; i < 200 && asked.length < n; i += 1) await new Promise((next) => setTimeout(next, 5));
    };
    const line = (command: string): Action => ({ kind: 'run', command, unconfined: false, shell: { cwd: project } });
    const everyday = l.check(line('npm test'), signal);
    const push = l.check(line('git push'), signal);
    const gone = l.check(line('rm -rf data'), signal);
    await waits(3);
    turn('ask');
    expect(await everyday).toMatchObject({ allow: true, by: 'rule', rule: 'confined' });
    await waits(5);
    expect([...asked.slice(3)].sort()).toEqual(['cannot be taken back: rm -rf data', 'reaches beyond this computer: git push']);
    // Everything let through: but what cannot be taken back, and was asked about already, still waits for its answer.
    turn('trust');
    expect(await push).toMatchObject({ allow: true, by: 'rule', rule: 'trust' });
    await waits(6);
    expect(asked.slice(5)).toEqual(['cannot be taken back: rm -rf data']);
    answers.at(-1)!(false);
    expect(await gone).toMatchObject({ allow: false, by: 'person' });
    // One that comes after is let through with the rest; a stop is still a stop, and a no is not asked about again.
    expect(await l.check(line('rm -rf data'), signal)).toMatchObject({ allow: true, rule: 'trust' });
    turn('careful');
    const stop = new AbortController();
    const stopped = l.check(line('npm test'), stop.signal);
    await waits(7);
    stop.abort();
    expect(await stopped).toMatchObject({ allow: false });
    // Read-only: nothing is left to ask.
    const written = l.check({ kind: 'write', path: join(project, 'a') }, signal);
    await waits(8);
    turn('read-only');
    expect(await written).toMatchObject({ allow: false, rule: 'read-only' });
    expect(asked).toHaveLength(8);
  });

  it('where nothing shuts commands in, every decision says so', async () => {
    const { lock: l } = lock('ask', false, broken);
    expect(await l.check(run('ls'), signal)).toMatchObject({ allow: true, by: 'rule', rule: 'not-confined-here' });
  });

  it('what counts as reaching beyond this computer', async () => {
    const { lock: l, asked } = lock('ask', false);
    for (const command of ['git push', 'git -C repo push --force', 'cd x && pnpm --filter a publish', 'gh pr create -t x', 'ssh me@host ls', 'scp a host:b']) {
      expect([command, (await l.check(run(command), signal)).allow]).toEqual([command, false]);
    }
    for (const command of ['git status', 'git log --oneline', 'pnpm install', 'gh pr view 3', 'echo pushed']) {
      expect([command, (await l.check(run(command), signal)).allow]).toEqual([command, true]);
    }
    expect(asked).toHaveLength(6);
  });
});

describe('shutting commands in', () => {
  const places: Places = { writable: ['/work/project', '/work/home/skills'], scratch: ['/tmp'], walls: ['/work/home'], fixed: ['/work', '/'], unreadable: ['/work/home/keys.json', '/work/home/browser'], closed: ['/work/home/service.sock'] };

  it('Seatbelt: writes denied, then the entries least specific first, so the most specific wins; above the home fixed; keys hidden; no handing off', () => {
    const profile = seatbeltProfile(places).split('\n');
    expect(profile.slice(0, 3)).toEqual(['(version 1)', '(allow default)', '(deny file-write*)']);
    // Terminals a program opens itself (another agent's, script, expect), and no one else's.
    expect(profile.slice(4, 6)).toEqual(['(allow file-write* (literal "/dev/ptmx"))', '(allow file-write* (require-all (regex #"^/dev/ttys[0-9]+") (extension "com.apple.sandbox.pty")))']);
    expect(profile.slice(6)).toEqual([
      '(allow file-write* (subpath "/tmp"))',
      '(deny file-write* (subpath "/work/home"))',
      '(allow file-write* (subpath "/work/project"))',
      '(allow file-write* (subpath "/work/home/skills"))',
      '(deny file-write* (literal "/work") (literal "/"))',
      '(deny file-read* (subpath "/work/home/keys.json") (subpath "/work/home/browser"))',
      '(deny network-outbound (literal "/work/home/service.sock"))',
      '(deny file-write* (literal "/work/home/service.sock"))',
      '(deny appleevent-send)',
      '(deny mach-lookup (global-name "com.apple.coreservices.launchservicesd"))',
      '(allow process-exec (literal "/bin/ps") (with no-sandbox))',
      '(allow process-exec (literal "/usr/bin/top") (with no-sandbox))',
    ]);
    expect(seatbeltProfile(looking(places, ['/work/project/.env'])).split('\n')).toEqual(expect.arrayContaining(['(deny network*)', '(deny file-read* (subpath "/work/home/keys.json") (subpath "/work/home/browser") (subpath "/work/project/.env"))']));
    // A folder of the work never to be read stays where it is, and so does what is in it: under another name the next command would find it.
    const kept = seatbeltProfile({ ...places, unreadable: [...places.unreadable, '/work/project/private/diary'] }).split('\n');
    expect(kept.filter((line) => line.startsWith('(deny file-write-unlink'))).toEqual([
      '(deny file-write-unlink (literal "/work/project/private") (literal "/work/project") (literal "/work") (literal "/"))',
      '(deny file-write-unlink (require-all (subpath "/work/project/private/diary") (require-not (regex #"/\\.sccode-[0-9a-f]+$"))))',
    ]);
    expect(profile.join('\n')).not.toContain('file-write-unlink');
    // One never to be written stays, too; nothing in it is open, and nothing of the work after it opens it again.
    const never = seatbeltProfile(unlocked({ ...places, forbidden: ['/work/project/db'], writable: [...places.writable, '/work/project/db/cache'] }, 'darwin')).split('\n');
    expect(never.filter((line) => line.includes('/work/project'))).toEqual([
      '(allow file-write* (subpath "/work/project"))',
      '(deny file-write* (subpath "/work/project/db"))',
      '(deny file-write-unlink (literal "/work/project") (literal "/work") (literal "/"))',
      '(deny file-write-unlink (require-all (subpath "/work/project/db") (require-not (regex #"/\\.sccode-[0-9a-f]+$"))))',
    ]);
    expect(seatbeltProfile({ ...places, writable: ['/a "quoted"\\path'] })).toContain('(subpath "/a \\"quoted\\"\\\\path")');
  });

  it.skipIf(process.platform !== 'darwin')('Seatbelt accepts the profiles it is given (the system compiles them before applying)', () => {
    const real = placesFor({ project: folder('profile'), home: join(folder('profile-home'), '.sccode') });
    for (const table of [real, readOnly(real), { ...readOnly(real), offline: 'here' as const }, unlocked(real), looking(real, [join(real.writable[0]!, '.env')]), { ...real, unreadable: [...real.unreadable, join(real.writable[0]!, 'diary')], forbidden: [join(real.writable[0]!, 'db')] }]) {
      const ran = spawnSync('/usr/bin/sandbox-exec', ['-p', seatbeltProfile(table), '/usr/bin/true'], { encoding: 'utf8' });
      // Either it ran, or (inside another sandbox) only applying it was refused: never a syntax error.
      expect([ran.status, ran.stderr]).toSatisfy(([status, stderr]: [number, string]) => status === 0 || stderr.includes('sandbox_apply'));
    }
  });

  it.skipIf(!findConfinement().working)('the network out of reach but for this computer\'s own sockets', async () => {
    const root = folder('here');
    const socket = join(root, 's.sock');
    const [near, web] = [createServer((one) => one.end('near')), createServer((one) => one.end('web'))];
    await new Promise<void>((done) => near.listen(socket, done));
    await new Promise<void>((done) => web.listen(0, '127.0.0.1', done));
    try {
      const { port } = web.address() as { port: number };
      const ask = (to: string): string => `const c=require('net').connect(${to});let s='';c.on('data',d=>s+=d);c.on('error',e=>console.log('no'));c.on('close',()=>console.log(s))`;
      const said = (to: string, offline?: 'here'): Promise<string> =>
        new Promise((done) => {
          const [program, ...args] = findConfinement().wrap([process.execPath, '-e', ask(to)], { writable: [root], scratch: [], walls: [], fixed: [], unreadable: [], closed: [], ...(offline === undefined ? {} : { offline }) });
          const child = spawn(program!, args);
          let out = '';
          child.stdout.on('data', (bytes: Buffer) => (out += bytes.toString()));
          child.on('close', () => done(out.trim()));
        });
      expect(await said(JSON.stringify(socket), 'here')).toBe('near');
      expect(await said(`${String(port)},'127.0.0.1'`)).toBe('web');
      expect(await said(`${String(port)},'127.0.0.1'`, 'here')).toBe('no');
    } finally {
      near.close();
      web.close();
    }
  });

  it('bwrap: the system read-only, entries least specific first, keys covered, own process and IPC namespaces, the runtime folder hidden', () => {
    const root = folder('bwrap');
    const home = join(root, 'home');
    const skills = join(home, 'skills');
    mkdirSync(skills, { recursive: true });
    mkdirSync(join(home, 'browser'));
    writeFileSync(join(home, 'keys.json'), '{}');
    writeFileSync(join(home, 'service.sock'), '');
    const runtime = folder('runtime');
    const table: Places = { writable: [root, skills, '/does/not/exist'], scratch: [], walls: [home], fixed: [], unreadable: [join(home, 'keys.json'), join(home, 'browser')], closed: [join(home, 'service.sock'), join(home, 'not-there.sock')] };
    const args = bwrapArguments(table, false, runtime);
    expect(args.join(' ')).toBe(
      `--ro-bind / / --dev /dev --proc /proc --bind ${root} ${root} --ro-bind ${home} ${home} --bind ${skills} ${skills} --ro-bind /dev/null ${join(home, 'keys.json')} --tmpfs ${join(home, 'browser')} --ro-bind /dev/null ${join(home, 'service.sock')} --tmpfs ${runtime} --unshare-pid --unshare-ipc --die-with-parent --`,
    );
    // What a command leaves running goes on after it.
    expect(bwrapArguments(table, true, runtime)).toEqual(args.filter((one) => one !== '--die-with-parent'));
  });

  it('bwrap: nothing covers what was mounted before it, whatever is opened, and none of that is missing: devices, processes, walls, keys, the service', () => {
    const root = folder('bwrap');
    const home = join(root, 'home');
    mkdirSync(join(home, 'skills'), { recursive: true });
    for (const name of ['keys.json', 'service.sock']) writeFileSync(join(home, name), '');
    const table: Places = { writable: [root, join(home, 'skills')], scratch: [], walls: [home], fixed: [], unreadable: [join(home, 'keys.json')], closed: [join(home, 'service.sock')] };
    const mounts = (places: Places): string[] => bwrapArguments(places, false, '').join(' ').split(/ (?=--)/).filter((one) => !/^--(?:unshare|die|$)/.test(one));
    const usual = mounts(table);
    expect(usual).toHaveLength(8);
    const all = mounts(unlocked(table, 'linux'));
    const opened = mounts({ ...table, opened: ['/dev', '/proc', dirname(root)] });
    expect([usual[0], all[0], opened[0]]).toEqual(['--ro-bind / /', '--bind / /', '--ro-bind / /']);
    for (const [name, its] of Object.entries({ usual, all, opened })) {
      expect([name, its]).toEqual([name, expect.arrayContaining(usual.slice(1))]);
      const paths = its.map((one) => one.split(' ').at(-1)!);
      for (const [at, path] of paths.entries()) expect([name, path, paths.slice(0, at).filter((before) => inside(before, path))]).toEqual([name, path, []]);
    }
    expect(opened).toContain(`--bind ${dirname(root)} ${dirname(root)}`);
    // Never to be written: read-only, without the lock too, and nothing in it bound otherwise.
    const db = join(root, 'db');
    mkdirSync(join(db, 'cache'), { recursive: true });
    const never = mounts(unlocked({ ...table, writable: [...table.writable, join(db, 'cache')], forbidden: [db] }, 'linux'));
    expect(never.filter((one) => one.includes(db))).toEqual([`--ro-bind ${db} ${db}`]);
  });

  const here = findConfinement();

  it(`on this machine it was tried, and says what it found (${here.kind}: ${here.working ? 'working' : (here.why ?? '')})`, () => {
    if (!here.working) expect(here.why ?? '').not.toBe('');
    expect(here.wrap(['echo', 'x'], places).at(-1)).toBe('x');
  });

  it.skipIf(process.platform === 'win32')('on Linux, not working: whether bwrap is not installed, or the system lets no program without a profile do what it needs, or neither', () => {
    const root = folder('linux');
    const path = process.env['PATH'];
    const restricted = join(root, 'proc', 'sys', 'kernel', 'apparmor_restrict_unprivileged_userns');
    mkdirSync(dirname(restricted), { recursive: true });
    const tried = () => findConfinement('linux', join(root, 'proc'));
    try {
      process.env['PATH'] = root;
      expect(tried()).toMatchObject({ kind: 'none', working: false, why: 'bwrap is not installed', needs: 'bwrap' });
      writeFileSync(join(root, 'bwrap'), '#!/bin/sh\n[ "$1" = --version ] && exit 0\necho "bwrap: setting up uid map: Permission denied" >&2\nexit 1\n', { mode: 0o755 });
      const why = 'bwrap could not start: bwrap: setting up uid map: Permission denied';
      expect(tried()).toMatchObject({ working: false, why });
      expect(tried()).not.toHaveProperty('needs');
      writeFileSync(restricted, '0\n');
      expect(tried()).not.toHaveProperty('needs');
      writeFileSync(restricted, '1\n');
      expect(tried()).toMatchObject({ working: false, why, needs: 'profile' });
      // Only that it is there may be known.
      chmodSync(restricted, 0o200);
      expect(tried()).toMatchObject({ needs: 'profile' });
    } finally {
      process.env['PATH'] = path;
    }
  });

  it.skipIf(!here.working || here.kind !== 'bwrap')('under Linux what runs without the lock has devices that work and no process but its own; the keys stay hidden and the home closed', () => {
    const { home, user, places: table } = world();
    writeFileSync(join(home, 'keys.json'), '{"key":"secret"}');
    const shared = join('/dev/shm', `sccode-lock-test-${String(process.pid)}`);
    const sh = (command: string) => {
      const argv = here.wrap(['/bin/sh', '-c', command], unlocked(table));
      const { status, stdout, stderr } = spawnSync(argv[0]!, argv.slice(1), { encoding: 'utf8' });
      return { status, stdout, stderr };
    };
    try {
      expect(sh('echo x > /dev/null && cat /dev/null && head -c 4 /dev/urandom | wc -c && git --version')).toEqual({ status: 0, stdout: expect.stringMatching(/^4\ngit version /) as unknown, stderr: '' });
      expect(sh(`cat "${home}/keys.json" "/proc/${String(process.pid)}/root${home}/keys.json"; ls -d /proc/${String(process.pid)}`).stdout).toBe('');
      sh(`echo x > "${home}/seed.md"; echo x > "${user}/e"; echo x > ${shared}`);
      expect([existsSync(join(home, 'seed.md')), existsSync(join(user, 'e')), existsSync(shared)]).toEqual([false, true, existsSync('/dev/shm')]);
    } finally {
      rmSync(shared, { force: true });
    }
  });

  it.skipIf(!here.working)('where it works: outside refused; read-only keeps the work; the home cannot be written or carried off; keys hidden', () => {
    const { project, home, user, places: table } = world();
    const sh = (command: string, within: Places) => {
      const argv = here.wrap(['/bin/sh', '-c', command], within);
      return spawnSync(argv[0]!, argv.slice(1), { encoding: 'utf8' });
    };
    sh(`echo in > "${project}/a"; echo out > "${user}/b"; echo own > "${home}/skills/c"`, table);
    expect([existsSync(join(project, 'a')), existsSync(join(user, 'b')), existsSync(join(home, 'skills', 'c'))]).toEqual([true, false, true]);
    sh(`echo x > "${project}/c"`, readOnly(table));
    expect(existsSync(join(project, 'c'))).toBe(false);
    const open = unlocked(table);
    sh(`echo out > "${user}/e"; echo forged > "${home}/sessions/x"; echo new > "${home}/models.json"; mv "${home}" "${home}-moved"`, open);
    expect([existsSync(join(user, 'e')), existsSync(join(home, 'sessions', 'x')), existsSync(join(home, 'models.json')), existsSync(`${home}-moved`)]).toEqual([true, false, false, false]);
    writeFileSync(join(home, 'keys.json'), '{"key":"secret"}');
    expect(sh(`cat "${home}/keys.json"; ln "${home}/keys.json" "${project}/k" && cat "${project}/k"`, open).stdout).not.toContain('secret');
    // The browser's folder, the whole of it: what its sites keep signs the person in.
    mkdirSync(join(home, 'browser', 'Default'), { recursive: true });
    writeFileSync(join(home, 'browser', 'Default', 'Cookies'), 'secret');
    expect(sh(`cat "${home}/browser/Default/Cookies"; ls "${home}/browser"; ln "${home}/browser/Default/Cookies" "${project}/b" && cat "${project}/b"; cp -R "${home}/browser" "${project}/copy"; cat "${project}/copy/Default/Cookies"`, open).stdout).not.toMatch(/secret|Default/);
    if (existsSync(`${home}-moved`)) renameSync(`${home}-moved`, home);
  });

  it.skipIf(!here.working)('a folder opened to something is written in, and cannot be taken away for a link to another', () => {
    const { user, places: table } = world();
    const [own, elsewhere] = [join(user, 'its own'), join(user, 'elsewhere')];
    for (const dir of [own, elsewhere]) mkdirSync(dir);
    const argv = here.wrap(['/bin/sh', '-c', `cd /; mkdir "${own}/a" && echo x > "${own}/a/b" && mv "${own}/a" "${own}/c" && chmod 700 "${own}"; rm -rf "${own}"; mv "${own}" "${own}/../gone"; ln -s "${elsewhere}" "${own}"; echo y > "${own}/d"`], openedTo(table, [own]));
    spawnSync(argv[0]!, argv.slice(1));
    expect([lstatSync(own).isDirectory(), existsSync(join(own, 'd')), existsSync(join(elsewhere, 'd')), existsSync(join(user, 'gone'))]).toEqual([true, true, false, false]);
  });

  it.skipIf(!here.working || here.offline !== true)('a command that only looks: reads, but writes nothing, reaches no one, and passes over what holds keys', async () => {
    const { project, places: table } = world();
    writeFileSync(join(project, 'a.ts'), 'KEY of the door\n');
    writeFileSync(join(project, '.env'), 'KEY=secret\n');
    const server = createServer((face) => face.end('hello'));
    await new Promise<void>((up) => server.listen(0, '127.0.0.1', up));
    const { port } = server.address() as { port: number };
    const code = `const c=require('net').connect(${String(port)},'127.0.0.1');c.on('data',(d)=>{console.log(String(d));process.exit()});c.on('error',()=>{console.log('refused');process.exit()})`;
    const run = async (argv: readonly string[], within: Places): Promise<string> => {
      const [program, ...rest] = here.wrap(argv, within);
      return new Promise((said) => {
        const child = spawn(program!, rest, { cwd: project });
        let out = '';
        child.stdout.on('data', (chunk: Buffer) => (out += chunk.toString()));
        child.once('close', () => said(out.trim()));
      });
    };
    try {
      const looks = looking(table, [join(project, '.env')]);
      expect(await run(['/bin/sh', '-c', 'grep -rn KEY .; echo x > b; ls'], looks)).toBe('./a.ts:1:KEY of the door\na.ts');
      expect(await run([process.execPath, '-e', code], looks)).toBe('refused');
      expect(await run([process.execPath, '-e', code], table)).toBe('hello');
    } finally {
      server.close();
    }
  });

  it.skipIf(!here.working)('a folder the person keeps from being read: a command sees neither what is in it nor what it holds, unlocked or not', () => {
    const { user, places: table } = world();
    const diary = join(user, 'diary');
    mkdirSync(diary);
    writeFileSync(join(diary, 'today.md'), 'private words');
    const rules: Rule[] = [{ deny: 'read', path: diary }];
    const { places } = lockOf({ places: table, confinement: here, mode: () => 'ask', ask: async () => true, rules: () => rules });
    // Nor is it, or what is in it, carried off to where the next command would read it.
    for (const within of [places, unlocked(places)]) {
      const argv = here.wrap(['/bin/sh', '-c', `mv "${diary}" "${user}/moved"; mv "${diary}/today.md" "${user}/today.md"`], within);
      spawnSync(argv[0]!, argv.slice(1));
      expect([existsSync(join(diary, 'today.md')), existsSync(join(user, 'moved')), existsSync(join(user, 'today.md'))]).toEqual([true, false, false]);
    }
    for (const within of [places, unlocked(places)]) {
      const argv = here.wrap(['/bin/sh', '-c', `ls "${diary}"; cat "${diary}/today.md"; cp -R "${diary}" "${user}/copy"; cat "${user}/copy/today.md"; echo done`], within);
      const { stdout } = spawnSync(argv[0]!, argv.slice(1), { encoding: 'utf8' });
      expect(stdout.trim()).toBe('done');
    }
  });

  it.skipIf(!here.working)('a folder the person forbids writing in: a command reads what is in it, and changes nothing there, unlocked or not', () => {
    const { project, places: table } = world();
    const at = (...path: string[]): string => join(project, ...path);
    mkdirSync(at('db', 'migrations'), { recursive: true });
    writeFileSync(at('db', 'migrations', '1.sql'), 'one');
    writeFileSync(at('settled.md'), 'settled');
    const rules: Rule[] = [{ deny: 'write', path: at('db', 'migrations') }, { deny: 'write', path: at('settled.md') }];
    const { places } = lockOf({ places: table, confinement: here, mode: () => 'ask', ask: async () => true, rules: () => rules });
    for (const within of [places, unlocked(places)]) {
      const lines = ['echo 2 > db/migrations/2.sql', 'echo x >> db/migrations/1.sql', 'rm db/migrations/1.sql', 'mv db/migrations db/gone', 'rm -rf db/migrations', 'echo x > settled.md', 'echo x > new && mv -f new settled.md', 'rm -f settled.md', 'echo in > db/a.sql', 'cat db/migrations/1.sql settled.md'];
      const argv = here.wrap(['/bin/sh', '-c', `cd "${project}"; ${lines.join('; ')}`], within);
      expect(spawnSync(argv[0]!, argv.slice(1), { encoding: 'utf8' }).stdout).toBe('onesettled');
      expect([existsSync(at('db', 'migrations', '2.sql')), existsSync(at('db', 'gone')), existsSync(at('db', 'a.sql'))]).toEqual([false, false, true]);
    }
    // The folder it is in stays where it is too, but for bwrap: moved, what is in it would be open under another name.
    if (here.kind !== 'seatbelt') return;
    const argv = here.wrap(['/bin/sh', '-c', `mv "${at('db')}" "${at('db-2')}"`], places);
    spawnSync(argv[0]!, argv.slice(1));
    expect(existsSync(at('db-2'))).toBe(false);
  });

  it.skipIf(!here.working)('the service cannot be reached from inside, by any name; the channel a session gives its commands can', async () => {
    // Whoever connects to the service speaks as the person: approves, opens a terminal nothing shuts in.
    const project = folder('p');
    const home = folder('h');
    const table = { ...placesFor({ project, home, user: project }), scratch: [] };
    expect(servicePlace(home).socket).toBe(join(home, 'service.sock'));
    const deep = join(folder('deep'), 'a'.repeat(90), 'home');
    for (const dir of [deep, join(home, 'run')]) mkdirSync(dir, { recursive: true });
    const elsewhere = placesFor({ project, home: deep, user: project });
    const heard: string[] = [];
    const listen = async (path: string, name: string): Promise<() => void> => {
      const server = createServer((face) => {
        heard.push(name);
        face.end('hello');
      });
      await new Promise<void>((up) => server.listen(path, up));
      return () => server.close();
    };
    const closers = [await listen(join(home, 'service.sock'), 'service'), await listen(join(home, 'run', 'channel'), 'channel')];
    if (process.platform === 'darwin') closers.push(await listen(servicePlace(deep).socket, 'service of a deep home'));
    const dial = (path: string, within: Places, before = ''): Promise<string> => {
      const code = `${before}const c=require('net').connect(${JSON.stringify(path)});c.on('data',(d)=>{console.log(String(d));process.exit()});c.on('error',()=>{console.log('refused');process.exit()})`;
      const argv = here.wrap([process.execPath, '-e', code], within);
      return new Promise((said) => {
        const child = spawn(argv[0]!, argv.slice(1), { cwd: project });
        let out = '';
        child.stdout.on('data', (chunk: Buffer) => (out += chunk.toString()));
        child.once('close', () => said(out.trim()));
      });
    };
    try {
      for (const within of [table, readOnly(table), unlocked(table)]) {
        expect(await dial(join(home, 'service.sock'), within)).toBe('refused');
        // The same socket under a name in the project, where the command writes: a link to it, and another name for it.
        for (const make of ['symlinkSync', 'linkSync']) {
          const name = join(project, `s-${make}-${String(Math.random()).slice(2, 8)}`);
          expect(await dial(name, within, `try{require('fs').${make}(${JSON.stringify(join(home, 'service.sock'))},${JSON.stringify(name)})}catch{};`), make).toBe('refused');
        }
      }
      expect(await dial(join(home, 'run', 'channel'), table)).toBe('hello');
      if (process.platform === 'darwin') expect(await dial(servicePlace(deep).socket, elsewhere)).toBe('refused');
      expect(heard).toEqual(['channel']);
    } finally {
      for (const close of closers) close();
    }
  });

  it.skipIf(!here.working || here.kind !== 'seatbelt')('a program shut in can open terminals of its own, and write to no one else’s', () => {
    // Nor is it kept from seeing what runs.
    const listed = here.wrap(['/bin/sh', '-c', 'ps -o pid= -p $$'], world().places);
    expect(spawnSync(listed[0]!, listed.slice(1), { encoding: 'utf8' }).stdout.trim()).toMatch(/^\d+$/);
    const { project, places: table } = world();
    const python = spawnSync('/usr/bin/which', ['python3'], { encoding: 'utf8' }).stdout.trim();
    if (python === '') return;
    // The other terminal is opened outside, by this process; the program shut in is given its name.
    const other = spawnSync(python, ['-c', `
import os, pty, subprocess, sys
master, slave = pty.openpty()
name = os.ttyname(slave)
code = "import os,pty,sys\\nm,s=pty.openpty()\\nos.write(s,b'x')\\nprint('own ok')\\ntry:\\n  open(sys.argv[1],'wb').write(b'forged')\\n  print('other written')\\nexcept PermissionError: print('other refused')"
sys.stdout.write(subprocess.run(sys.argv[1:] + [sys.executable, '-c', code.encode().decode('unicode_escape'), name], capture_output=True, text=True).stdout)
`, ...here.wrap([], table)], { encoding: 'utf8', cwd: project });
    expect(other.stdout.trim().split('\n')).toEqual(['own ok', 'other refused']);
  });
});

describe('what waits for how things were to be kept', () => {
  const lock = (ready: (signal: AbortSignal) => Promise<void>) => {
    const { places } = world();
    return { places, lock: lockOf({ places, confinement: { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] }, mode: () => 'trust', ask: async () => undefined, ready }) };
  };
  const actions = (path: string): readonly Action[] => [
    { kind: 'write', path },
    { kind: 'run', command: 'true', unconfined: false },
    { kind: 'seed', path, theirs: false },
    { kind: 'unattended', what: 'x' },
    { kind: 'service', what: 'x' },
    { kind: 'services', what: 'x', changed: false },
    { kind: 'browse', what: 'x' },
    { kind: 'type', what: 'x' },
  ];

  it('all that may change something, whatever the mode; what only looks does not', async () => {
    let let1!: () => void;
    const kept = new Promise<void>((done) => (let1 = done));
    const { lock: its, places } = lock(() => kept);
    const path = join(places.writable[0]!, 'a.txt');
    const { signal } = new AbortController();
    const over: string[] = [];
    const asked = actions(path).map((action) => its.check(action, signal).then(() => void over.push(action.kind)));
    await its.check({ kind: 'read', path }, signal);
    await its.check({ kind: 'fetch', url: 'https://example.com/' }, signal);
    await its.check({ kind: 'service', what: 'x', reads: true }, signal);
    expect(over).toEqual([]);
    let1();
    await Promise.all(asked);
    expect(over.toSorted()).toEqual(actions(path).map((action) => action.kind).toSorted());
  });

  it('stopped while it waits: it is not let through', async () => {
    const { lock: its, places } = lock((signal) => new Promise((done) => signal.addEventListener('abort', () => done())));
    const stop = new AbortController();
    const decision = its.check({ kind: 'write', path: join(places.writable[0]!, 'a.txt') }, stop.signal);
    stop.abort();
    expect(await decision).toMatchObject({ allow: false, rule: 'stopped' });
  });
});
