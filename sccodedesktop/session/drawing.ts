/**
 * `picture.make`: a picture from words, kept in the project. No model asked here draws one; another agent on this
 * computer does (`agents/agents.json`, `draws`), signed in for itself to the person's plan. It runs once, in an empty
 * folder of its own and only reading, and what it drew is taken from where it keeps its pictures. Nothing of its keys is
 * read here. Told only where there is such an agent, or a plan is signed in to: elsewhere nothing would come of it.
 */

import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import type { Readable } from 'node:stream';

import { keep, killGroup, onPath, PICTURE_BYTES, toGate, type Disk, type Environment, type Lock } from '@sccode/hands';
import type { Hand, HandResult } from '@sccode/kernel';

import { homeOf, insideOf, otherAgents } from './import/catalog.ts';

export interface Draws {
  readonly name: string;
  /** Looked for on the path. */
  readonly command: string;
  /** Where it is when it is not on the path. */
  readonly also: readonly string[];
  readonly given: readonly string[];
  /** Where the pictures of a run are, in a folder named after it. */
  readonly pictures: (env: Environment) => string;
}

/** The one that draws, as it is known here. */
export function whoDraws(person: string = homedir()): Draws | undefined {
  const agent = otherAgents().find((one) => one.draws !== undefined);
  if (agent?.draws === undefined) return undefined;
  const { name, draws } = agent;
  const [command, ...given] = draws.with;
  return { name, command, given, also: insideOf(agent), pictures: (env) => join(homeOf(agent, person, env), draws.pictures) };
}

/** Where it is on this computer. On Windows what is on the path is often a script beside the program. */
export const foundIn = (draws: Draws, env: Environment): string | undefined => onPath(process.platform === 'win32' ? [`${draws.command}.cmd`, draws.command] : [draws.command], env) ?? draws.also.find((place) => existsSync(place));

/** How long it may take at all: a full picture takes minutes, one that hangs is let go of. */
const WAIT_MS = 20 * 60_000;
const PROMPT_CHARACTERS = 8000;
const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

interface Run {
  readonly how: 'ended' | 'slow' | 'stopped' | 'not-started';
  readonly id?: string;
  /** What it said last, and what it says went wrong. */
  readonly said: string;
  readonly wrong: string;
  /** What the picture service answered in place of a picture, as the run logs it. */
  readonly answered?: string;
}

/** The service's own answer in a line of the log: its first sentence and its code; what it refused for, where it did. */
function answerIn(line: string): string | undefined {
  const at = line.indexOf('image generation failed');
  if (at < 0) return undefined;
  const text = line.slice(at).replaceAll('\\n', ' ').replaceAll('\\"', '"');
  const word = (name: string): string | undefined => new RegExp(`"${name}":\\s*"([^"]*)"`).exec(text)?.[1];
  const [code, stage] = [word('code'), word('moderation_stage')];
  const why = /"categories":\s*\[([^\]]*)\]/.exec(text)?.[1]?.replaceAll(/["\s]+/g, ' ').trim();
  const said = (/^.*?[.!?](?=\s|$)/.exec(word('message') ?? '')?.[0] ?? word('message') ?? text).slice(0, 300);
  const about = [code, stage === undefined ? undefined : `${stage}${why === undefined || why === '' ? '' : `: ${why}`}`].filter((one) => one !== undefined && one !== '');
  const told = `${said}${about.length === 0 ? '' : ` (${about.join(', ')})`}`;
  return code === 'moderation_blocked' ? `the picture service refused this one for what it shows: ${told} Drawing itself works; another picture can be drawn.` : `the picture service answered: ${told}`;
}

/** One run: the words go in over its input, so that none of them is part of a command line. */
function run(command: string, draws: Draws, words: string, env: Environment, signal: AbortSignal, waitMs: number): Promise<Run> {
  const folder = mkdtempSync(join(tmpdir(), 'sccode-picture-'));
  return new Promise<Run>((done) => {
    const script = process.platform === 'win32' && /\.cmd$/i.test(command);
    const child = spawn(script ? `"${command}"` : command, draws.given, { cwd: folder, env: env as NodeJS.ProcessEnv, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, shell: script, detached: process.platform !== 'win32' });
    let how: Run['how'] = 'ended';
    let id: string | undefined;
    let said = '';
    let answered: string | undefined;
    const wrong: string[] = [];
    const stop = (why: Run['how']) => (): void => {
      how = why;
      void killGroup(child, 'SIGKILL');
    };
    const stopped = stop('stopped');
    const timer = setTimeout(stop('slow'), waitMs);
    signal.addEventListener('abort', stopped, { once: true });
    if (signal.aborted) stopped();
    const end = (): void => {
      clearTimeout(timer);
      signal.removeEventListener('abort', stopped);
      done({ how, ...(id === undefined ? {} : { id }), said, wrong: wrong.join(' '), ...(answered === undefined ? {} : { answered }) });
    };
    const heard = (line: string): void => {
      let one: { readonly type?: unknown; readonly thread_id?: unknown; readonly message?: unknown; readonly error?: { readonly message?: unknown }; readonly item?: { readonly type?: unknown; readonly text?: unknown } };
      try {
        one = JSON.parse(line) as typeof one;
      } catch {
        return;
      }
      // The name becomes part of a path: nothing but what it gives out is taken for one.
      if (one.type === 'thread.started' && typeof one.thread_id === 'string' && /^[\w-]+$/.test(one.thread_id)) id = one.thread_id;
      if (one.item?.type === 'agent_message' && typeof one.item.text === 'string') said = one.item.text;
      for (const why of [one.type === 'error' ? one.message : undefined, one.type === 'turn.failed' ? one.error?.message : undefined]) if (typeof why === 'string' && !wrong.includes(why)) wrong.push(why);
    };
    const byLine = (from: Readable, each: (line: string) => void): void => {
      let rest = '';
      from.setEncoding('utf8');
      from.on('data', (chunk: string) => {
        const lines = (rest + chunk).split('\n');
        rest = lines.pop() ?? '';
        lines.forEach(each);
      });
      from.once('end', () => each(rest));
    };
    byLine(child.stdout, heard);
    byLine(child.stderr, (line) => (answered = answerIn(line) ?? answered));
    child.once('error', () => {
      how = 'not-started';
      end();
    });
    child.once('close', end);
    child.stdin.on('error', () => undefined);
    child.stdin.end(words);
  }).finally(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
}

/** The picture of a run, its folder taken away: it was made for this alone. */
function takenFrom(folder: string): Buffer | undefined {
  try {
    const files = readdirSync(folder).map((name) => join(folder, name));
    const newest = files.filter((file) => statSync(file).isFile()).toSorted((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
    return newest.map((file) => readFileSync(file)).find((bytes) => bytes.subarray(0, 8).equals(SIGNATURE));
  } catch {
    return undefined;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

export interface DrawingSetup {
  readonly draws: Draws;
  readonly lock: Lock;
  /** Where the project's files are. */
  readonly disk: Disk;
  /** The session's `files/`. */
  readonly files: string;
  readonly environment: () => Promise<Environment>;
  /** The time the command this is asked from was given stands still until it is there. */
  readonly still?: <T>(answer: Promise<T>) => Promise<T>;
  readonly waitMs?: number;
}

export function pictureHand(setup: DrawingSetup): Hand {
  const { draws, lock } = setup;
  const no = (text: string): HandResult => ({ ok: false, text: `No picture: ${text}` });
  return {
    name: 'picture.make',
    description: `Make a picture from words, kept in the project as a PNG and shown to the person. ${draws.name} on this computer draws it, on the person's ChatGPT plan; it takes a minute or a few.`,
    parameters: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'The picture in your own words, as free as you like: what is in it, style, light, composition, proportions, size, any words in it.' },
        path: { type: 'string', description: 'A new file ending in .png, relative to the project.' },
      },
      required: ['prompt', 'path'],
      additionalProperties: false,
    },
    concurrent: false,
    async run(raw, ctx): Promise<HandResult> {
      const args = raw as { readonly prompt?: unknown; readonly path?: unknown } | null;
      const prompt = typeof args?.prompt === 'string' ? args.prompt.trim() : '';
      if (prompt === '') return no('say what is to be in it.');
      if (prompt.length > PROMPT_CHARACTERS) return no(`${String(prompt.length)} characters; ${String(PROMPT_CHARACTERS)} at most.`);
      if (typeof args?.path !== 'string' || extname(args.path).toLowerCase() !== '.png') return no('give a path that ends in .png.');
      const { disk } = setup;
      const path = await disk.at(args.path);
      const named = disk.named(path);
      if ((await disk.open(path, 0)).kind !== 'missing') return no(`${named} exists; give a new one.`);
      const decision = await lock.check({ kind: 'write', path }, ctx.signal);
      await ctx.gate(toGate(decision));
      if (!decision.allow) return no(decision.note ?? 'the lock said no.');
      const env = await setup.environment();
      const command = foundIn(draws, env);
      if (command === undefined) return no(`${draws.name} was not found on this computer. It draws once it is installed and signed in to a ChatGPT account with a paid plan.`);
      const drawn = run(command, draws, `Use your image generation tool to create exactly one image, then stop. Do not run shell commands or edit files. The image: ${prompt}`, env, ctx.signal, setup.waitMs ?? WAIT_MS);
      const came = await (setup.still?.(drawn) ?? drawn);
      const bytes = came.id === undefined ? undefined : takenFrom(join(draws.pictures(env), came.id));
      if (came.how === 'stopped') return no('stopped.');
      if (came.how === 'not-started') return no(`${draws.name} could not be started (${command}).`);
      if (bytes === undefined) {
        if (came.how === 'ended' && came.answered !== undefined) return no(came.answered);
        const its = [came.wrong, came.said].filter((one) => one !== '').join(' ').slice(0, 600);
        return no(`${came.how === 'slow' ? `${draws.name} did not finish in time.` : `${draws.name} made none.`}${its === '' ? '' : ` It said: ${its}`}${came.wrong !== '' || came.how === 'slow' ? '' : ' (Where it has no tool for it: it draws only when signed in to ChatGPT, and not on the free plan.)'}`);
      }
      const kept = keep(setup.files, bytes, '.png');
      const refused = await disk.replace(path, bytes, undefined, decision);
      if (refused !== undefined) return no(`${named}: ${refused}.`);
      const text = `Made ${named} (${String(Math.ceil(bytes.length / 1024))} KB).`;
      return { ok: true, parts: [{ type: 'text', text }, ...(bytes.length > PICTURE_BYTES ? [] : [{ type: 'image' as const, path: kept.path, mime: 'image/png' }])], changed: [{ path, after: kept.path }] };
    },
  };
}
