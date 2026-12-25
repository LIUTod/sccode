/**
 * Installing a skill from the window: from a folder or an archive on this computer, or an address
 * (a git repository, a folder of one as a code host's page writes it, an archive). In two steps: it is brought and
 * shown (what it is for, every file, which of them run), and only then put in the home. It is kept meanwhile where no
 * hand of the agent can write, so what is put in place is what was shown. Each one installed is a change of its own in
 * the home's history, and can be taken back alone.
 */

import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { constants, existsSync } from 'node:fs';
import { chmod, copyFile, lstat, mkdir, open, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, relative, sep } from 'node:path';

import { EMPTY_TO_GIT, gitProgram, renameOverSoon, setSkill, type History, type Home, type SkillSource } from '@sccode/home/store';

import { readSkill, skillFolders } from './skills.ts';
import { BadArchive, unzip } from './unzip.ts';

/** Why something about a skill was not done: the kind, for a face to say it in its own words, and the particulars. */
export type RefusedKind =
  /** Not an address one can be installed from. */
  | 'address'
  | 'no-git'
  /** The address did not give it: the particulars are its own words. */
  | 'unreachable'
  | 'timeout'
  | 'not-archive'
  | 'unsafe'
  | 'too-big'
  /** Nothing there that is a skill, or the one named cannot be used. */
  | 'no-skill'
  /** One of that name is in the home already. */
  | 'there'
  /** What was looked at is no longer kept. */
  | 'gone'
  | 'stopped'
  | 'failed';

export class Refused extends Error {
  readonly kind: RefusedKind;
  constructor(kind: RefusedKind, message: string) {
    super(message);
    this.kind = kind;
  }
}

export type SkillFrom = { readonly folder: string } | { readonly file: string } | { readonly address: string };

export interface SkillFile {
  /** Inside the skill's folder, with `/`. */
  readonly path: string;
  readonly bytes: number;
  /** One that runs. */
  readonly script?: true;
}

export interface LookedSkill {
  /** The folder it would have in the home's `skills/`; it is named by this when installing. */
  readonly folder: string;
  readonly name: string;
  readonly description: string;
  readonly files: readonly SkillFile[];
  /** How its SKILL.md begins. */
  readonly start: string;
  readonly problem?: string;
  /** The home has a skill in that folder already. */
  readonly there?: true;
}

export interface Looked {
  /** What was brought, by this until it is installed or dropped. */
  readonly ticket: string;
  readonly from: SkillSource;
  readonly skills: readonly LookedSkill[];
}

export interface InstallerSetup {
  readonly home: Home;
  readonly history: History;
  readonly now?: () => Date;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly fetch?: typeof fetch;
  /** The most one may bring, when not `LIMIT`. */
  readonly limit?: { readonly files: number; readonly bytes: number };
  /** The kinds of address taken (`URL.protocol`): https alone, but for tests. */
  readonly addresses?: RegExp;
  /** How long an address may take. */
  readonly timeoutMs?: number;
}

export interface Installer {
  /** `as`: what the one skill in a folder is to be called here, for another has its name. */
  look(from: SkillFrom, as?: string): Promise<Looked>;
  /** Puts the ones named in the home; gives their folders. `replace`: one there already makes way. */
  install(ticket: string, folders: readonly string[], replace?: boolean): Promise<string[]>;
  /** What was brought is let go; without a ticket, whatever is being brought now is stopped. */
  drop(ticket?: string): Promise<void>;
  close(): Promise<void>;
}

/** How much of a SKILL.md is shown. */
export const START_CHARACTERS = 1_600;
/** The most one may bring: 2,000 files, 50 MB. */
export const LIMIT = { files: 2_000, bytes: 50 * 1_048_576 };
/** What tools fill, and what a repository keeps for itself. */
export const LEFT_OUT: ReadonlySet<string> = new Set(['.git', 'node_modules', '__pycache__', '.venv', '.DS_Store']);
const RUNS = /^\.(?:sh|bash|zsh|fish|py|rb|pl|php|lua|js|mjs|cjs|ts|mts|tsx|jsx|ps1|psm1|bat|cmd|command|exe|dll|so|dylib|jar|applescript|scpt|vbs|awk|r)$/i;

/** The start of a file as text. */
export async function startOf(path: string, characters = START_CHARACTERS): Promise<string> {
  const text = (await readFile(path, 'utf8')).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  return text.length > characters ? `${text.slice(0, characters)}…` : text;
}

/** Every file of a skill, SKILL.md first, and which run: by their kind, by their first line, or marked as programs. */
export async function filesOf(folder: string, most = 200): Promise<SkillFile[]> {
  const found: SkillFile[] = [];
  const look = async (at: string): Promise<void> => {
    for (const entry of (await readdir(at, { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (LEFT_OUT.has(entry.name) || found.length >= most) continue;
      const path = join(at, entry.name);
      if (entry.isDirectory()) await look(path);
      else if (entry.isFile()) {
        const { size, mode } = await lstat(path);
        let runs = RUNS.test(extname(entry.name)) || (process.platform !== 'win32' && (mode & 0o111) !== 0);
        if (!runs && size > 2) {
          const file = await open(path, 'r');
          const first = Buffer.alloc(2);
          await file.read(first, 0, 2, 0);
          await file.close();
          runs = first.toString('latin1') === '#!';
        }
        found.push({ path: relative(folder, path).split(sep).join('/'), bytes: size, ...(runs ? { script: true as const } : {}) });
      }
    }
  };
  await look(folder);
  return found.sort((a, b) => Number(b.path === 'SKILL.md') - Number(a.path === 'SKILL.md'));
}

/** A folder's name for a skill, safe on every system. */
export function folderName(name: string, own: string): string {
  const safe = (text: string): string => text.replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 64);
  const chosen = safe(name) || safe(own) || 'skill';
  // Names Windows keeps for itself.
  return /^(?:con|prn|aux|nul|com\d|lpt\d)$/i.test(chosen) ? `${chosen}-skill` : chosen;
}

/** A SKILL.md with another name in its front matter; the rest of it as it was. */
function calling(text: string, name: string): string {
  const lines = text.split('\n');
  const end = lines.findIndex((line, at) => at > 0 && /^(?:---|\.\.\.)\s*$/.test(line));
  const at = lines.findIndex((line, n) => n > 0 && n < end && /^(["']?)name\1\s*:/.test(line));
  let next = at + 1;
  // A value may go on over lines that are indented, or empty.
  while (at > 0 && next < end && /^(?:\s|$)/.test(lines[next]!)) next += 1;
  lines.splice(Math.max(at, 1), at < 0 ? 0 : next - at, `name: ${JSON.stringify(name)}${lines[0]!.endsWith('\r') ? '\r' : ''}`);
  return lines.join('\n');
}

export function openInstaller(setup: InstallerSetup): Installer {
  const { home, history } = setup;
  const limit = setup.limit ?? LIMIT;
  const timeoutMs = setup.timeoutMs ?? 120_000;
  const env = setup.env ?? process.env;
  const addresses = setup.addresses ?? /^https:$/;
  const call = setup.fetch ?? fetch;
  // In the home, which is a wall to every hand (`hands/lock/places.ts`); what an earlier run left is gone.
  const place = join(home.derived, 'installing');
  /** What is not needed any more. A file still open in another program (Windows), or not to be removed, stays until the next start: no reason to refuse what was asked. */
  const clear = (path: string): Promise<void> => rm(path, { recursive: true, force: true }).catch(() => undefined);
  const cleared = clear(place);
  const kept = new Map<string, { readonly from: SkillSource; readonly skills: ReadonlyMap<string, { readonly path: string; readonly shown: LookedSkill }> }>();
  const working = new Set<AbortController>();

  /** Copies a tree: only plain files, none of what tools fill, within the limit. */
  const copyTree = async (from: string, to: string): Promise<void> => {
    let files = 0;
    let bytes = 0;
    const copy = async (at: string, into: string): Promise<void> => {
      await mkdir(into, { recursive: true });
      for (const entry of await readdir(at, { withFileTypes: true })) {
        if (LEFT_OUT.has(entry.name)) continue;
        const source = join(at, entry.name);
        if (entry.isDirectory()) await copy(source, join(into, entry.name));
        else if (entry.isFile()) {
          files += 1;
          bytes += (await lstat(source)).size;
          if (files > limit.files) throw new Refused('too-big', `it holds more than ${String(limit.files)} files`);
          if (bytes > limit.bytes) throw new Refused('too-big', `it holds more than ${String(Math.round(limit.bytes / 1_048_576))} MB`);
          await copyFile(source, join(into, entry.name), constants.COPYFILE_FICLONE);
        }
      }
    };
    await copy(from, to);
  };

  const unpack = async (bytes: Buffer, to: string): Promise<void> => {
    for (const file of unzip(bytes, limit)) {
      const path = join(to, ...file.path.split('/'));
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, file.data);
      if (file.runs) await chmod(path, 0o755);
    }
  };

  const download = async (address: string, signal: AbortSignal): Promise<Buffer> => {
    let response: Response;
    try {
      response = await call(address, { signal, redirect: 'follow' });
    } catch (error) {
      if (signal.aborted) throw error;
      const cause = (error as { cause?: { message?: string } }).cause?.message;
      throw new Refused('unreachable', cause ?? (error as Error).message);
    }
    if (!response.ok) throw new Refused('unreachable', `${address} answered ${String(response.status)}`);
    const pieces: Uint8Array[] = [];
    let size = 0;
    for await (const piece of response.body ?? []) {
      size += piece.length;
      if (size > limit.bytes) throw new Refused('too-big', `it is larger than ${String(Math.round(limit.bytes / 1_048_576))} MB`);
      pieces.push(piece);
    }
    return Buffer.concat(pieces);
  };

  /** This computer's git, asking nothing of anyone: no password, no hooks, no links followed. */
  const git = (args: readonly string[], signal: AbortSignal): Promise<{ readonly code: number | null; readonly out: string; readonly err: string }> =>
    new Promise((done, fail) => {
      const child = spawn(gitProgram(env), ['-c', 'credential.helper=', '-c', `core.hooksPath=${EMPTY_TO_GIT}`, '-c', 'core.symlinks=false', '-c', 'core.autocrlf=false', ...args], {
        env: { ...env, GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: '', SSH_ASKPASS: '', GIT_SSH_COMMAND: 'ssh -oBatchMode=yes', GIT_LFS_SKIP_SMUDGE: '1', LC_ALL: 'C' },
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        signal,
      });
      let out = '';
      let err = '';
      child.stdout.on('data', (chunk: Buffer) => (out += chunk.toString('utf8')));
      child.stderr.on('data', (chunk: Buffer) => (err = (err + chunk.toString('utf8')).slice(-4_000)));
      child.on('error', (error: NodeJS.ErrnoException) => fail(error.code === 'ENOENT' ? new Refused('no-git', 'git is not installed on this computer') : error));
      child.on('close', (code) => done({ code, out, err }));
    });

  /** Brings what an address gives into `to`; where in it to look, and the commit it is at. */
  const bring = async (given: string, to: string, signal: AbortSignal): Promise<{ readonly from: SkillSource; readonly root: string; readonly own: string }> => {
    let url: URL;
    try {
      url = new URL(given.trim());
    } catch {
      throw new Refused('address', 'it is not an address (https://…)');
    }
    if (url.username !== '' || url.password !== '') throw new Refused('address', 'the address has a name or a password in it');
    if (!addresses.test(url.protocol)) throw new Refused('address', `only an https address can be installed from, not ${url.protocol}`);
    url.hash = '';
    const path = decodeURIComponent(url.pathname);
    if (/\.(?:zip|skill)$/i.test(path)) {
      await unpack(await download(url.href, signal), to);
      return { from: { kind: 'address', where: url.href }, root: to, own: basename(path).replace(/\.\w+$/, '') };
    }
    if (/\.(?:tar|tgz|rar|7z|tar\.\w+)$/i.test(path)) throw new Refused('not-archive', 'only .zip and .skill archives are read');
    // The file itself, as a site or a code host gives it to be read: a skill that is nothing but its SKILL.md.
    if (/\/SKILL\.md$/i.test(path) && !/\/blob\//.test(path)) {
      await writeFile(join(to, 'SKILL.md'), await download(url.href, signal));
      return { from: { kind: 'address', where: url.href }, root: to, own: basename(dirname(path)) || url.hostname };
    }
    // A code host's page of a folder or a file in a repository: …/<repository>/tree/<branch>/<folder>.
    const page = /^(.+?)(?:\/-)?\/(tree|blob)\/([^/]+)(?:\/(.*?))?\/?$/.exec(url.pathname);
    const repository = new URL(url.href);
    repository.search = '';
    if (page !== null) repository.pathname = page[1]!;
    const branch = page === null ? undefined : decodeURIComponent(page[3]!);
    const inner = decodeURIComponent(page?.[4] ?? '');
    const within = page?.[2] === 'blob' ? dirname(inner) : inner;
    if (within.split('/').includes('..')) throw new Refused('address', 'the folder in the address leads outside its repository');
    const cloned = await git(['clone', '--quiet', '--depth', '1', '--single-branch', '--no-tags', '--template=', ...(branch === undefined ? [] : ['--branch', branch]), '--', repository.href, to], signal);
    if (cloned.code !== 0) {
      const said = cloned.err.split('\n').map((line) => line.trim()).filter((line) => line !== '');
      throw new Refused('unreachable', said.findLast((line) => /^(?:fatal|error|remote):/.test(line))?.replace(/^\w+:\s*/, '') ?? said.at(-1) ?? 'git gave no reason');
    }
    const commit = (await git(['-C', to, 'rev-parse', 'HEAD'], signal)).out.trim();
    const root = join(to, ...within.split('/').filter((part) => part !== '' && part !== '.'));
    if (!existsSync(root)) throw new Refused('no-skill', `there is no ${within} in it`);
    return { from: { kind: 'git', where: url.href, ...(commit === '' ? {} : { commit }) }, root, own: basename(within === '' || within === '.' ? repository.pathname : within).replace(/\.git$/, '') };
  };

  const look = async (from: SkillFrom, as?: string): Promise<Looked> => {
    await cleared;
    const stop = new AbortController();
    working.add(stop);
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      stop.abort();
    }, timeoutMs);
    const ticket = randomBytes(8).toString('hex');
    const to = join(place, ticket);
    try {
      await mkdir(to, { recursive: true });
      let source: SkillSource;
      let root = to;
      let own: string;
      if ('address' in from) ({ from: source, root, own } = await bring(from.address, to, stop.signal));
      else if ('file' in from) {
        source = { kind: 'file', where: from.file };
        own = basename(from.file).replace(/\.\w+$/, '');
        if ((await lstat(from.file)).size > limit.bytes) throw new Refused('too-big', `it is larger than ${String(Math.round(limit.bytes / 1_048_576))} MB`);
        await unpack(await readFile(from.file), to);
      } else {
        source = { kind: 'folder', where: from.folder };
        own = basename(from.folder);
        if (!existsSync(from.folder)) throw new Refused('no-skill', `there is no folder ${from.folder}`);
        // Which folders are skills is seen first, so a folder of anything else is not copied.
        if (!existsSync(join(from.folder, 'SKILL.md')) && skillFolders(from.folder).length === 0) throw new Refused('no-skill', 'there is no SKILL.md in it');
        await copyTree(from.folder, to);
        const its = join(to, 'SKILL.md');
        if (as !== undefined && existsSync(its) && readSkill(join(from.folder, 'SKILL.md')).name !== as) {
          const text = calling(await readFile(its, 'utf8'), as);
          // The copy may be one that is only read, as the file it is of.
          await chmod(its, 0o644);
          await writeFile(its, text);
        }
      }
      const folders = existsSync(join(root, 'SKILL.md')) ? [root] : skillFolders(root);
      if (folders.length === 0) throw new Refused('no-skill', 'there is no SKILL.md in it');
      const skills = new Map<string, { path: string; shown: LookedSkill }>();
      for (const path of folders) {
        const read = readSkill(join(path, 'SKILL.md'));
        // Alone at the top, its folder is this ticket's: it is called as where it came from is.
        const name = path === root && read.name === basename(path) ? own : read.name;
        const plain = folderName(name, path === root ? own : basename(path));
        let folder = plain;
        for (let n = 2; skills.has(folder); n += 1) folder = `${plain}-${String(n)}`;
        const shown: LookedSkill = {
          folder,
          name,
          description: read.description,
          files: await filesOf(path),
          start: await startOf(join(path, 'SKILL.md')),
          ...(read.problem === undefined ? {} : { problem: read.problem }),
          ...(existsSync(join(home.skills, folder)) ? { there: true as const } : {}),
        };
        skills.set(folder, { path, shown });
      }
      kept.set(ticket, { from: source, skills });
      return { ticket, from: source, skills: [...skills.values()].map((one) => one.shown) };
    } catch (error) {
      await rm(to, { recursive: true, force: true });
      if (late) throw new Refused('timeout', `it did not come within ${String(Math.round(timeoutMs / 1000))} seconds`);
      if (stop.signal.aborted) throw new Refused('stopped', 'stopped');
      if (error instanceof BadArchive) throw new Refused(error.kind, error.message);
      if (error instanceof Refused) throw error;
      throw new Refused('failed', error instanceof Error ? error.message : String(error));
    } finally {
      clearTimeout(timer);
      working.delete(stop);
    }
  };

  const drop = async (ticket?: string): Promise<void> => {
    if (ticket === undefined) for (const stop of working) stop.abort();
    else if (kept.delete(ticket)) await clear(join(place, ticket));
  };

  return {
    look,
    drop,
    async install(ticket, folders, replace = false) {
      const brought = kept.get(ticket);
      if (brought === undefined) throw new Refused('gone', 'what was shown is no longer kept: look at it again');
      const chosen = folders.map((folder) => {
        const one = brought.skills.get(folder);
        if (one === undefined || one.shown.problem !== undefined) throw new Refused('no-skill', one === undefined ? `there is no ${folder} in it` : `${folder}: ${one.shown.problem!}`);
        if (!replace && existsSync(join(home.skills, folder))) throw new Refused('there', `there is a skill ${folder} already`);
        return { ...one, folder };
      });
      const placed: string[] = [];
      for (const { path, folder, shown } of chosen) {
        const target = join(home.skills, folder);
        const ready = join(place, `${ticket}-new-${folder}`);
        const aside = join(place, `${ticket}-old-${folder}`);
        // Whole beside it first (a repository's own files left out, within the limit), then in place at once.
        await copyTree(path, ready);
        const make = async (): Promise<void> => {
          const had = existsSync(target);
          if (had) await renameOverSoon(target, aside);
          try {
            await renameOverSoon(ready, target);
          } catch (error) {
            if (had) await renameOverSoon(aside, target);
            await clear(ready);
            throw new Refused('failed', (error as Error).message);
          }
          await clear(aside);
          setSkill(home, target, undefined);
          setSkill(home, target, { from: brought.from, at: (setup.now?.() ?? new Date()).toISOString() });
        };
        // What was changed by hand before is kept as that, not as part of the installing.
        await history.own('changes found before installing a skill', make, `the person installed the skill ${shown.name} (from ${brought.from.where})`);
        placed.push(target);
      }
      await drop(ticket);
      return placed;
    },
    async close() {
      await drop();
      kept.clear();
      await clear(place);
    },
  };
}
