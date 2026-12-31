/**
 * What ssh asks while it signs in (a password, what a key is locked with, whether a server's key is the right one) is
 * put to the person, and their answer handed to it. ssh starts a program for that and reads what it prints: here one
 * that asks this process, over a channel of this computer, with a word that only that one ssh was given. So nothing of
 * it is on a command line, in a file or in the environment.
 */

import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, writeFileSync } from 'node:fs';
import { createServer, type Socket } from 'node:net';
import { basename, delimiter, dirname, join } from 'node:path';

import { valueOf } from '../gitbash.ts';
import { ownChannel } from '../library.ts';

/** `print`: whether to go on with a server not known yet; `word`: a secret; `code`: whatever else is wanted, a code sent to a phone, say. */
export interface Prompt {
  readonly kind: 'print' | 'password' | 'phrase' | 'code';
  /** What ssh said, as it said it. */
  readonly text: string;
}

export function promptOf(text: string): Prompt {
  const said = text.trim();
  if (/authenticity of host|continue connecting/i.test(said)) return { kind: 'print', text: said };
  if (/passphrase/i.test(said)) return { kind: 'phrase', text: said };
  return { kind: /password/i.test(said) ? 'password' : 'code', text: said };
}

/** Answers it; undefined: it is not answered, and ssh goes on without. */
export type Answering = (prompt: Prompt) => Promise<string | undefined>;

export interface Askpass {
  /** What to add to the environment of one ssh, whose questions `answer` gets; `done`: it has ended, and may ask no more. */
  for(answer: Answering): { readonly env: Readonly<Record<string, string>>; done(): void };
  close(): void;
}

/** What stands among ssh's words when it asked and did not say what. */
export const UNSAID = 'This version of ssh does not pass on what it asks. Version 8.1 or later does.';

/** The program ssh starts, its last words the question. The ssh of Windows before 8.1 gives none: that is a no, with the reason. */
const HELPER = `'use strict';
const { SCCODE_ASK: at, SCCODE_ASK_WORD: word } = process.env;
const asked = process.argv.slice(require.main === module ? 2 : 1);
if (asked.length === 0) {
  try { require('node:fs').writeSync(2, '${UNSAID}\\n'); } catch {}
  process.exit(1);
}
let said = '';
const channel = require('node:net').connect(at, () => channel.write(JSON.stringify({ word, prompt: asked.join(' ') }) + '\\n'));
channel.setEncoding('utf8');
channel.on('data', (text) => { said += text; });
channel.on('error', () => process.exit(1));
channel.on('end', () => {
  let value;
  try { value = JSON.parse(said).value; } catch {}
  if (typeof value === 'string') process.stdout.write(value + '\\n', () => process.exit(0));
  else process.exit(1);
});
`;

/**
 * What the ssh made for Windows is given, which cannot start a script: the beginning of a command line, behind which it
 * puts the question. `--`: what a server asks may look like an option, and is none. NODE_OPTIONS is no way there: the app
 * that goes out does not hear it (`fuses.mjs`). Of its environment this ssh understands plain letters only, so the script
 * is named by a variable, which Node reads itself, and a program at a path with others by its name alone.
 */
const lineFor = (node: string): string => `"${isPlain(node) ? node : basename(node)}" -e "require(process.env.SCCODE_ASK_BY)" --`;
const isPlain = (path: string): boolean => /^[ -~]*$/.test(path);

/** Whether this ssh starts a script: any but the one made for Windows; there are others there, of Git and of Cygwin. */
export const startsScripts = (ssh: string): Promise<boolean> =>
  process.platform !== 'win32'
    ? Promise.resolve(true)
    : new Promise((done) => execFile(ssh, ['-V'], { timeout: 10_000, windowsHide: true }, (_error, stdout, stderr) => done(/^OpenSSH_\d/m.test(stdout + stderr))));

export interface AskpassSetup {
  readonly node?: string;
  /** ssh starts a script (`startsScripts`). */
  readonly script?: boolean;
  /** What ssh is started with. */
  readonly env?: Readonly<Record<string, string | undefined>>;
}

const MOST = 65_536;

/** `place`: where its folder is made. */
export async function openAskpass(place?: string, { node = process.execPath, script = process.platform !== 'win32', env: its = process.env }: AskpassSetup = {}): Promise<Askpass> {
  const asking = new Map<string, Answering>();
  const open = new Set<Socket>();
  const server = createServer((socket) => {
    open.add(socket);
    let had = '';
    socket.setEncoding('utf8');
    socket.on('error', () => undefined);
    socket.once('close', () => open.delete(socket));
    const heard = (text: string): void => {
      had += text;
      const end = had.indexOf('\n');
      if (end === -1) return void (had.length > MOST && socket.destroy());
      socket.off('data', heard);
      let asked: { readonly word?: unknown; readonly prompt?: unknown };
      try {
        asked = JSON.parse(had.slice(0, end)) as typeof asked;
      } catch {
        return void socket.destroy();
      }
      const answer = typeof asked.word === 'string' ? asking.get(asked.word) : undefined;
      if (answer === undefined || typeof asked.prompt !== 'string') return void socket.destroy();
      void answer(promptOf(asked.prompt))
        .catch(() => undefined)
        .then((value) => socket.end(JSON.stringify({ value })));
    };
    socket.on('data', heard);
  });
  const { folder, address, remove } = ownChannel(place);
  try {
    await new Promise<void>((done, fail) => {
      server.once('error', fail);
      server.listen(address, () => (server.off('error', fail), done()));
    });
  } catch (error) {
    remove();
    throw error;
  }
  // It alone does not keep the program running.
  server.unref();
  server.on('error', () => undefined);
  const helper = join(folder, 'ask.cjs');
  writeFileSync(helper, HELPER, { mode: 0o600 });
  const program = join(folder, 'ask');
  if (script) {
    const quoted = (text: string): string => `'${text.replaceAll("'", `'\\''`)}'`;
    // On Windows it is Git's shell that runs it: what looks like a path in the question is not to be written as a Windows one.
    const asGiven = process.platform === 'win32' ? "export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*'\n" : '';
    writeFileSync(program, `#!/bin/sh\n${asGiven}ELECTRON_RUN_AS_NODE=1 exec ${quoted(node)} ${quoted(helper)} "$@"\n`);
    chmodSync(program, 0o700);
  }
  const started: Readonly<Record<string, string>> = script
    ? { SSH_ASKPASS: process.platform === 'win32' ? program.replaceAll('\\', '/') : program }
    : {
        SSH_ASKPASS: lineFor(node),
        SCCODE_ASK_BY: helper,
        ELECTRON_RUN_AS_NODE: '1',
        // It is found in its folder, and not in whatever folder ssh runs in.
        ...(isPlain(node) ? {} : { PATH: `${valueOf(its, 'PATH') ?? ''}${delimiter}${dirname(node)}`, NoDefaultCurrentDirectoryInExePath: '1' }),
      };
  return {
    for(answer) {
      const word = randomBytes(24).toString('hex');
      asking.set(word, answer);
      return {
        env: {
          ...started,
          SSH_ASKPASS_REQUIRE: 'force',
          // An ssh from before that was there asks this way when it has a display and no terminal.
          DISPLAY: process.env['DISPLAY'] ?? ':0',
          SCCODE_ASK: address,
          SCCODE_ASK_WORD: word,
        },
        done: () => void asking.delete(word),
      };
    },
    close() {
      asking.clear();
      for (const socket of open) socket.destroy();
      server.close();
      remove();
    },
  };
}
