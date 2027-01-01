/** The `sccode` command: real commands and a real Python reaching the session's library over its channel. */

import { execFile, spawn } from 'node:child_process';
import { createServer, connect } from 'node:net';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import type { HandContext } from '@sccode/kernel';

import { atLeast } from '../limits.ts';
import { openLibrary, ownFolder, type Library } from './library.ts';
import type { Confinement } from './lock/confine.ts';
import { lockOf } from './lock/lock.ts';
import { placesFor, real, unlocked, writeVerdict } from './lock/places.ts';
import { findPython } from './findpython.ts';
import { pythonHand } from './python.ts';
import { defaultShell, shellHand } from './shell.ts';
import { posixShell, takeAway } from './testing.ts';

// Each command is a shell and a Node of its own, several of them in most tests.
vi.setConfig({ testTimeout: atLeast(20_000) });

const root = real(mkdtempSync(join(tmpdir(), 'sccode-library-test-')));
const project = join(root, 'project');
const home = join(root, 'home');
mkdirSync(project);
const asked: { parent: string; name: string; args: unknown }[] = [];
let library: Library;
const cli = fileURLToPath(new URL('./sccode.mjs', import.meta.url));
const pause = (ms: number) => new Promise((wait) => setTimeout(wait, ms));

beforeAll(async () => {
  library = await openLibrary(
    {
      list: () => [
        { name: 'web.search', description: 'Search the web.', parameters: { type: 'object', properties: { q: { type: 'string' } }, required: ['q'] } },
        { name: 'slow', description: 'Takes a moment.', parameters: { type: 'object' } },
      ],
      async call(parent, name, args, live) {
        asked.push({ parent, name, args });
        if (name === 'web.search') {
          live('searching… ');
          return { ok: true, text: `found ${String((args as { q?: string }).q)}` };
        }
        if (name === 'slow') {
          await new Promise((wait) => setTimeout(wait, 300));
          return { ok: true, text: 'slow done' };
        }
        if (name === 'echo') return { ok: true, text: (args as { text: string }).text };
        if (name === 'broken') return { ok: false, text: 'it did not work' };
        return `there is no entry named ${name}`;
      },
    },
    { place: join(home, 'run') },
  );
});
afterAll(async () => {
  await library.close();
  await takeAway([root]);
});

const confinement: Confinement = { kind: 'none', working: true, wrap: (argv) => [...argv] };
const lock = lockOf({ places: placesFor({ project, home }), confinement, mode: () => 'ask', ask: async () => false });
const context = (call: string): HandContext => ({ signal: new AbortController().signal, call, gate: () => {}, live: () => {} });
const shell = () => shellHand({ lock, project, files: join(root, 'files'), shell: posixShell, env: process.env, library });

/** What a shell, or a program that reads a line of arguments, could take for its own. */
const WRITTEN = 'a "quoted" word, 中文, 100% & more | <b> ^ \\ \'single\' $HOME `x`\nand a second line';

describe.skipIf(process.platform !== 'win32')('sccode, from the PowerShell Windows brings', () => {
  const free = lockOf({ places: placesFor({ project, home }), confinement, mode: () => 'trust', ask: async () => true });
  const powershell = () => shellHand({ lock: free, project, files: join(root, 'files'), shell: defaultShell('win32', process.env, () => false), env: process.env, library });
  const quoted = (text: string): string => `'${text.replaceAll("'", "''")}'`;
  const said = async (command: string, call: string) => {
    const { ok, text } = await powershell().run({ command }, context(call));
    return { ok, text: text?.replaceAll('\r\n', '\n') };
  };

  it('JSON arrives as it was written, in one line or in several', async () => {
    const given = { text: WRITTEN, more: [1, { 'a b': '"' }] };
    for (const [n, json] of [JSON.stringify(given), JSON.stringify(given, null, 2)].entries()) {
      asked.length = 0;
      expect(await said(`sccode call echo ${quoted(json)}`, `c7.${String(n)}`)).toEqual({ ok: true, text: WRITTEN });
      expect(asked).toEqual([{ parent: `c7.${String(n)}`, name: 'echo', args: given }]);
    }
  }, 60_000);

  it('so does what is piped to it; what it answers goes on to the next', async () => {
    expect(await said(`${quoted(JSON.stringify({ text: WRITTEN }))} | sccode call echo -`, 'c8.1')).toEqual({ ok: true, text: WRITTEN });
    expect(await said(`(sccode call echo ${quoted(JSON.stringify({ text: WRITTEN }))} --json | ConvertFrom-Json).text`, 'c8.2')).toEqual({ ok: true, text: WRITTEN });
  }, 60_000);

  it('one that fails ends the command so', async () => {
    expect(await said('sccode call broken', 'c9.1')).toEqual({ ok: false, text: 'it did not work\n(exit code 1)' });
    expect(await said('sccode call broken; "exit=$LASTEXITCODE"', 'c9.2')).toEqual({ ok: true, text: 'it did not work\nexit=1' });
  }, 60_000);
});

describe('sccode, from a command', () => {
  it('lists what there is, and calls one: the session hears which call it came from', async () => {
    const hand = shell();
    expect((await hand.run({ command: 'sccode list' }, context('c2.1'))).text).toBe("web.search {q}: Search the web.\nslow: Takes a moment.\n\nsccode list <one of these names> says how to call it; sccode call <name> '<json arguments>' calls it.");
    expect((await hand.run({ command: 'sccode list web' }, context('c2.2'))).text).toBe("sccode call web.search '{\"q\": …}'\n    Search the web.\n    q: string");
    asked.length = 0;
    const result = await hand.run({ command: `sccode call web.search '{"q":"cats"}' 2>/dev/null` }, context('c2.2'));
    expect(result).toEqual({ ok: true, text: 'found cats' });
    expect(asked).toEqual([{ parent: 'c2.2', name: 'web.search', args: { q: 'cats' } }]);
    // An argument that holds a path arrives as it was given.
    expect((await hand.run({ command: `sccode call web.search '{"q":"/etc/hosts:/tmp"}' 2>/dev/null; sccode call /tmp/none 2>&1; true` }, context('c2.3'))).text).toBe('found /etc/hosts:/tmp\nsccode: there is no entry named /tmp/none');
  });

  it('progress on stderr; arguments from stdin; the whole result as JSON', async () => {
    const hand = shell();
    expect((await hand.run({ command: `sccode call web.search '{"q":"x"}' 2>&1 >/dev/null` }, context('c3.1'))).text).toBe('searching… ');
    expect((await hand.run({ command: `echo '{"q":"dogs"}' | sccode call web.search - 2>/dev/null` }, context('c3.2'))).text).toBe('found dogs');
    expect((await hand.run({ command: `sccode call web.search '{"q":"j"}' --json 2>/dev/null` }, context('c3.3'))).text).toBe('{"ok":true,"text":"found j"}');
  });

  it('arguments that come in the environment are taken from there, as they were written', async () => {
    const env = { ...process.env, SCCODE_ARGV: ['call', 'echo', JSON.stringify({ text: WRITTEN }, null, 2)].join('\x1f') };
    const hand = shellHand({ lock, project, files: join(root, 'files'), shell: posixShell, env, library });
    expect(await hand.run({ command: 'sccode' }, context('c3.4'))).toEqual({ ok: true, text: WRITTEN });
  });

  it('exit codes: 0 done, 1 not done, 2 could not ask, with the reason', async () => {
    const hand = shell();
    expect((await hand.run({ command: 'sccode call broken; echo "exit=$?"' }, context('c4.1'))).text).toBe('it did not work\nexit=1');
    expect((await hand.run({ command: 'sccode call nothing 2>&1; echo "exit=$?"' }, context('c4.2'))).text).toBe('sccode: there is no entry named nothing\nexit=2');
    expect((await hand.run({ command: `sccode call web.search '{bad' 2>&1; echo "exit=$?"` }, context('c4.3'))).text).toMatch(/^sccode: the arguments are not valid JSON: .*\nexit=2$/);
    expect((await hand.run({ command: 'sccode 2>&1; echo "exit=$?"' }, context('c4.4'))).text).toMatch(/^sccode: usage: .*\nexit=2$/);
  });

  it('calls from one script in parallel are each answered', async () => {
    const hand = shell();
    const result = await hand.run({ command: 'sccode call slow & sccode call slow & sccode call slow; wait' }, context('c5.1'));
    expect(result.text).toBe('slow done\nslow done\nslow done');
  });

  it('without the token, or outside a session, nothing is asked', async () => {
    // Not spawnSync: the channel is served by this same process, which must stay free to answer.
    const run = (env: Record<string, string>) =>
      new Promise<[number | null, string]>((done) => {
        execFile(process.execPath, [cli, 'list'], { env, encoding: 'utf8' }, (error, _out, err) => done([error === null ? 0 : (error.code as number | null), err]));
      });
    expect(await run({ SCCODE_SOCKET: library.address, SCCODE_TOKEN: 'f'.repeat(48), SCCODE_CALL: 'c1.1' })).toEqual([2, 'sccode: the token is not this session\'s\n']);
    // A call's token speaks for that call only: a process left over from c1.1 cannot speak for c9.1.
    expect(await run({ SCCODE_SOCKET: library.address, SCCODE_TOKEN: library.tokenFor('c1.1'), SCCODE_CALL: 'c9.1' })).toEqual([2, 'sccode: the token is not this session\'s\n']);
    expect((await run({ SCCODE_SOCKET: library.address, SCCODE_TOKEN: library.tokenFor('c9.1'), SCCODE_CALL: 'c9.1' }))[0]).toBe(0);
    expect(await run({})).toEqual([2, 'sccode: this is not running inside an sccode session\n']);
  });

  it('the command goes first on PATH, under the name the environment already uses (Windows: Path)', () => {
    const bin = library.environment({}, 'c1.1')['PATH']!;
    const windows = library.environment({ Path: 'C:\\tools' }, 'c1.1');
    expect(Object.keys(windows).filter((key) => key.toUpperCase() === 'PATH')).toEqual(['Path']);
    expect(windows['Path']?.startsWith(bin)).toBe(true);
    expect(library.environment({}, 'c1.1')['PATH']).toBe(bin);
  });

  it('a command without the library has no sccode', async () => {
    const plain = shellHand({ lock, project, files: join(root, 'files'), shell: posixShell, env: { PATH: '/usr/bin:/bin' } });
    expect((await plain.run({ command: 'command -v sccode || echo none' }, context('c6.1'))).text).toBe('none');
  });
});

describe.skipIf(findPython(process.env) === undefined)('sccode, from Python', () => {
  it('each request says its own call', async () => {
    const hand = pythonHand({ lock, project, files: join(root, 'files'), env: process.env, library });
    try {
      asked.length = 0;
      const code = 'import shutil, subprocess\nsubprocess.run([shutil.which("sccode"), "call", "web.search", \'{"q":"py"}\'], capture_output=True, text=True).stdout.strip()';
      expect(await hand.run({ code }, context('c7.1'))).toEqual({ ok: true, text: "'found py'" });
      expect(await hand.run({ code }, context('c8.1'))).toEqual({ ok: true, text: "'found py'" });
      expect(asked.map((request) => request.parent)).toEqual(['c7.1', 'c8.1']);
      // And without a process.
      expect(await hand.run({ code: 'sccode.call("web.search", {"q": "in it"})["text"], [one["name"] for one in sccode.list("web")]' }, context('c9.1'))).toEqual({ ok: true, text: "('found in it', ['web.search'])" });
      expect(asked.at(-1)).toEqual({ parent: 'c9.1', name: 'web.search', args: { q: 'in it' } });
    } finally {
      hand.close();
    }
  });
});

describe.skipIf(findPython(process.env) === undefined)('sccode, imported in Python', () => {
  /** A Python in a project with these files in it. */
  const within = (name: string, files: Readonly<Record<string, string>>) => {
    const place = join(root, name);
    for (const [path, text] of Object.entries({ 'README.md': name, ...files })) {
      mkdirSync(dirname(join(place, path)), { recursive: true });
      writeFileSync(join(place, path), text);
    }
    const hand = pythonHand({ lock: lockOf({ places: placesFor({ project: place, home }), confinement, mode: () => 'ask', ask: async () => false }), project: place, files: join(root, 'files'), env: process.env, library });
    let calls = 0;
    return { hand, run: async (code: string) => await hand.run({ code }, context(`c${String((calls += 1))}.1`)) };
  };

  it('is the one that is there already, however it is imported, after Python began anew too', async () => {
    const { hand, run } = within('imports', {});
    try {
      const code = 'was = sccode\nimport sccode\nfrom sccode import call\nimport sccode as library\nsccode is was, library is was, call("web.search", {"q": "a"})["text"], sccode.call("web.search", {"q": "b"})["text"], [one["name"] for one in sccode.list("web")]';
      const given = { ok: true, text: "(True, True, 'found a', 'found b', ['web.search'])" };
      expect(await run(code)).toEqual(given);
      // Put away under that name or not, an import gives it.
      expect(await run('sccode = 1\nimport sccode\nsccode.call("web.search", {"q": "c"})["text"]')).toEqual({ ok: true, text: "'found c'" });
      expect((await run('import os\nos._exit(3)')).ok).toBe(false);
      expect(await run(code)).toEqual(given);
    } finally {
      hand.close();
    }
  });

  it('a module of that name in the project comes first, as in a script of its own; a plain folder of that name does not', async () => {
    const own = within('own-module', { 'sccode/__init__.py': 'here = "the project\'s"', 'sccode/part.py': 'deep = 1' });
    const plain = within('plain-folder', { 'sccode/part.py': 'deep = 2' });
    try {
      expect(await own.run('sccode.call("web.search", {"q": "a"})["text"]')).toEqual({ ok: true, text: "'found a'" });
      expect(await own.run('import sccode\nfrom sccode.part import deep\nsccode.here, deep')).toEqual({ ok: true, text: '("the project\'s", 1)' });
      expect(await plain.run('import sccode\nfrom sccode.part import deep\nsccode.call("web.search", {"q": "b"})["text"], deep')).toEqual({ ok: true, text: "('found b', 2)" });
    } finally {
      own.hand.close();
      plain.hand.close();
    }
  });
});

describe('closing', () => {
  it('removes the channel and the command, even with a connection that never says anything', async () => {
    const other = await openLibrary({ list: () => [], call: async () => 'no' }, { place: join(root, 'closing') });
    const folder = dirname(other.environment({}, 'c1.1')['PATH']!);
    expect(existsSync(join(folder, 'bin', 'sccode'))).toBe(true);
    const silent = connect(other.address);
    silent.on('error', () => {});
    await new Promise((done) => silent.once('connect', done));
    await other.close();
    expect(existsSync(folder)).toBe(false);
  });
});

/** Runs the `sccode` command with `env`, `input` on its stdin; its exit code, stdout and stderr, decoded whole. */
function runCli(args: string[], env: Record<string, string | undefined>, input?: string): Promise<{ code: number | null; out: string; err: string }> {
  return new Promise((done) => {
    const child = spawn(process.execPath, [cli, ...args], { env, stdio: ['pipe', 'pipe', 'pipe'] });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => out.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => err.push(chunk));
    child.on('close', (code) => done({ code, out: Buffer.concat(out).toString('utf8'), err: Buffer.concat(err).toString('utf8') }));
    // It may be over before it has read what it is given.
    child.stdin.on('error', () => {});
    child.stdin.end(input ?? '');
  });
}

describe('text that is not ASCII, in pieces', () => {
  it('a large Chinese payload goes there and back whole', async () => {
    const text = '中文字符'.repeat(60_000);
    const env = library.environment({ PATH: process.env['PATH'] }, 'c10.1');
    const { code, out, err } = await runCli(['call', 'echo', '-'], env, JSON.stringify({ text }));
    expect(err).toBe('');
    expect(code).toBe(0);
    expect(out).toBe(`${text}\n`);
    expect((asked.at(-1)?.args as { text: string }).text).toBe(text);
  });

  it('a character split across two pieces of a request arrives whole', async () => {
    const text = '漢字'.repeat(1000);
    const line = Buffer.from(`${JSON.stringify({ token: library.tokenFor('c11.1'), parent: 'c11.1', name: 'echo', args: { text } })}\n`);
    const cut = line.indexOf(Buffer.from('漢')) + 1;
    const socket = connect(library.address);
    const answer: Buffer[] = [];
    socket.on('data', (chunk: Buffer) => answer.push(chunk));
    const closed = new Promise((done) => socket.on('close', done));
    await new Promise((done) => socket.once('connect', done));
    socket.write(line.subarray(0, cut));
    await pause(100);
    socket.write(line.subarray(cut));
    await closed;
    expect((asked.at(-1)?.args as { text: string }).text).toBe(text);
    expect(JSON.parse(Buffer.concat(answer).toString('utf8'))).toEqual({ result: { ok: true, text } });
  });

  it('a character split across two pieces of an answer arrives whole', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sc-'));
    const address = process.platform === 'win32' ? `\\\\.\\pipe\\sccode-test-${String(process.pid)}` : join(dir, 's');
    const text = '漢字'.repeat(1000);
    const server = createServer((socket) => {
      socket.once('data', async () => {
        const live = Buffer.from(`${JSON.stringify({ live: '進度' })}\n`);
        const result = Buffer.from(`${JSON.stringify({ result: { ok: true, text } })}\n`);
        const all = Buffer.concat([live, result]);
        const first = live.indexOf(Buffer.from('度')) + 1;
        const second = live.length + result.indexOf(Buffer.from('字')) + 2;
        socket.write(all.subarray(0, first));
        await pause(50);
        socket.write(all.subarray(first, second));
        await pause(50);
        socket.end(all.subarray(second));
      });
    });
    await new Promise<void>((done) => server.listen(address, done));
    try {
      expect(await runCli(['call', 'x'], { SCCODE_SOCKET: address, SCCODE_TOKEN: 't', SCCODE_CALL: 'c1.1' })).toEqual({ code: 0, out: `${text}\n`, err: '進度' });
    } finally {
      await new Promise((done) => server.close(done));
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('where the command and the channel are', () => {
  it('where confined code cannot write: the command in the home, a wall even for what the person let through; the channel there or in this user\'s own folder', () => {
    const places = placesFor({ project, home });
    const bin = library.environment({}, 'c1.1')['PATH']!;
    expect(writeVerdict(join(bin, 'git'), places)).toBe('wall');
    expect(writeVerdict(join(bin, 'sccode'), places)).toBe('wall');
    expect(writeVerdict(join(bin, 'git'), unlocked(places))).toBe('wall');
    if (process.platform !== 'win32') expect(['wall', 'outside']).toContain(writeVerdict(library.address, places));
  });

  it.skipIf(process.platform === 'win32')('its folder is this user\'s alone', () => {
    const folder = dirname(library.environment({}, 'c1.1')['PATH']!);
    expect(statSync(folder).mode & 0o777).toBe(0o700);
    expect(statSync(join(folder, 'bin')).mode & 0o022).toBe(0);
  });

  it('a place too deep for a socket\'s path: the channel goes to this user\'s own folder, and works', async () => {
    if (process.platform === 'win32' || ownFolder() === undefined) return;
    const deep = await openLibrary({ list: () => [{ name: 'here', description: 'It is here.', parameters: { type: 'object' } }], call: async () => 'no' }, { place: join(root, 'a'.repeat(60), 'b'.repeat(60)) });
    try {
      const places = placesFor({ project, home: join(root, 'a'.repeat(60)) });
      expect(writeVerdict(join(deep.environment({}, 'c1.1')['PATH']!, 'git'), places)).toBe('wall');
      expect(real(deep.address).startsWith(real(ownFolder()!))).toBe(true);
      expect(writeVerdict(deep.address, places)).toBe('outside');
      expect((await runCli(['list'], deep.environment({}, 'c1.1'))).out).toBe("here: It is here.\n\nsccode list <one of these names> says how to call it; sccode call <name> '<json arguments>' calls it.\n");
    } finally {
      await deep.close();
    }
    expect(existsSync(dirname(deep.address))).toBe(false);
  });

  it('without a place, this user\'s own folder: the lock never makes it writable', async () => {
    if (process.platform === 'win32' || ownFolder() === undefined) return;
    const plain = await openLibrary({ list: () => [], call: async () => 'no' });
    try {
      const places = placesFor({ project, home });
      const bin = plain.environment({}, 'c1.1')['PATH']!;
      expect(real(bin).startsWith(real(ownFolder()!))).toBe(true);
      expect(writeVerdict(join(bin, 'git'), places)).toBe('outside');
      expect(writeVerdict(plain.address, places)).toBe('outside');
    } finally {
      await plain.close();
    }
  });

  it('this user\'s own folder, by system', () => {
    expect(ownFolder('darwin', '/var/folders/ab/xyz/T', {})).toBe('/var/folders/ab/xyz');
    const none = (): string => '';
    expect(ownFolder('darwin', '/tmp', {}, none)).toBeUndefined();
    expect(ownFolder('darwin', '/tmp/somewhere/T', {}, none)).toBeUndefined();
    // TMPDIR set to a folder of another kind: the one the system gives this user.
    expect(ownFolder('darwin', '/tmp/a/very/long/folder', {}, () => '/var/folders/ab/xyz/T/')).toBe('/var/folders/ab/xyz');
    expect(ownFolder('linux', '/tmp', { XDG_RUNTIME_DIR: '/run/user/1000' })).toBe('/run/user/1000');
    expect(ownFolder('linux', '/tmp', {})).toBeUndefined();
    expect(ownFolder('win32', 'C:\\Users\\a\\AppData\\Local\\Temp', {})).toBeUndefined();
  });

  it('what a library that ended without closing left behind is cleared; what a running one has is not', async () => {
    const place = join(root, 'left');
    mkdirSync(place, { recursive: true });
    const gone = await new Promise<number>((done) => {
      const child = spawn(process.execPath, ['-e', '0']);
      child.on('exit', () => done(child.pid!));
    });
    mkdirSync(join(place, `sccode-${String(gone)}-AbCdEf`, 'bin'), { recursive: true });
    writeFileSync(join(place, `sccode-${String(gone)}-AbCdEf`, 'bin', 'sccode'), '');
    mkdirSync(join(place, `sccode-${String(process.ppid)}-GhIjKl`));
    mkdirSync(join(place, 'other'));
    const opened = await openLibrary({ list: () => [], call: async () => 'no' }, { place });
    try {
      const own = dirname(opened.environment({}, 'c1.1')['PATH']!);
      expect(readdirSync(place).sort()).toEqual([own.slice(place.length + 1), 'other', `sccode-${String(process.ppid)}-GhIjKl`].sort());
    } finally {
      await opened.close();
    }
  });

  // On Windows a file that a program has open does not go (the command, while it runs); here, one in a folder nothing may be taken from.
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('what cannot be cleared keeps no library from opening, nor from closing', async () => {
    const place = join(root, 'stays');
    const gone = await new Promise<number>((done) => {
      const child = spawn(process.execPath, ['-e', '0']);
      child.on('exit', () => done(child.pid!));
    });
    const left = join(place, `sccode-${String(gone)}-AbCdEf`, 'bin');
    mkdirSync(left, { recursive: true });
    writeFileSync(join(left, 'sccode'), '');
    chmodSync(left, 0o555);
    const opened = await openLibrary({ list: () => [], call: async () => 'no' }, { place }).catch((error: Error) => error.message);
    chmodSync(left, 0o755);
    if (typeof opened === 'string') throw new Error(opened);
    const bin = opened.environment({}, 'c1.1')['PATH']!;
    chmodSync(bin, 0o555);
    try {
      expect(await Promise.race([opened.close().then(() => 'closed'), new Promise((done) => setTimeout(done, 2000, 'still closing'))])).toBe('closed');
    } finally {
      chmodSync(bin, 0o755);
    }
  });
});
