/**
 * For trying what is done with servers without one: a program that stands for ssh. It connects to nothing. It says and
 * asks what ssh would, by a file that tells how the made-up servers stand, read anew at each look, so a test can have
 * one fill up, end or come back.
 */

import { existsSync, mkdirSync, mkdtempSync, renameSync, writeFileSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { onPath } from '../findpython.ts';

export interface MadeUpServer {
  /** The share of its processors at work, of its memory and its disk in use. */
  readonly cpu?: number;
  readonly memory?: number;
  readonly disk?: number;
  readonly system?: string;
  /** It runs Windows: its first words say so, there is no `sh`, and it is read by its PowerShell. `hidden`: they do not say so. */
  readonly windows?: true | 'hidden';
  /** How it stands cannot be read; what the system said, when it is for want of rights. */
  readonly unread?: string;
  /** Where it is reached; null: through another program, and ssh does not know. And what it calls itself. */
  readonly at?: string | null;
  readonly own?: string | null;
  /** It cannot begin a program: what is read there with one is not said. */
  readonly choked?: true;
  /** So many milliseconds until it answers. */
  readonly slow?: number;
  /** Asked for when it signs in; without one, a key lets in. */
  readonly password?: string;
  /** Another host it is reached through asks for a password of its own first. */
  readonly through?: { readonly host: string; readonly password: string };
  /** Its key is not known yet: whether it is the right one is asked. */
  readonly unknown?: true;
  /** This computer's ssh is one of before 8.7, which says otherwise how it was let in: that of Windows 10, of Ubuntu 20.04. */
  readonly older?: true;
  /** What ssh says in place of a connection, and ends; when it was there, it ends now. */
  readonly down?: string;
  /** Lines of `systemctl show` and `docker ps`, as the script prints them. */
  readonly services?: string;
  readonly containers?: string;
  /** Where its programs take connections, as the script prints it: `0.0.0.0:3000 node`. */
  readonly listens?: readonly string[];
  /** Which programs there are: name and memory in bytes. */
  readonly programs?: Readonly<Record<string, number>>;
  /** A folder of this computer that is the account's own there: files and commands of a project are this computer's own then. */
  readonly real?: string;
  /** What takes connections there, by its port: a port or a socket of this computer; a page, which it answers with itself; or what ssh says instead of a connection. */
  readonly ports?: Readonly<Record<string, number | string | { readonly page: string } | { readonly says: string }>>;
  /** What a command run there prints; any other prints nothing. `exit N` as the first line: how it ends. */
  readonly runs?: Readonly<Record<string, string>>;
}

/** The ssh service's program for files, where this computer has one. */
export const FILE_SERVICE = ['/usr/libexec/sftp-server', '/usr/lib/openssh/sftp-server', '/usr/lib/ssh/sftp-server', '/usr/libexec/openssh/sftp-server'].find((path) => existsSync(path));

/** The program ssh starts to ask, and its first words: a path, or for the ssh made for Windows, which hands it on so, a line that begins with a quotation mark and that the system takes apart. */
export function asWindowsReads(line: string): string[] {
  return line.startsWith('"') ? [...line.matchAll(/"([^"]*)"|(\S+)/g)].map(([, quoted, plain]) => quoted ?? plain ?? '') : [line];
}

const PROGRAM = `
const FILE_SERVICE = ${JSON.stringify(FILE_SERVICE ?? '')};
import { appendFileSync, existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { connect } from 'node:net';
const [, , world, ...argv] = process.argv;
const its = () => JSON.parse(readFileSync(world, 'utf8'));
const say = (text) => process.stderr.write(text + '\\n');
let config, shared, port, at = 0;
for (; at < argv.length && argv[at].startsWith('-'); at += 1) {
  if (argv[at] === '--') { at += 1; break; }
  if (argv[at] === '-F') config = argv[at += 1];
  else if (argv[at] === '-o') { const [name, value] = argv[at += 1].split('='); if (name === 'ControlPath') shared = value; }
  else if (argv[at] === '-W') port = argv[at += 1];
  else if (/^-[pliS]$/.test(argv[at])) at += 1;
}
const name = argv[at], command = argv.slice(at + 1).join(' ');
const reads = command === 'sh' || command.startsWith('powershell -NoLogo');
const blockOf = (path) => { try { return readFileSync(path, 'utf8').split(/\\n(?=Host )/).find((one) => one.startsWith('Host ' + name + '\\n')) ?? ''; } catch { return ''; } };
// By the settings it is given, else by those of the person that they take in.
const known = config === undefined ? '' : blockOf(config) + blockOf(/Include "?(.*?)"?\\n/.exec(readFileSync(config, 'utf8'))?.[1] ?? '');
const host = /HostName (\\S+)/.exec(known)?.[1] ?? name.replace(/^.*@/, '');
const of = () => its()[host] ?? { down: 'ssh: Could not resolve hostname ' + host + ': nodename nor servname provided, or not known' };
appendFileSync(world + '.log', JSON.stringify({ host, command: port !== undefined ? '-W ' + port : reads ? 'sh' : command }) + '\\n');
const ask = (prompt) => {
  const [program, ...words] = (${asWindowsReads.toString()})(process.env.SSH_ASKPASS);
  return spawnSync(program, [...words, prompt], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
};
const first = of();
if (first.down !== undefined) { say(first.down); process.exit(255); }
const print = 'SHA256:p2QmXc7Rk1vT9dLw4ZbNf8sYh3GjUe6AqKo5xMiVtBE';
if (!reads) {
  // Through the connection that is there, nothing is asked again.
  const through = /ControlPath "?(.*?)"?\\n/.exec(known)?.[1];
  if (first.password !== undefined && !(through !== undefined && existsSync(through))) {
    const { status, stdout } = process.env.SSH_ASKPASS === undefined ? { status: 1, stdout: '' } : ask('deploy@' + host + "'s password: ");
    if (status !== 0 || stdout.replace(/\\n$/, '') !== first.password) { say('deploy@' + host + ': Permission denied (publickey,password).'); process.exit(255); }
  }
  if (port !== undefined) {
    const to = first.ports?.[port.replace(/^.*:/, '')] ?? { says: 'channel 0: open failed: connect failed: Connection refused\\nstdio forwarding failed' };
    if (to.page !== undefined) {
      let asked = '';
      for await (const chunk of process.stdin) if ((asked += chunk).includes('\\r\\n\\r\\n')) break;
      const whole = Buffer.from(asked.startsWith('GET /favicon') ? '' : to.page);
      process.stdout.write('HTTP/1.1 ' + (whole.length === 0 ? '404 Not Found' : '200 OK') + '\\r\\ncontent-type: text/html; charset=utf-8\\r\\ncontent-length: ' + whole.length + '\\r\\nconnection: close\\r\\n\\r\\n');
      await new Promise((done) => process.stdout.write(whole, done));
      process.exit(0);
    }
    if (typeof to === 'object') { say(to.says); process.exit(255); }
    const its = connect(to);
    process.stdin.pipe(its);
    its.pipe(process.stdout);
    its.on('error', (error) => { say('channel 0: open failed: connect failed: ' + error.message); process.exit(255); });
    await new Promise((done) => its.once('close', done));
    process.exit(0);
  }
  if (first.real !== undefined && (command === 'sftp' || command.startsWith('exec /bin/sh '))) {
    const [program, ...args] = command === 'sftp' ? [FILE_SERVICE] : ['/bin/sh', '-c', command];
    const its = spawn(program, args, { stdio: 'inherit', env: { HOME: first.real, SHELL: '/bin/sh', PATH: process.env.PATH, SSH_CONNECTION: '192.0.2.1 50000 192.0.2.9 22' } });
    // When it goes away, what goes over its connection ends with it.
    setInterval(() => { const { down } = of(); if (down !== undefined) { say(down); its.kill('SIGKILL'); appendFileSync(world + '.log', JSON.stringify({ host, ended: command }) + '\\n'); process.exit(255); } }, 300);
    const { code } = await new Promise((done) => its.once('close', (code) => done({ code })));
    process.exit(code ?? 255);
  }
  const out = first.runs?.[command] ?? '';
  const code = /^exit (\\d+)\\n/.exec(out);
  process.stdout.write(code === null ? out : out.slice(code[0].length));
  process.exitCode = code === null ? 0 : Number(code[1]);
} else {
  say('debug1: Connection established.');
  if (first.through !== undefined) say('debug1: Executing proxy command: exec ssh -W ' + host + ' ' + first.through.host);
  say('debug1: Remote protocol version 2.0, remote software version ' + (first.windows === true ? 'OpenSSH_for_Windows_9.5' : 'OpenSSH_9.6'));
  say('debug1: Server host key: ssh-ed25519 ' + print);
  if (first.unknown === true) {
    const { status, stdout } = ask("The authenticity of host '" + host + "' can't be established.\\nED25519 key fingerprint is " + print + '.\\nAre you sure you want to continue connecting (yes/no/[fingerprint])? ');
    if (status !== 0 || stdout.trim() !== 'yes') { say('Host key verification failed.'); process.exit(255); }
    writeFileSync(world + '.partial', JSON.stringify({ ...its(), [host]: { ...of(), unknown: undefined } }));
    (await import('node:fs')).renameSync(world + '.partial', world);
  }
  for (const { at, word } of [{ at: first.through?.host, word: first.through?.password }, { at: host, word: first.password }]) {
    if (word === undefined) continue;
    let given;
    for (let n = 0; n < 3 && given !== word; n += 1) {
      const { status, stdout } = ask('deploy@' + at + "'s password: ");
      if (status !== 0) break;
      given = stdout.replace(/\\n$/, '');
      if (given !== word) say('Permission denied, please try again.');
    }
    if (given !== word) { say('deploy@' + at + ': Permission denied (publickey,password).'); process.exit(255); }
  }
  const by = first.password === undefined ? 'publickey' : 'password';
  if (first.older === true) say('debug1: Authentication succeeded (' + by + ').');
  say('Authenticated to ' + host + ' (' + (first.at === null ? 'via proxy' : '[' + (first.at ?? '192.0.2.9') + ']:22') + ')' + (first.older === true ? '' : ' using "' + by + '"') + '.');
  // The turn-about is told by the first words before anything is asked; here, by the shell that is not there.
  if ((command === 'sh') !== (first.windows === undefined)) { say(command === 'sh' ? "'sh' is not recognized as an internal or external command," : 'sh: 1: powershell: not found'); process.exit(command === 'sh' ? 1 : 127); }
  let had = '', mark, busy = 0, all = 0, sent = 0, looks = 0;
  const out = (lines) => process.stdout.write(lines.filter((one) => one !== undefined && one !== '').join('\\n') + '\\n');
  const look = (wanted) => {
    const now = of();
    if (now.down !== undefined) { say(now.down); process.exit(255); }
    const { cpu = 0.1, memory = 0.4, disk = 0.3, programs = { node: 5e8 } } = now;
    if (now.unread !== undefined) return out(['@' + mark + ' begin', '@' + mark + ' end']);
    all += 1000; busy += Math.round(cpu * 1000); sent += 1e6; looks += 1;
    const total = 16e6;
    out(['@' + mark + ' begin', 'cpu ' + busy + ' 0 0 ' + (all - busy) + ' 0 0 0 0', 'cpu0 0 0 0 0', 'cpu1 0 0 0 0', 'MemTotal: ' + total + ' kB', 'MemAvailable: ' + Math.round(total * (1 - memory)) + ' kB', 'up ' + (3628800 + looks) + ' 1',
      '  eth0: ' + sent * 3 + ' 1 0 0 0 0 0 0 ' + sent + ' 1 0 0 0 0 0 0', now.choked === true ? '' : '/dev/vda1 1000000 ' + Math.round(disk * 1e6) + ' ' + Math.round((1 - disk) * 1e6) + ' 1% /',
      ...(wanted.includes('p') ? [...Object.entries(programs).map(([one, bytes]) => 'ps ' + busy + '\\t' + Math.round(bytes / 4096) + '\\t' + one), 'page 4096'] : []),
      ...(wanted.includes('o') ? ['listens', ...(now.listens ?? ['0.0.0.0:22 sshd', '0.0.0.0:3000 node', '[::]:80 nginx', '127.0.0.1:3306', '10.0.4.1:9000 php-fpm']).map((one) => 'listen ' + one)] : []),
      ...(wanted.includes('s') ? ['services', now.services ?? 'Id=nginx.service\\nActiveState=active\\nSubState=running\\nNRestarts=0\\nActiveEnterTimestampMonotonic=1000000\\n\\nId=cron.service\\nActiveState=active\\nSubState=running', 'containers', now.containers ?? ''] : []), '@' + mark + ' end']);
  };
  process.stdin.setEncoding('utf8').on('data', (text) => {
    had += text;
    if (mark === undefined) {
      const begins = /@(\\w+) ready/.exec(had);
      const script = Math.max(had.lastIndexOf('\\nsccode_look\\n'), had.lastIndexOf('\\nsccodeBegin\\n'));
      if (begins === null || script === -1) return;
      mark = begins[1];
      had = had.slice(script + 13);
      const [os, version = ''] = (of().system ?? 'Debian 12').split(' ');
      out(['Welcome to ' + host, '@' + mark + ' here', ...(first.windows === undefined ? ['NAME="' + os + '"', 'VERSION_ID="' + version + '"'] : ['caption Microsoft ' + (of().system ?? 'Windows Server 2022') + ' Datacenter', 'shell cmd.exe']), of().unread === undefined ? '' : 'unread ' + of().unread, 'ip' + (first.own === null ? '' : ' 192.0.2.1 50000 ' + (first.own ?? '192.0.2.9') + ' 22'), '@' + mark + ' ready']);
    }
    const lines = had.split('\\n');
    had = lines.pop();
    for (const line of lines) setTimeout(() => look(line), of().slow ?? 0);
  });
  process.stdin.on('end', () => process.exit(0));
  // As ssh does, a moment after it has said that it is in.
  if (shared !== undefined) { setTimeout(() => { try { writeFileSync(shared, ''); } catch {} }, 5); process.on('exit', () => rmSync(shared, { force: true })); }
}
`;

/** What runs it. The app as its own Node takes a word for that in the environment, and the environment ssh gets has none of it. */
function node(folder: string): string {
  if (process.versions['electron'] === undefined) return process.execPath;
  if (process.platform === 'win32') return onPath(['node'], process.env) ?? process.execPath;
  const path = join(folder, 'node');
  writeFileSync(path, `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec '${process.execPath}' "$@"\n`, { mode: 0o700 });
  return path;
}

/** The program in a folder of its own, and the file that tells how its servers stand; `config`: the made-up person's ssh settings. */
export function madeUpSsh(servers: Readonly<Record<string, MadeUpServer>> = {}, config?: string) {
  const folder = mkdtempSync(join(tmpdir(), 'sccode-madeup-'));
  const home = join(folder, 'person');
  mkdirSync(join(home, '.ssh'), { recursive: true });
  const [program, world] = [join(folder, 'ssh.mjs'), join(folder, 'world.json')];
  writeFileSync(program, PROGRAM);
  if (config !== undefined) writeFileSync(join(home, '.ssh', 'config'), config);
  let now = servers;
  const write = (): void => {
    // Never half written: one of them may read it just now.
    writeFileSync(`${world}.next`, JSON.stringify(now));
    renameSync(`${world}.next`, world);
  };
  write();
  return {
    /** What stands for `ssh`, with what comes before its arguments. */
    ssh: { program: node(folder), first: [program, world] } as const,
    /** A person's own folder, with an empty `.ssh`. */
    home,
    /** What it was begun with, a line for each time; and what ended since its server went away (`ended`). */
    log: `${world}.log`,
    /** Some of them stand otherwise from now on. */
    set(changed: Readonly<Record<string, MadeUpServer>>): void {
      now = { ...now, ...changed };
      write();
    },
  };
}

/** Whether a program here may use this computer's own network: not where the test itself is shut in. */
export const networkHere = (): Promise<boolean> =>
  new Promise((done) => {
    const server = createServer((socket) => socket.end());
    const over = (is: boolean): void => (server.close(), done(is));
    server.once('error', () => done(false));
    server.listen(0, '127.0.0.1', () => {
      const socket = connect((server.address() as { port: number }).port, '127.0.0.1');
      socket.once('connect', () => (socket.destroy(), over(true))).once('error', () => over(false));
    });
  });
