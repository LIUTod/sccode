// Whether a packed program hands on what ssh asks and brings the answer back (`hands/servers/askpass.ts`). What goes out
// has switches turned off that the program of the sources has on (`fuses.mjs`), so what is tried there says nothing of it.

import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { openAskpass } from '../../../hands/servers/askpass.ts';
import { asWindowsReads } from '../../../hands/servers/testing.ts';

const QUESTION = "me@web-1.example's password: ";

/** `script`: as an ssh starts it that starts scripts, or as the one made for Windows. */
async function answers(program, script) {
  const root = mkdtempSync(join(tmpdir(), 'sccode-asks-'));
  const askpass = await openAskpass(root, { node: program, script });
  try {
    const asked = [];
    const { env } = askpass.for(async ({ text }) => (asked.push(text), 'made-up'));
    const [first, ...words] = asWindowsReads(env.SSH_ASKPASS);
    const said = await new Promise((done) => {
      const child = spawn(first, [...words, QUESTION], { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, timeout: 60_000 });
      let out = '';
      child.stdout.on('data', (part) => (out += String(part)));
      child.once('error', (error) => done(error.message));
      child.once('close', () => done(out));
    });
    return said === 'made-up\n' && asked.length === 1 && asked[0] === QUESTION.trim();
  } finally {
    askpass.close();
    rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

/** By each way there is on this system. */
export async function answersSsh(program) {
  for (const script of process.platform === 'win32' ? [false] : [true, false]) if (!(await answers(program, script))) return false;
  return true;
}
