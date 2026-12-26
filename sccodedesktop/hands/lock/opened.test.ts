/** Folders outside the project opened to what commands run, and what a program says it was kept from writing. */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

import type { Rule } from '@sccode/home/store';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

import type { Confinement } from './confine.ts';
import { lockOf, type Action, type Mode } from './lock.ts';
import { foldersNamed, isOwn, refusedIn, refusedSaid } from './opened.ts';
import { placesFor, real, writeVerdict } from './places.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});
afterEach(() => vi.unstubAllEnvs());
const { signal } = new AbortController();
const shutIn: Confinement = { kind: 'none', working: true, wrap: (argv) => [...argv] };

/** A person's folder with a program's own in it, a project, and sccode's home; nothing of it is a temporary folder to the lock. */
function world(mode: Mode = 'ask', { rules = [], say = false, confinement = shutIn }: { rules?: Rule[]; say?: boolean; confinement?: Confinement } = {}) {
  const user = real(mkdtempSync(join(tmpdir(), 'sccode-opened-')));
  made.push(user);
  // The lock knows the person's folder from the system.
  for (const name of ['HOME', 'USERPROFILE']) vi.stubEnv(name, user);
  const project = join(user, 'project');
  for (const path of [project, join(user, '.own', 'run'), join(user, '.config', 'tool'), join(user, '.ssh'), join(user, '.sccode')]) mkdirSync(path, { recursive: true });
  const places = { ...placesFor({ project, home: join(user, '.sccode'), user }), scratch: [] };
  const asked: { why: string; offers: number; dangers: number }[] = [];
  const lock = lockOf({ places, confinement, mode: () => mode, rules: () => rules, undo: { project }, ask: async ({ why, offers, dangers }) => (asked.push({ why, offers: offers?.length ?? 0, dangers: dangers?.length ?? 0 }), say) });
  const run = (command: string, more: Partial<Extract<Action, { kind: 'run' }>> = {}): Action => ({ kind: 'run', command, unconfined: false, shell: { cwd: project, dialect: 'posix' }, ...more });
  return { user, project, places, lock, asked, run, own: join(user, '.own') };
}

describe('a program\'s own folder', () => {
  it('is no repository, nor a folder in one: what is left among its hooks runs by itself', () => {
    const user = real(mkdtempSync(join(tmpdir(), 'sccode-own-')));
    made.push(user);
    for (const path of ['work/tool/.git', 'work/tool/src', '.tool/run', '.git']) mkdirSync(join(user, path), { recursive: true });
    expect(['work/tool', 'work/tool/src', '.tool', '.tool/run'].map((path) => isOwn(join(user, path), user, {}))).toEqual([false, false, true, true]);
  });

  it('is one in the person\'s folder that nothing starts from, no other program shares, and that holds no sign-ins', () => {
    const user = '/home/person';
    const own = (path: string, env = { PATH: ['/usr/bin', '/home/person/.tool/bin'].join(delimiter) }): boolean => isOwn(join(user, path), user, env);
    for (const path of ['.own', '.own/run', '.config/tool', '.local/share/tool', '.local/state/tool', 'Library/Application Support/Tool', 'AppData/Roaming/Tool', 'work/other-project', '.tool/run']) expect([path, own(path)]).toEqual([path, true]);
    for (const path of [
      '', '..', '../..', '.config', '.local', '.local/share', 'Library', 'Library/Application Support', 'Documents', 'Desktop',
      '.ssh', '.ssh/sockets', '.gnupg', '.aws', '.docker', '.config/autostart', '.config/systemd/user', '.config/git', '.config/fish/conf.d', '.oh-my-zsh/custom', 'Library/LaunchAgents', '.local/bin', 'bin',
      'Documents/WindowsPowerShell', 'AppData/Roaming/Microsoft/Windows/Start Menu/Programs/Startup', '.LOCAL/bin',
      // On PATH, and one that holds such a folder.
      '.tool/bin', '.tool',
    ]) expect([path, own(path)]).toEqual([path, false]);
    if (process.platform !== 'win32') for (const path of ['/', '/etc', '/etc/x', '/usr/local/share', '/Library/LaunchDaemons', '/opt/homebrew', '/home']) expect([path, isOwn(path, user, {})]).toEqual([path, false]);
  });

  it('as named by the model: from the project, from the person\'s folder, once each; a file is none', () => {
    const { user, project, own } = world();
    expect(foldersNamed(['~/.own', own, '../.config/tool', '', 3], project, user)).toEqual({ folders: [own, join(user, '.config', 'tool')] });
    expect(foldersNamed(undefined, project, user)).toEqual({ folders: [] });
    expect(foldersNamed('~/.own', project, user)).toEqual({ folders: [own] });
    writeFileSync(join(user, '.zshrc'), '');
    expect(foldersNamed(['~/.zshrc'], project, user)).toEqual({ not: `writable names folders, and ${join(user, '.zshrc')} is a file.` });
  });
});

describe('opened to a command', () => {
  it('only that folder, for that command; deleting there is asked about each time', async () => {
    const { lock, run, own, user, asked, project } = world('ask', { say: true });
    const { within } = await lock.check(run('tool', { opens: [own] }), signal);
    expect(asked).toEqual([]);
    expect([join(own, 'run', 's.sock'), join(user, '.zshrc'), join(user, '.sccode', 'rules.json'), join(project, 'a')].map((path) => writeVerdict(path, within!))).toEqual(['writable', 'outside', 'wall', 'writable']);
    expect(writeVerdict(own, (await lock.check(run('tool'), signal)).within!)).toBe('outside');
    // In quotes: bare, a shell takes the backslashes of a path on Windows away.
    const deletes = `rm -rf '${join(own, 'run')}'`;
    await lock.check(run(deletes, { opens: [own] }), signal);
    expect(asked).toEqual([{ why: `cannot be taken back: ${deletes}`, offers: 0, dangers: 1 }]);
    // Shut in without it, the system refuses that anyway.
    await lock.check(run(deletes), signal);
    expect(asked).toHaveLength(1);
  });

  it('by a rule of the person\'s, to all that runs from then on; not for one from which something starts, nor for a file', async () => {
    const { user } = world();
    writeFileSync(join(user, 'notes.md'), '');
    const open = async (rule: (user: string) => string, path: (user: string) => string): Promise<string> => {
      const rules: Rule[] = [];
      const { lock, run, user: its } = world('ask', { rules });
      writeFileSync(join(its, 'notes.md'), '');
      rules.push({ allow: 'write', path: rule(its), opens: true });
      return writeVerdict(path(its), (await lock.check(run('tool'), signal)).within!);
    };
    expect(await open((its) => join(its, '.ssh'), (its) => join(its, '.ssh', 'config'))).toBe('outside');
    expect(await open((its) => its, (its) => join(its, '.zshrc'))).toBe('outside');
    expect(await open((its) => join(its, 'notes.md'), (its) => join(its, 'notes.md'))).toBe('outside');
    expect(await open((its) => join(its, '.own'), (its) => join(its, '.own', 'run', 's.sock'))).toBe('writable');
    expect(await open((its) => join(its, '.own'), (its) => join(its, '.owner'))).toBe('outside');
  });

  it('a yes for the folder can be one from now on; for one from which something starts, for this once', async () => {
    const { lock, asked, own, user } = world('ask', { say: true });
    await lock.check({ kind: 'write', path: own, folder: true }, signal);
    await lock.check({ kind: 'write', path: join(user, '.ssh'), folder: true }, signal);
    expect(asked).toEqual([{ why: `write in a folder outside the project: ${own}`, offers: 1, dangers: 0 }, { why: `write in a folder outside the project: ${join(user, '.ssh')}`, offers: 0, dangers: 0 }]);
    expect(await lock.check({ kind: 'write', path: join(user, '.sccode'), folder: true }, signal)).toMatchObject({ allow: false, by: 'protected' });
    expect(await lock.check({ kind: 'write', path: user, folder: true }, signal)).toMatchObject({ allow: false, by: 'protected' });
  });

  it('read-only opens nothing', async () => {
    const { lock, own, run } = world('read-only', { rules: [], say: true });
    expect(await lock.check({ kind: 'write', path: own, folder: true }, signal)).toMatchObject({ allow: false });
    expect(writeVerdict(own, (await lock.check(run('tool', { opens: [own] }), signal)).within!)).not.toBe('writable');
  });
});

describe('a line in a terminal opened without the lock', () => {
  it('with the person\'s yes: an ordinary one is not asked about again in ask; what cannot be taken back, reaches out or shows keys is, and so is each in careful', async () => {
    const lines = async (mode: Mode, agreed: boolean): Promise<string[]> => {
      const { lock, run, project, asked } = world(mode);
      writeFileSync(join(project, '.env'), 'x');
      for (const command of ['ls', 'tool --start > out.log', 'rm -rf ../.own', 'git push', 'cat .env']) await lock.check(run(command, { unconfined: true, typed: true, ...(agreed ? { agreed: true } : {}) }), signal);
      return asked.map(({ why }) => why.split(': ')[0]!);
    };
    const held = ['cannot be taken back', 'reaches beyond this computer', 'print a file that holds keys'];
    expect(await lines('ask', true)).toEqual(held);
    expect(await lines('ask', false)).toEqual(['run without the lock', 'run without the lock', 'cannot be taken back', 'reaches beyond this computer', 'run without the lock']);
    expect(await lines('careful', true)).toEqual(['run without the lock', 'run without the lock', 'cannot be taken back', 'reaches beyond this computer', 'run without the lock']);
    expect(await lines('trust', true)).toEqual([]);
  });
});

describe('what a program was kept from writing', () => {
  it('is read off its own words, however it puts them', () => {
    const { places, user, own } = world();
    const at = join(own, 'run', 's.sock');
    mkdirSync(join(user, 'Library', 'Application Support', 'Tool'), { recursive: true });
    for (const text of [
      `Error: listen EPERM: operation not permitted ${at}`, `Error: EPERM: operation not permitted, open '${at}'`, `PermissionError: [Errno 1] Operation not permitted: '${at}'`, `OSError: [Errno 30] Read-only file system: '${at}'`,
      `zsh: operation not permitted: ${at}`, `sh: ${at}: Operation not permitted`, `touch: cannot touch '${at}': Read-only file system`, `open ${at}: operation not permitted`, `fatal: could not bind (${at}): Operation not permitted.`, `bash: line 1: ~/.own/run/s.sock: Read-only file system`,
    ]) expect([text, refusedIn(`before\n${text}\nafter`, places, user)]).toEqual([text, [at]]);
    const spaced = join(user, 'Library', 'Application Support', 'Tool', 'lock');
    expect(refusedIn(`mkdir: ${spaced}: Operation not permitted`, places, user)).toEqual([spaced]);
  });

  it('and is said only of what is so: nothing of a place that can be written, of sccode\'s own, of other refusals, of what is not there', () => {
    const { places, user, project, own } = world();
    for (const text of [`EPERM: operation not permitted, open '${join(project, 'a')}'`, `cat: ${join(user, '.sccode', 'keys.json')}: Operation not permitted`, `sh: ${join(own, 'x')}: Permission denied`, `kill: 312: Operation not permitted`, 'operation not permitted /no/such/place/at/all', 'all well']) {
      expect([text, refusedSaid(text, places, user)]).toEqual([text, undefined]);
    }
    expect(refusedSaid(`EPERM: operation not permitted, mkdir '${join(own, 'x')}'`, places, user)).toBe(`(the lock lets nothing be written at ${join(own, 'x')}, outside the project; writable opens the folders it names)`);
    expect(refusedIn(`~/.own/x % echo operation not permitted`, places, user)).toEqual([]);
    expect(refusedSaid(`mkdir: ${join(user, '.new')}: Operation not permitted`, places, user)).toContain('writable opens');
    // Not offered for what a shell reads as it starts, nor where something starts from.
    expect(refusedSaid(`sh: ${join(user, '.zshrc')}: Operation not permitted`, places, user)).toBe(`(the lock lets nothing be written at ${join(user, '.zshrc')}, outside the project)`);
    expect(refusedSaid(`sh: ${join(user, '.ssh', 'config')}: Operation not permitted`, places, user)).not.toContain('writable opens');
    // A rule of the person's forbids it: in the project or not, and no folder named opens it.
    expect(refusedSaid(`sh: ${join(own, 'x')}: Operation not permitted`, { ...places, forbidden: [own] }, user)).toBe(`(the lock lets nothing be written at ${join(own, 'x')})`);
  });
});
