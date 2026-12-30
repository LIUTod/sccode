/**
 * The files of a project on a server, for the window: the same rules as for one of this computer (`projectfiles.ts`),
 * its files read there and its git asked there. Every question goes there and back, so those asked of git at the same
 * moment go together, and what is looked at one by one here is looked at many at once.
 */

import { randomBytes } from 'node:crypto';
import { posix } from 'node:path';

import { FarError, quoted, type FarMachine, type FarStat } from '@sccode/hands';

import { LOOK, LOOK_ENV, passingOver } from './gitlook.ts';
import { gitStateOf, type GitState } from './gitstate.ts';
import { projectFiles, type Found, type Ground, type ProjectFiles } from './projectfiles.ts';

/** `project`: its folder there. */
export interface FarProjectFiles extends Omit<ProjectFiles, 'place' | 'document'> {
  state(project: string): Promise<GitState | undefined>;
  /** A file of the project, or a document anywhere else by its absolute path, whole; its size when that is more than `most`. */
  whole(project: string, path: string, most: number): Promise<{ readonly bytes: Buffer } | { readonly size: number }>;
  sizes(project: string, paths: readonly string[]): Promise<(number | null)[]>;
}

const GIT_MS = 15_000;
/** So many folders or files are read at once. */
const AT_ONCE = 16;
/** So long after a time was first seen, no other change of the file can have it; and so many are remembered. */
const [SAME_MS, MOST_SEEN] = [2_000, 10_000];

interface Question {
  readonly args: readonly string[];
  readonly input?: string;
  readonly env?: Readonly<Record<string, string>>;
  answer(its: { readonly code: number | null; readonly out: Buffer }): void;
}
const NONE = { code: null, out: Buffer.alloc(0) } as const;

/** Git there. What it is asked in one breath about one folder is one command, whose answers are told apart by a mark of its own. */
function gitThere(machine: FarMachine): Ground['git'] {
  const waiting = new Map<string, Question[]>();
  const send = async (folder: string, its: readonly Question[]): Promise<void> => {
    const mark = randomBytes(12).toString('hex');
    const lines = its.map(({ args, input, env = {} }) => {
      const command = [...Object.entries(env).map(([name, value]) => `${name}=${quoted(value)}`), 'git', ...[...LOOK, ...args].map(quoted)].join(' ');
      return `${input === undefined ? '' : `printf %s '${Buffer.from(input).toString('base64')}' | base64 -d | `}${command} 2>/dev/null${input === undefined ? ' </dev/null' : ''}\nprintf '\\n${mark} %d\\n' "$?"`;
    });
    let out: Buffer = NONE.out;
    try {
      ({ out } = await machine.ask(lines.join('\n'), folder, { env: LOOK_ENV, ms: GIT_MS }));
    } catch {
      // Not reached: none of them is answered. What reads the files there says why.
    }
    let from = 0;
    for (const one of its) {
      const end = out.indexOf(`\n${mark} `, from);
      const line = end < 0 ? -1 : out.indexOf('\n', end + 1);
      if (line < 0) {
        one.answer(NONE);
        continue;
      }
      one.answer({ code: Number(out.subarray(end + mark.length + 2, line).toString('latin1')), out: out.subarray(from, end) });
      from = line + 1;
    }
  };
  return (folder, args, input, env, round) =>
    new Promise((done) => {
      if (round?.ended !== undefined) return done(NONE);
      const mine: Question = { args, ...(input === undefined ? {} : { input }), ...(env === undefined ? {} : { env }), answer: (its) => done(round?.ended === undefined ? its : NONE) };
      const had = waiting.get(folder);
      if (had !== undefined) return void had.push(mine);
      waiting.set(folder, [mine]);
      setImmediate(() => {
        const its = waiting.get(folder) ?? [];
        waiting.delete(folder);
        void send(folder, its);
      });
    });
}

const KIND = { file: 'file', folder: 'folder', link: 'link' } as const;
const kindOf = (kind: FarStat['kind']): Found['kind'] => (kind in KIND ? KIND[kind as keyof typeof KIND] : 'other');
const foundOf = (stat: FarStat): Found => ({ kind: kindOf(stat.kind), size: stat.size, changed: stat.changed.getTime() });

function farGroundOf(machine: FarMachine, home: () => string): Ground {
  const look = (path: string, itself?: boolean): Promise<FarStat | undefined> => machine.files((sftp) => sftp.look(path, itself), true);
  /** What may not be read is as good as not there; a server that is not reached is not. */
  const orNone = (error: unknown): undefined => {
    if (error instanceof FarError && error.why === 'gone') throw error;
    return undefined;
  };
  /** Times come in whole seconds: a file may change again and have the same. What was seen only now is another state later. */
  const seen = new Map<string, { readonly its: string; readonly at: number }>();
  return {
    path: posix,
    git: gitThere(machine),
    async real(path) {
      const [real, found] = await machine.files((sftp) => Promise.all([sftp.real(path), sftp.look(path)]), true).catch((error: unknown) => orNone(error) ?? []);
      return found === undefined ? undefined : real;
    },
    look: (path, itself) => look(path, itself).then((found) => (found === undefined ? undefined : foundOf(found)), orNone),
    entries: async (path) => (await machine.files((sftp) => sftp.entries(path), true)).map(({ name, stat }) => ({ name, kind: kindOf(stat.kind) })),
    async read(path, most) {
      const read = await machine.files((sftp) => sftp.read(path, most), true);
      if ('not' in read) return undefined;
      if ('bytes' in read) return { bytes: read.bytes, changed: read.stat.changed.getTime() };
      return { size: read.tooBig, changed: (await look(path))?.changed.getTime() ?? 0 };
    },
    async stamp(path) {
      const found = await look(path, true).catch(() => undefined);
      if (found === undefined) return 'gone';
      const its = `${String(found.changed.getTime())}-${String(found.size)}-${found.mode.toString(8)}`;
      const had = seen.get(path);
      if (had?.its === its) return Date.now() - had.at < SAME_MS ? `${its}?` : its;
      if (seen.size > MOST_SEEN) seen.clear();
      seen.set(path, { its, at: Date.now() });
      return `${its}?`;
    },
    closed: async () => undefined,
    hidden: async () => undefined,
    // Nothing is made on the server for a look at it: a folder in no repository is listed without git.
    spare: async () => undefined,
    wide: (root) => (root === '/' ? 'root' : home() === root || home().startsWith(`${root}/`) ? 'person' : undefined),
    unseen: (name) => name.startsWith('.') || name === 'Library',
    counted: { files: 48, bytes: 64 * 1024 },
    atOnce: AT_ONCE,
  };
}

export function farProjectFiles(machine: FarMachine): FarProjectFiles {
  let home = '';
  const ground = farGroundOf(machine, () => home);
  const files = projectFiles(ground);
  /** Whose folder is whose is known before anything is read. */
  const ready = async (): Promise<void> => void ({ home } = await machine.account());
  const placeOf = (project: string, path: string): Promise<string> => (posix.isAbsolute(path) ? files.document(path) : files.place(project, path));
  const after = <A extends readonly unknown[], T>(does: (...args: A) => Promise<T>) => async (...args: A): Promise<T> => {
    await ready();
    return does(...args);
  };
  return {
    list: after(files.list),
    read: after(files.read),
    exist: after(files.exist),
    index: after(files.index),
    head: after(files.head),
    headSides: after(files.headSides),
    state: after(async (project) => {
      const git = (args: readonly string[]) => ground.git(project, args);
      const over = await passingOver(git).catch(() => undefined);
      if (over === undefined) return undefined;
      const { code, out } = await git([...over.args, 'status', '--porcelain', '-b', '--ignore-submodules', `--untracked-files=${ground.wide(project) === undefined ? 'all' : 'no'}`, '--', '.']);
      return code === 0 ? gitStateOf(out.toString('utf8')) : undefined;
    }),
    whole: after(async (project, path, most) => {
      const read = await ground.read(await placeOf(project, path), most);
      if (read === undefined) throw new Error(`${path} is not a file`);
      return read;
    }),
    sizes: after((project, paths) =>
      Promise.all(
        paths.map((path) =>
          placeOf(project, path)
            .then((place) => ground.look(place))
            .then(
              (found) => (found?.kind === 'file' ? found.size : null),
              (error: unknown) => {
                // Not to be reached is not gone.
                if (error instanceof FarError && error.why === 'gone') throw error;
                return null;
              },
            ),
        ),
      ),
    ),
  };
}
