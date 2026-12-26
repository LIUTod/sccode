/**
 * Folders outside the project opened to what commands run: a program's own in the person's folder, where it keeps its
 * settings, its record, the socket it listens on. A program shut in cannot start without it, and the way round is to
 * drop the sandbox whole; one folder is less. It is the person who opens one: for one command or one terminal, or, by a
 * rule of theirs, for all that runs from then on.
 *
 * And what a program was kept from writing, taken from its own words: the system refuses, and the program says that an
 * operation was not permitted, seldom that a sandbox did it.
 */

import { existsSync, mkdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, isAbsolute, join, relative, resolve } from 'node:path';

import { asWindows } from '../gitbash.ts';
import { fromHome, inside, real, temporary, writeVerdict, type Places } from './places.ts';
import { holdsKeys } from './secrets.ts';

/** In the person's folder, those that hold more than one program's things, or the person's own: one in them can be opened, not they. */
const SHARED: ReadonlySet<string> = new Set([
  '', '.config', '.local', '.local/share', '.local/state', '.cache', 'Library', 'Library/Application Support', 'Library/Preferences', 'Library/Containers', 'Library/Group Containers', 'AppData', 'AppData/Local', 'AppData/LocalLow', 'AppData/Roaming',
  'Desktop', 'Documents', 'Downloads', 'Pictures', 'Music', 'Movies', 'Videos', 'Public', 'OneDrive',
].map((path) => path.toLowerCase()));
/** Those from which something is started by itself, read by every shell, or run by its name; and those with sign-ins of more than their own program. */
const STARTS: readonly string[] = [
  '.ssh', '.gnupg', '.aws', '.azure', '.kube', '.docker', '.password-store', '.config/gcloud', '.config/gh', '.config/git',
  '.config/autostart', '.config/systemd', '.config/environment.d', '.config/fish', '.config/zsh', '.config/bash', '.config/nushell', '.config/powershell', '.local/bin', '.local/share/applications', '.local/share/systemd', '.local/share/keyrings', 'bin',
  '.zshrc', '.zshenv', '.zprofile', '.zlogin', '.zlogout', '.bashrc', '.bash_profile', '.bash_login', '.bash_logout', '.profile', '.xprofile', '.xsession', '.xinitrc', '.pam_environment', '.gitconfig', '.npmrc', '.vimrc', '.tmux.conf',
  '.oh-my-zsh', '.zsh', '.zshrc.d', '.zsh_plugins', '.bash', '.bashrc.d', '.bash_it', '.zprezto', '.zinit', '.antigen',
  'Library/LaunchAgents', 'Library/LaunchDaemons', 'Library/Keychains', 'Library/Services', 'Library/Scripts', 'Library/Application Scripts', 'Library/PreferencePanes', 'Library/Input Methods', 'Library/QuickLook', 'Applications',
  'Documents/PowerShell', 'Documents/WindowsPowerShell', 'AppData/Roaming/Microsoft', 'AppData/Local/Microsoft',
];
/** The system's, and what is installed for everyone. */
const SYSTEMS: readonly string[] = ['/bin', '/sbin', '/usr', '/etc', '/opt', '/lib', '/lib64', '/boot', '/dev', '/proc', '/sys', '/run', '/root', '/var', '/private/etc', '/private/var', '/System', '/Library', '/Applications', '/cores', '/nix', '/snap'];

const folded = (path: string): string => path.split(/[\\/]/).filter((part) => part !== '').join('/').toLowerCase();
/** Whether one of two names of folders under the same one is the other, or lies in it. */
const meets = (a: string, b: string): boolean => a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);

/**
 * Whether a folder is one program's own, as far as it can be told by its path: opened for longer than once, nothing
 * that runs elsewhere, by itself or by its name, could be left there.
 */
export function isOwn(folder: string, user = homedir(), env: Readonly<Record<string, string | undefined>> = process.env): boolean {
  const path = real(folder);
  const home = real(user);
  if (dirname(path) === path || dirname(dirname(path)) === dirname(path) || inside(home, path) || holdsKeys(path)) return false;
  const onPath = (env['PATH'] ?? env['Path'] ?? '').split(delimiter).filter((one) => isAbsolute(one)).map(real);
  if (onPath.some((one) => inside(one, path) || inside(path, one))) return false;
  // A repository's hooks run by themselves, whoever works in it next.
  for (let at = path; at !== home && dirname(at) !== at; at = dirname(at)) if (existsSync(join(at, '.git'))) return false;
  if (inside(path, home)) {
    const its = folded(relative(home, path));
    return !SHARED.has(its) && !STARTS.some((one) => meets(its, one.toLowerCase()));
  }
  const systems = process.platform === 'win32' ? ['SystemRoot', 'ProgramFiles', 'ProgramFiles(x86)', 'ProgramData'].flatMap((name) => env[name] ?? []) : SYSTEMS;
  return temporary().some((one) => inside(path, real(one))) || !systems.some((one) => inside(path, one) || inside(one, path));
}

/** The folders of those `named` that are to be opened, by their real paths; or why one of them cannot be. */
export function foldersNamed(named: unknown, project: string, user = homedir()): { readonly folders: readonly string[] } | { readonly not: string } {
  const folders: string[] = [];
  for (const one of Array.isArray(named) ? named : typeof named === 'string' ? [named] : []) {
    if (typeof one !== 'string' || one.trim() === '') continue;
    const folder = real(resolve(project, asWindows(fromHome(one, user))));
    if (statSync(folder, { throwIfNoEntry: false })?.isDirectory() === false) return { not: `writable names folders, and ${folder} is a file.` };
    if (!folders.includes(folder)) folders.push(folder);
  }
  return { folders };
}
/** Before a program is shut in with them: the Mac's sandbox lets a folder that is not there yet be made, bwrap can only open one that is. */
export function madeFor(folders: readonly string[]): void {
  if (process.platform === 'linux') for (const folder of folders) mkdirSync(folder, { recursive: true });
}

/** What programs print when the sandbox refuses: other refusals (a file of another user) are worded otherwise. */
const SAYS_NO = /operation not permitted|read-only file system|\bEPERM\b|\bEROFS\b/i;
const IN_QUOTES = /(["'`])((?:~[\\/]|\/|[A-Za-z]:[\\/])[^"'`\n]*)\1|[‘“]((?:~[\\/]|\/|[A-Za-z]:[\\/])[^’”\n]*)[’”]/g;
/** Up to a colon or the end of the line, for a name with spaces; and up to the first space. */
const BARE = /(?:^|[\s:=(])((?:~\/|\/|[A-Za-z]:[\\/])(?:[^:"'`\n]|:(?=\S))*)/g;
/** How many are named. */
const NAMED = 2;

/**
 * The paths outside `places` that a program says it could not write. What prints such words may be anything, a file that
 * was shown, say: a path is taken only when it is so that nothing may be written there by what ran.
 */
export function refusedIn(text: string, places: Places, user = homedir()): readonly string[] {
  const found = new Set<string>();
  if (!SAYS_NO.test(text)) return [];
  const take = (one: string): boolean => {
    const path = one.startsWith('~') ? join(user, one.slice(1)) : one;
    if (!isAbsolute(path) || dirname(path) === path || writeVerdict(path, places) !== 'outside' || !existsSync(dirname(dirname(path)))) return false;
    found.add(path);
    return true;
  };
  for (const line of text.split(/\r?\n/)) {
    if (found.size >= NAMED) break;
    const no = line.length > 4000 ? null : SAYS_NO.exec(line);
    if (no === null) continue;
    const quoted = [...line.matchAll(IN_QUOTES)].map((one) => one[2] ?? one[3]!);
    if (quoted.some(take)) continue;
    [...line.matchAll(BARE)].some((one) => {
      const whole = one[1]!;
      // It stands after the refusal, or right before it with a colon: a path that only begins the line is a prompt's.
      if (one.index < no.index && !/^\)?:\s/.test(line.slice(one.index + one[0].length))) return false;
      const word = whole.split(/\s/)[0]!.replace(/[.,;)\]]+$/, '');
      const trimmed = whole.trim().replace(/[.,;)\]]+$/, '');
      return trimmed !== word && existsSync(dirname(trimmed)) ? take(trimmed) : take(word);
    });
  }
  return [...found].slice(0, NAMED);
}

/** The same for the model: what was refused, and, where a folder can be opened for it, what does that. */
export function refusedSaid(text: string, places: Places, user = homedir()): string | undefined {
  const refused = refusedIn(text, places, user);
  if (refused.length === 0) return undefined;
  // Where a rule of the person's forbids it, no folder named opens it, and it may be in the project.
  const never = refused.every((path) => (places.forbidden ?? []).some((folder) => inside(path, folder)));
  // The folder it is in, or itself: one the program makes when it first starts.
  const opens = !never && refused.some((path) => isOwn(dirname(path), user) || (isOwn(path, user) && statSync(path, { throwIfNoEntry: false })?.isFile() !== true));
  return `(the lock lets nothing be written at ${refused.join(' and ')}${never ? '' : ', outside the project'}${opens ? '; writable opens the folders it names' : ''})`;
}
