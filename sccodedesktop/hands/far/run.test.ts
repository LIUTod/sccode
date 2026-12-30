import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, expect, test } from 'vitest';

import { emptied, killGroup, remains } from '../ending.ts';
import { farAccount, Marks, startFar, type FarCommand } from './run.ts';

/** What stands for ssh: it gives the line it is to run to a login shell, as the ssh service does. */
const shells = process.platform === 'win32' ? [] : ['/bin/sh', '/bin/bash', '/bin/zsh', '/bin/dash', '/bin/ksh', '/bin/tcsh'].filter((path) => existsSync(path));
const reachedBy = (login: string) => ({ argv: [login, '-c'], env: { ...process.env, SHELL: '/bin/sh' }, done: () => undefined });
const folder = (): string => realpathSync.native(mkdtempSync(join(tmpdir(), 'sccode-far-')));
const begun: ReturnType<typeof startFar>[] = [];
function start(command: string, more: Partial<FarCommand> & { readonly login?: string } = {}) {
  const { login = '/bin/sh', ...rest } = more;
  const far = startFar(reachedBy(login), { command, folder: tmpdir(), shell: '/bin/sh', env: {}, ...rest });
  begun.push(far);
  const said = { out: '', err: '', exit: undefined as number | null | undefined, closed: false };
  far.child.stdout!.setEncoding('utf8').on('data', (text: string) => (said.out += text));
  far.child.stderr!.setEncoding('utf8').on('data', (text: string) => (said.err += text));
  far.child.on('exit', (code) => (said.exit = code));
  const closed = new Promise<void>((done) => far.child.once('close', () => ((said.closed = true), done())));
  return { ...far, said, closed };
}
const until = async (is: () => boolean, what: () => unknown = () => ''): Promise<void> => {
  for (const limit = Date.now() + 8_000; !is(); await new Promise((wait) => setTimeout(wait, 10))) if (Date.now() > limit) throw new Error(`it never came to be: ${is.toString()} ${JSON.stringify(what())}`);
};
/** Whether a process is there, by its number. */
const isThere = (pid: string): boolean => {
  try {
    process.kill(Number(pid), 0);
    return true;
  } catch {
    return false;
  }
};
afterEach(() => begun.splice(0).forEach(({ child }) => void killGroup(child, 'SIGKILL')));

test.each(shells)('whatever the shell of the account is (%s), the command is run as it was written', async (login) => {
  const where = folder();
  const command = `printf '%s|' "a  b" 'it'"'"'s' '100%d' '\\n' '中文 ✓' "$HERE"; pwd; cat <<'E' >&2\nline one\n\ttwo \\ $x !!\nE\nexit 7`;
  const { said, closed, broke } = start(command, { login, folder: where, env: { HERE: `it's\n"here"` } });
  await closed;
  expect(said).toEqual({ out: `a  b|it's|100%d|\\n|中文 ✓|it's\n"here"|${where}\n`, err: 'line one\n\ttwo \\ $x !!\n', exit: 7, closed: true });
  expect(broke()).toBeUndefined();
});

test.skipIf(shells.length === 0)('what the server says as it lets in, and what start-up files print, is not of the command', async () => {
  const greets = { argv: ['/bin/sh', '-c', 'echo "Welcome to web-1" >&2; echo "hello from .bashrc"; printf "no line end"; exec /bin/sh -c "$0"'], env: process.env, done: () => undefined };
  const far = startFar(greets, { command: 'echo out; echo err >&2', folder: '/', shell: '/bin/sh', env: {} });
  let [out, err] = ['', ''];
  far.child.stdout!.on('data', (text: Buffer) => (out += String(text)));
  far.child.stderr!.on('data', (text: Buffer) => (err += String(text)));
  await new Promise((done) => far.child.once('close', done));
  expect([out, err]).toEqual(['out\n', 'err\n']);
});

test.skipIf(shells.length === 0)('a command of any length gets there, and what it prints comes as it is printed', async () => {
  const long = 'x'.repeat(90_000);
  const { said, closed } = start(`c=${long}; echo \${#c}; sleep 0.4; echo after`);
  await until(() => said.out === '90000\n', () => said.out.length);
  expect(said.closed).toBe(false);
  await closed;
  expect(said).toMatchObject({ out: '90000\nafter\n', exit: 0 });
  const missing = start('echo no', { folder: '/none/such' });
  await missing.closed;
  expect(missing.said.out).toBe('');
  expect(missing.said.exit).toBe(1);
  expect(missing.said.err).toContain('/none/such');
});

const posix = shells.filter((path) => !path.endsWith('tcsh'));
test.each(posix)('%s: stopped, it ends with all it started; deaf to that, it is ended', async (shell) => {
  const { child, said, closed } = start(`trap 'echo asked; exit 3' TERM; sleep 60 & p=$!; sleep 0.3; echo $p; wait`, { shell }); // What a shell has only just begun may still take a signal as the shell itself would.
  await until(() => /^\d+\n/.test(said.out));
  void killGroup(child, 'SIGTERM');
  await closed;
  // Ended, it is there until the system has taken it away.
  await until(() => !isThere(said.out.trim().split('\n')[0]!));
  const deaf = start(`trap '' TERM; echo $$; while :; do sleep 0.1; done`, { shell });
  await until(() => /^\d+\n/.test(deaf.said.out));
  void killGroup(deaf.child, 'SIGTERM');
  await new Promise((wait) => setTimeout(wait, 200));
  expect(deaf.said.exit).toBeUndefined();
  void killGroup(deaf.child, 'SIGKILL');
  await deaf.closed;
  await until(() => !isThere(deaf.said.out.trim()));
});

test.skipIf(shells.length === 0)('what it leaves running is known, and ends when it is ended', async () => {
  const { child, said } = start('sleep 60 & echo $!; exit 4');
  await until(() => said.exit !== undefined);
  expect(said.exit).toBe(4);
  expect(said.closed).toBe(false);
  expect(await remains(child)).toBe(true);
  void killGroup(child, 'SIGTERM');
  await emptied(child);
  expect(await remains(child)).toBe(false);
  await until(() => said.closed);
  await until(() => !isThere(said.out.trim()));
});

test.skipIf(shells.length === 0)('when the connection breaks the command there ends by itself, and here it is known to be broken', async () => {
  const { child, said, closed, broke } = start('echo $$; sleep 60');
  await until(() => /^\d+\n/.test(said.out));
  // Only the program here that stands for ssh; the shell there is another process, and finds its input ended.
  const pid = said.out.trim();
  const far = start('echo $$; sleep 60', { login: '/bin/sh' });
  await until(() => /^\d+\n/.test(far.said.out));
  void killGroup(child, 'SIGKILL');
  await closed;
  await until(() => !isThere(pid));
  expect(broke()).toBeUndefined();

  // One that ends before it has said a word never began there.
  const never = startFar({ argv: ['/bin/sh', '-c', 'echo "ssh: connect to host web-1 port 22: Connection refused" >&2; exit 255; :'], env: process.env, done: () => undefined }, { command: 'echo no', folder: '/', shell: '/bin/sh', env: {} });
  let err = '';
  never.child.stderr!.on('data', (text: Buffer) => (err += String(text)));
  await new Promise((done) => never.child.once('close', done));
  expect(never.broke()).toBe('before');
  expect(err).toContain('refused');
});

test('the words of the shell are taken out of what the command wrote, wherever they are cut', () => {
  const all = Buffer.from('one\n@m1 began\ntwo@m1 left 3\n@m2 three\n中@m1 done 3\nfour@m');
  for (let size = 1; size < all.length; size += 1) {
    const heard: string[] = [];
    const marks = new Marks('m1', (word, code) => heard.push(`${word} ${String(code)}`));
    const own: Buffer[] = [];
    for (let at = 0; at < all.length; at += size) own.push(marks.take(all.subarray(at, at + size)));
    own.push(marks.rest());
    expect(Buffer.concat(own).toString()).toBe('one\ntwo@m2 three\n中four@m');
    expect(heard).toEqual(['began 0', 'left 3', 'done 3']);
  }
});

test.each(posix)('the account (%s) is read with what its start-up files set', async (shell) => {
  const home = folder();
  execFileSync('/bin/sh', ['-c', `for f in .profile .bash_profile .zprofile; do printf 'echo hello from the start-up file\\nexport PATH="/opt/managed/bin:$PATH"\\nexport TWO="first\\nsecond"\\n' > "$1/$f"; done`, 'x', home]);
  const { env, ...account } = await farAccount({ argv: ['/bin/sh', '-c'], env: { HOME: home, SHELL: shell, PATH: '/usr/bin:/bin:/usr/sbin:/sbin', SSH_CONNECTION: '192.0.2.1 1 192.0.2.2 22' }, done: () => undefined });
  expect(account).toEqual({ shell, home, bash: ['/bin/bash', '/usr/bin/bash'].some((path) => existsSync(path)) });
  expect(env['PATH']).toContain('/opt/managed/bin');
  expect(env['TWO']).toBe('first\nsecond');
  expect(env['SSH_CONNECTION']).toBeUndefined();
  expect(readFileSync(join(home, '.profile'), 'utf8')).toContain('hello');
  await expect(farAccount({ argv: ['/bin/sh', '-c', 'echo "Connection refused" >&2; exit 255; :'], env: {}, done: () => undefined })).rejects.toThrow('Connection refused');
});
