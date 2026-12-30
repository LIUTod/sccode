import { spawn } from 'node:child_process';
import { chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';

import { expect, test } from 'vitest';

import { FarError, openSftp } from './sftp.ts';

/** The ssh service's own program for files, where this computer has one: no ssh, no connection, it reads and writes this disk. */
const SERVICE = ['/usr/libexec/sftp-server', '/usr/lib/openssh/sftp-server', '/usr/lib/ssh/sftp-server', '/usr/libexec/openssh/sftp-server', 'C:\\Windows\\System32\\OpenSSH\\sftp-server.exe'].find((path) => existsSync(path));
const asThere = (path: string): string => (process.platform === 'win32' ? `/${path.replaceAll('\\', '/')}` : path);

async function begun(before = '') {
  const child = spawn(SERVICE!, [], { stdio: ['pipe', 'pipe', 'ignore'] });
  const output = new PassThrough();
  output.write(before);
  child.stdout.pipe(output);
  const ended = new Promise<string>((done) => child.once('close', () => done('the service ended')));
  const sftp = await openSftp({ input: child.stdin, output, ended, end: () => void child.kill() }, 5_000);
  const folder = realpathSync.native(mkdtempSync(join(tmpdir(), 'sccode-sftp-')));
  return { sftp, folder, child, at: (name: string) => asThere(join(folder, name)) };
}

test.skipIf(SERVICE === undefined)('files are looked at, listed and read as they are there', async () => {
  // A start-up file on the server that prints something is no harm.
  const { sftp, folder, at } = await begun('Welcome to web-1\n');
  mkdirSync(join(folder, 'src'));
  writeFileSync(join(folder, 'src/a.ts'), 'one\n');
  writeFileSync(join(folder, '數據 one.txt'), '');
  const large = Buffer.alloc(3_000_017, 'abcdefghijklmnopqrstuvwxyz');
  writeFileSync(join(folder, 'large.bin'), large);
  expect((await sftp.entries(at(''))).map(({ name, stat }) => `${name} ${stat.kind}`).sort()).toEqual(['large.bin file', 'src folder', '數據 one.txt file']);
  expect(await sftp.look(at('src/a.ts'))).toMatchObject({ kind: 'file', size: 4 });
  expect(await sftp.look(at('src/none.ts'))).toBeUndefined();
  expect(await sftp.look(at('none/none.ts'))).toBeUndefined();
  const read = await sftp.read(at('large.bin'), 10_000_000);
  expect('bytes' in read && read.bytes.equals(large)).toBe(true);
  expect(await sftp.read(at('large.bin'), 1_000)).toEqual({ tooBig: large.length });
  expect(await sftp.read(at('數據 one.txt'), 1_000)).toMatchObject({ bytes: Buffer.alloc(0) });
  expect(await sftp.read(at('src'), 1_000)).toEqual({ not: 'folder' });
  await expect(sftp.read(at('none'), 1_000)).rejects.toMatchObject({ why: 'missing' });
  sftp.close();
  await expect(sftp.look(at('src'))).rejects.toMatchObject({ why: 'gone' });
});

test.skipIf(SERVICE === undefined)('a path is told as it really is, also where its last parts are not there', async () => {
  const { sftp, folder, at } = await begun();
  mkdirSync(join(folder, 'real/inner'), { recursive: true });
  expect(await sftp.real(at('real/inner/../inner'))).toBe(at('real/inner'));
  expect(await sftp.real(at('real/none/deeper/a.ts'))).toBe(at('real/none/deeper/a.ts'));
  if (process.platform !== 'win32') {
    symlinkSync(join(folder, 'real'), join(folder, 'link'));
    expect(await sftp.real(at('link/inner'))).toBe(at('real/inner'));
    expect(await sftp.real(at('link/none/a.ts'))).toBe(at('real/none/a.ts'));
    expect(await sftp.look(at('link'), true)).toMatchObject({ kind: 'link' });
    expect(await sftp.look(at('link'))).toMatchObject({ kind: 'folder' });
  }
  sftp.close();
});

test.skipIf(SERVICE === undefined)('a file is put in the place of another as a whole, with its permissions; a new one has its folders made', async () => {
  const { sftp, folder, at } = await begun();
  writeFileSync(join(folder, 'run.sh'), 'old, and longer than the new one\n');
  if (process.platform !== 'win32') chmodSync(join(folder, 'run.sh'), 0o754);
  linkSync(join(folder, 'run.sh'), join(folder, 'other-name'));
  await sftp.replace(at('run.sh'), Buffer.from('new\n'), '.sccode-1');
  expect(readFileSync(join(folder, 'run.sh'), 'utf8')).toBe('new\n');
  if (process.platform !== 'win32') expect(statSync(join(folder, 'run.sh')).mode & 0o777).toBe(0o754);
  expect(readFileSync(join(folder, 'other-name'), 'utf8'), 'it is another file, not written through').toContain('old');
  const large = Buffer.alloc(1_500_003, 'xyz');
  await sftp.replace(at('made/for/it/large.bin'), large, '.sccode-2');
  expect(readFileSync(join(folder, 'made/for/it/large.bin')).equals(large)).toBe(true);
  await expect(sftp.replace(at('made'), Buffer.from('x'), '.sccode-3')).rejects.toThrow('a folder');
  expect(readdirSync(folder).filter((name) => name.startsWith('.sccode'))).toEqual([]);
  await sftp.remove(at('run.sh'));
  expect(existsSync(join(folder, 'run.sh'))).toBe(false);
  sftp.close();
});

test.skipIf(SERVICE === undefined || process.platform === 'win32' || process.getuid?.() === 0)('where nothing may be put beside it, the file itself is written', async () => {
  const { sftp, folder, at } = await begun();
  mkdirSync(join(folder, 'shut'));
  writeFileSync(join(folder, 'shut/a.conf'), 'long, longer, longest\n');
  chmodSync(join(folder, 'shut'), 0o555);
  await sftp.replace(at('shut/a.conf'), Buffer.from('short\n'), '.sccode-1');
  expect(readFileSync(join(folder, 'shut/a.conf'), 'utf8')).toBe('short\n');
  await expect(sftp.replace(at('shut/new.conf'), Buffer.from('x'), '.sccode-2')).rejects.toMatchObject({ why: 'rights' });
  chmodSync(join(folder, 'shut'), 0o755);
  sftp.close();
});

test.skipIf(SERVICE === undefined)('what is under way when the connection breaks fails, and says so', async () => {
  const { sftp, child, at } = await begun();
  const under = Promise.allSettled([sftp.look(at('a')), sftp.entries(at(''))]);
  child.kill('SIGKILL');
  await under;
  await expect(sftp.look(at('a'))).rejects.toMatchObject({ why: 'gone' });
  expect(sftp.over).toBe(true);
});

test('what is no file channel is given up, and so is one that is silent', async () => {
  const nothing = { input: new PassThrough(), ended: new Promise<string>(() => undefined), end: () => undefined };
  const chatty = new PassThrough();
  const said = openSftp({ ...nothing, output: chatty }, 5_000);
  chatty.write(Buffer.alloc(70_000, 'This account is currently not available.\n'));
  await expect(said).rejects.toThrow(FarError);
  await expect(openSftp({ ...nothing, output: new PassThrough() }, 60)).rejects.toMatchObject({ why: 'gone' });
  const ends = new PassThrough();
  await expect(openSftp({ ...nothing, output: ends, ended: Promise.resolve('subsystem request failed') }, 5_000)).rejects.toThrow('subsystem request failed');
});
