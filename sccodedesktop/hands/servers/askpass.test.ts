import { execFile, execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, expect, test } from 'vitest';

import { openAskpass, promptOf, UNSAID, type Askpass, type Prompt } from './askpass.ts';

let open: Askpass | undefined;
afterEach(() => {
  open?.close();
  open = undefined;
});

const has = (program: string): boolean => {
  try {
    execFileSync(program, ['-?'], { stdio: 'ignore', timeout: 5_000 });
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ENOENT';
  }
};
const word = ['cor', 'rect', ' horse'].join('');

/** `ssh-keygen` asks for what a key is locked with as ssh does, and by the same program: no connection is made. */
const opens = (path: string, env: Readonly<Record<string, string>>): Promise<{ readonly code: number; readonly said: string }> =>
  new Promise((done) => {
    // Apart from any terminal, as the service is: one there is would be asked first by an ssh of before 8.4.
    const child = execFile('ssh-keygen', ['-y', '-f', path], { env: { ...process.env, ...env }, timeout: 60_000, windowsHide: true }, (error, stdout, stderr) => done({ code: error === null ? 0 : 1, said: stdout + stderr }));
    child.stdin?.end();
  });

test.skipIf(!has('ssh-keygen'))('what a key is locked with is asked of the person, and their answer opens it', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'sccode-key-'));
  const key = join(folder, 'id');
  execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', word, '-C', '', '-f', key]);
  open = await openAskpass();
  const asked: Prompt[] = [];
  const answers = [word, 'wrong', undefined];
  const one = open.for(async (prompt) => (asked.push(prompt), answers.shift()));
  const opened = await opens(key, one.env);
  // The end of the line is the system's.
  expect({ ...opened, said: opened.said.trimEnd() }).toEqual({ code: 0, said: readFileSync(`${key}.pub`, 'utf8').trim() });
  expect(asked).toHaveLength(1);
  expect(asked[0]!.kind).toBe('phrase');
  expect((await opens(key, one.env)).code).toBe(1);
  expect((await opens(key, one.env)).code).toBe(1);
  // It has ended: nothing is answered any more, nor is the person asked.
  const before = asked.length;
  one.done();
  expect((await opens(key, one.env)).code).toBe(1);
  expect(asked).toHaveLength(before);
});

test('on Windows an ssh that does not pass on what it asks is told no at once, and why is told', async () => {
  open = await openAskpass(undefined, process.execPath, 'win32');
  const asked: string[] = [];
  const { env } = open.for(async ({ text }) => (asked.push(text), 'secret'));
  /** As ssh starts it: what it gets itself stays open meanwhile. */
  const started = (args: readonly string[]): Promise<{ readonly code: number | null; readonly said: string; readonly told: string }> =>
    new Promise((done) => {
      const child = spawn(env['SSH_ASKPASS']!, args, { env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
      let [said, told] = ['', ''];
      child.stdout.on('data', (part) => (said += String(part)));
      child.stderr.on('data', (part) => (told += String(part)));
      const late = setTimeout(() => child.kill(), 10_000);
      child.once('close', (code) => (clearTimeout(late), done({ code, said, told })));
    });
  expect(await started(["me@web-1.example's password: "])).toEqual({ code: 0, said: 'secret\n', told: '' });
  // Node has made a path of it, which is not what was asked.
  expect(asked).toEqual(["me@web-1.example's password:"]);
  expect(await started([])).toEqual({ code: 1, said: '', told: `${UNSAID}\n` });
  expect(asked).toHaveLength(1);
}, 30_000);

test('one that does not know the word is told nothing, and nothing is left when it closes', async () => {
  open = await openAskpass();
  let asked = 0;
  const { env } = open.for(async () => ((asked += 1), 'secret'));
  const say = (text: string): Promise<string> =>
    new Promise((done) => {
      let said = '';
      const channel = connect(env['SCCODE_ASK']!, () => channel.write(text));
      channel.on('data', (part) => (said += String(part)));
      channel.on('error', () => undefined);
      channel.once('close', () => done(said));
    });
  expect(await say(`${JSON.stringify({ word: 'x'.repeat(48), prompt: 'password:' })}\n`)).toBe('');
  expect(await say('no json\n')).toBe('');
  expect(asked).toBe(0);
  expect(await say(`${JSON.stringify({ word: env['SCCODE_ASK_WORD'], prompt: 'password:' })}\n`)).toBe('{"value":"secret"}');
  if (process.platform !== 'win32') {
    const folder = dirname(env['SSH_ASKPASS']!);
    expect(existsSync(folder)).toBe(true);
    open.close();
    expect(existsSync(folder)).toBe(false);
  }
});

test('what is asked is told by how ssh says it', () => {
  expect(promptOf("The authenticity of host 'web (192.0.2.7)' can't be established.\nED25519 key fingerprint is SHA256:x.\nAre you sure you want to continue connecting (yes/no/[fingerprint])? ").kind).toBe('print');
  expect(promptOf("C:\\Users\\me\\Enter passphrase for key 'C:\\Users\\me\\.ssh\\id_ed25519': ").kind).toBe('phrase');
  expect(promptOf("deploy@web's password: ").kind).toBe('password');
  expect(promptOf('(deploy@web) Password: ').kind).toBe('password');
  expect(promptOf('(deploy@web) Verification code: ')).toEqual({ kind: 'code', text: '(deploy@web) Verification code:' });
});
