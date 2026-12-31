import { execFile, execFileSync, spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

import { afterEach, describe, expect, test } from 'vitest';

import { openAskpass, promptOf, startsScripts, UNSAID, type Askpass, type Prompt } from './askpass.ts';
import { asWindowsReads } from './testing.ts';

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
  open = await openAskpass(undefined, { script: await startsScripts('ssh') });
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

describe('the ssh made for Windows, which cannot start a script', () => {
  /** As it starts what it was given, by a program that hears nothing of NODE_OPTIONS, as the app that goes out: the question comes behind the line, and the system takes the whole apart. */
  const started = (env: Readonly<Record<string, string>>, question?: string): Promise<{ readonly code: number | null; readonly said: string; readonly told: string }> =>
    new Promise((done) => {
      const [program, ...words] = asWindowsReads(env['SSH_ASKPASS']!);
      const child = spawn(program!, [...words, ...(question === undefined ? [] : [question])], { env: { ...process.env, ...env, NODE_OPTIONS: '' }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
      let [said, told] = ['', ''];
      child.stdout.on('data', (part) => (said += String(part)));
      child.stderr.on('data', (part) => (told += String(part)));
      const late = setTimeout(() => child.kill(), 10_000);
      child.once('error', (error) => (clearTimeout(late), done({ code: null, said, told: error.message })));
      child.once('close', (code) => (clearTimeout(late), done({ code, said, told })));
    });

  test('what it asks comes to the person as it was asked, and is never an option of the program', async () => {
    open = await openAskpass(undefined, { script: false });
    const asked: string[] = [];
    const { env } = open.for(async ({ text }) => (asked.push(text), 'secret'));
    const questions = [
      "me@web-1.example's password: ",
      "The authenticity of host 'web-1 (192.0.2.7)' can't be established.\nED25519 key fingerprint is SHA256:x.\nAre you sure you want to continue connecting (yes/no/[fingerprint])? ",
      // Before 8.6 a server's own words stand there alone.
      '--eval=process.stdout.write("run")',
      '-p 1+1',
    ];
    for (const question of questions) expect(await started(env, question)).toEqual({ code: 0, said: 'secret\n', told: '' });
    expect(asked).toEqual(questions.map((question) => question.trim()));
  }, 30_000);

  test('one that does not pass on what it asks is told no at once, and why is told', async () => {
    open = await openAskpass(undefined, { script: false });
    let asked = 0;
    const { env } = open.for(async () => ((asked += 1), 'secret'));
    expect(await started(env)).toEqual({ code: 1, said: '', told: `${UNSAID}\n` });
    expect(asked).toBe(0);
  }, 30_000);

  test('a program at a path with other letters than plain ones is found: of its environment that ssh reads only those', async () => {
    const folder = join(mkdtempSync(join(tmpdir(), 'sccode-ask-')), '張三 的程序');
    mkdirSync(folder);
    const node = join(folder, basename(process.execPath));
    if (process.platform === 'win32') copyFileSync(process.execPath, node);
    else symlinkSync(process.execPath, node);
    open = await openAskpass(join(folder, 'run'), { script: false, node });
    const { env } = open.for(async () => 'secret');
    expect(env['SSH_ASKPASS']).toMatch(/^[ -~]+$/);
    expect(await started(env, "me@web-1.example's password: ")).toEqual({ code: 0, said: 'secret\n', told: '' });
  }, 60_000);
});

test('one that does not know the word is told nothing, and nothing is left when it closes', async () => {
  open = await openAskpass(undefined, { script: true });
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
  const folder = dirname(env['SSH_ASKPASS']!);
  expect(existsSync(folder)).toBe(true);
  open.close();
  expect(existsSync(folder)).toBe(false);
});

test('what is asked is told by how ssh says it', () => {
  expect(promptOf("The authenticity of host 'web (192.0.2.7)' can't be established.\nED25519 key fingerprint is SHA256:x.\nAre you sure you want to continue connecting (yes/no/[fingerprint])? ").kind).toBe('print');
  expect(promptOf("Enter passphrase for key 'C:\\Users\\me/.ssh/id_ed25519': ").kind).toBe('phrase');
  expect(promptOf("deploy@web's password: ").kind).toBe('password');
  expect(promptOf('(deploy@web) Password: ').kind).toBe('password');
  expect(promptOf('(deploy@web) Verification code: ')).toEqual({ kind: 'code', text: '(deploy@web) Verification code:' });
});
