/**
 * What ssh asks while it signs in (a password, what a key is locked with, whether a server's key is the right one) is
 * put to the person, and their answer handed to it. ssh starts a program for that and reads what it prints: here one
 * that asks this process, over a channel of this computer, with a word that only that one ssh was given. So nothing of
 * it is on a command line, in a file or in the environment.
 */

import { randomBytes } from 'node:crypto';
import { chmodSync, writeFileSync } from 'node:fs';
import { createServer, type Socket } from 'node:net';
import { join } from 'node:path';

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

/**
 * The program ssh starts, whose first argument is the question. On Windows ssh cannot start a script: there it starts
 * Node itself, which reads this first (`--require`) and takes the question for the file it is to run. It has made a
 * path of it, in the folder it is started in: without that folder it is the question again. This is then run again, as a
 * program of its own. The
 * ssh of Windows before 8.1 gives no question, and Node would wait for a program to read: that is a no, with the reason.
 */
const HELPER = `'use strict';
const { SCCODE_ASK: at, SCCODE_ASK_WORD: word } = process.env;
if (require.main === module) {
  let said = '';
  const channel = require('node:net').connect(at, () => channel.write(JSON.stringify({ word, prompt: process.argv.slice(2).join(' ') }) + '\\n'));
  channel.setEncoding('utf8');
  channel.on('data', (text) => { said += text; });
  channel.on('error', () => process.exit(1));
  channel.on('end', () => {
    let value;
    try { value = JSON.parse(said).value; } catch {}
    if (typeof value === 'string') process.stdout.write(value + '\\n', () => process.exit(0));
    else process.exit(1);
  });
} else if (at !== undefined && process.argv.length > 1 && !require('node:fs').existsSync(process.argv[1])) {
  const { join, sep } = require('node:path');
  const [, path, ...more] = process.argv;
  const folder = join(process.cwd(), sep);
  const { status } = require('node:child_process').spawnSync(process.execPath, [__filename, path.startsWith(folder) ? path.slice(folder.length) : path, ...more], { env: { ...process.env, NODE_OPTIONS: '' }, stdio: 'inherit', windowsHide: true });
  process.exit(status ?? 1);
} else if (at !== undefined && process.argv.length === 1 && process.execArgv.length === 0) {
  try { require('node:fs').writeSync(2, '${UNSAID}\\n'); } catch {}
  process.exit(1);
}
`;

const MOST = 65_536;

/** `place`: where its folder is made. */
export async function openAskpass(place?: string, node = process.execPath, platform: NodeJS.Platform = process.platform): Promise<Askpass> {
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
  if (platform !== 'win32') {
    const quoted = (text: string): string => `'${text.replaceAll("'", `'\\''`)}'`;
    writeFileSync(program, `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec ${quoted(node)} ${quoted(helper)} "$@"\n`);
    chmodSync(program, 0o700);
  }
  return {
    for(answer) {
      const word = randomBytes(24).toString('hex');
      asking.set(word, answer);
      return {
        env: {
          SSH_ASKPASS: platform === 'win32' ? node : program,
          SSH_ASKPASS_REQUIRE: 'force',
          // An ssh from before that was there asks this way when it has a display and no terminal.
          DISPLAY: process.env['DISPLAY'] ?? ':0',
          SCCODE_ASK: address,
          SCCODE_ASK_WORD: word,
          ...(platform === 'win32' ? { ELECTRON_RUN_AS_NODE: '1', NODE_OPTIONS: `--require ${JSON.stringify(helper)}` } : {}),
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
