import { spawn } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { connectService, servicePlace } from '@sccode/service/client';
import { afterAll, describe, expect, it } from 'vitest';

import { atLeast } from '../../../limits.ts';

interface Asked {
  readonly out: string;
  readonly platform?: string;
  readonly arch?: string;
  readonly programs?: Readonly<Record<string, string>>;
  readonly checks?: boolean;
  readonly maps?: string;
}
const { bundleHost } = (await import(new URL('./host.mjs', import.meta.url).href)) as { bundleHost: (asked: Asked) => Promise<{ readonly stamp: string; readonly files: readonly string[] }> };

const root = mkdtempSync(join(tmpdir(), 'sccode-host-'));
afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
let made = 0;
/** A small program of its own, with files beside it. */
const source = (files: Readonly<Record<string, string>>): string => {
  made += 1;
  const folder = join(root, `source${String(made)}`);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(folder, name, '..'), { recursive: true });
    writeFileSync(join(folder, name), text);
  }
  return folder;
};
const out = (): string => join(root, `out${String((made += 1))}`);
/** What a program says, all of it: its output may still be on its way when it has ended. */
const run = (file: string, env: NodeJS.ProcessEnv = {}): Promise<string> =>
  new Promise((done, failed) => {
    const child = spawn(process.execPath, [file], { env: { ...process.env, ...env } });
    let said = '';
    child.stdout.on('data', (piece) => (said += String(piece)));
    child.stderr.on('data', (piece) => (said += String(piece)));
    child.on('error', failed);
    child.on('close', (code, signal) => (code === 0 ? done(said) : failed(new Error(`the program ended (${signal ?? `exit code ${String(code)}`}) and said: ${said}`))));
  });

describe('the relay and the service, bundled', () => {
  it('a folder a source names is taken along whole, without programs; one that is not there is left out', async () => {
    const from = source({ 'main.ts': "import { existsSync, readFileSync } from 'node:fs';\nconst [there, gone] = [new URL('./data/', import.meta.url), new URL('./gone/', import.meta.url)];\nconsole.log(readFileSync(new URL('marks/a.svg', there), 'utf8'), existsSync(gone));\n", 'data/marks/a.svg': '<svg/>', 'data/a.test.ts': 'throw new Error();\n' });
    const folder = out();
    expect((await bundleHost({ out: folder, programs: { main: join(from, 'main.ts') } })).files).toEqual(['data/marks/a.svg', 'main.mjs']);
    expect(await run(join(folder, 'main.mjs'))).toBe('<svg/> false\n');
  });

  it('of a folder kept elsewhere and linked, the files are taken, not the way there; hidden ones are not', async () => {
    const kept = source({ 'marks/a.svg': '<svg/>', '.DS_Store': 'x', 'marks/.DS_Store': 'x' });
    const from = source({ 'main.ts': "console.log(new URL('./data/', import.meta.url).pathname.length > 0);\n" });
    symlinkSync(kept, join(from, 'data'), 'junction');
    const folder = out();
    expect((await bundleHost({ out: folder, programs: { main: join(from, 'main.ts') } })).files).toEqual(['data/marks/a.svg', 'main.mjs']);
    expect(lstatSync(join(folder, 'data')).isSymbolicLink()).toBe(false);
  });

  it('every file a bundle names by its own place is beside it, and it runs from any folder', async () => {
    const folder = out();
    const { stamp, files } = await bundleHost({ out: folder });
    // The programs, and what the sources read beside themselves: a new one appears here by itself.
    expect(files).toEqual(expect.arrayContaining(['relay.mjs', 'service.mjs', 'python-driver.py', 'sccode.mjs', 'seed.md', 'thread.mjs']));
    // The other agents a conversation can be brought in from, with their marks.
    expect(files).toEqual(expect.arrayContaining(['agents/agents.json', 'agents/marks/tree.svg']));
    // It says the version of the app's package to every service it asks something of.
    const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
    expect(readFileSync(join(folder, 'service.mjs'), 'utf8')).toContain(`sccode/v${version}`);
    for (const name of files.filter((file) => /^[^/]+\.mjs$/.test(file))) {
      const text = readFileSync(join(folder, name), 'utf8');
      for (const [, , wanted] of text.matchAll(/new URL\((["'`])(\.[^"'`]*)\1,\s*import\.meta\.url\)/g)) if (!wanted!.endsWith('/')) expect(existsSync(join(folder, wanted!)), `${name} names ${wanted!}`).toBe(true);
      expect(text).not.toContain('sccode-codestamp');
    }
    expect(readFileSync(join(folder, 'relay.mjs'), 'utf8')).toContain('./service.mjs');
    expect(readFileSync(join(folder, 'seed.md'), 'utf8')).toBe(readFileSync(new URL('../../../session/seed.md', import.meta.url), 'utf8'));

    // The service itself: started with an empty home, it says which code it runs, answers, and leaves when asked.
    const home = join(root, 'home');
    const { socket, lock } = servicePlace(home);
    const child = spawn(process.execPath, [join(folder, 'service.mjs')], { cwd: root, env: { ...process.env, SCCODE_HOME: home, SCREAM_CODE_HOME: join(root, 'none'), SCCODE_FAKE_MODEL: '1' }, stdio: 'ignore' });
    const gone = new Promise((done) => child.once('exit', done));
    for (const until = Date.now() + 10_000; !existsSync(lock) && Date.now() < until; ) await new Promise((done) => setTimeout(done, 50));
    const said: unknown[] = [];
    let link: Awaited<ReturnType<typeof connectService>> | undefined;
    for (const until = Date.now() + 10_000; link === undefined && Date.now() < until; ) link = await connectService(socket, (message) => said.push(message), () => undefined).catch(() => new Promise<undefined>((done) => setTimeout(() => done(undefined), 50)));
    link!.send({ service: 'hello' });
    link!.send({ id: 1, kind: 'sessions' });
    for (const until = Date.now() + 10_000; said.length < 2 && Date.now() < until; ) await new Promise((done) => setTimeout(done, 20));
    expect(said).toEqual(expect.arrayContaining([expect.objectContaining({ service: 'hello', stamp, running: 0 }), expect.objectContaining({ id: 1, ok: true })]));
    link!.send({ service: 'leave' });
    await gone;
    expect(existsSync(lock)).toBe(false);
  }, atLeast(40_000));

  it('what goes out has nothing that only checks need, no names of functions and no comments; its maps are elsewhere', async () => {
    const [folder, maps] = [out(), out()];
    const { files } = await bundleHost({ out: folder, checks: false, maps });
    const text = (name: string): string => readFileSync(join(folder, name), 'utf8');
    for (const name of files.filter((file) => /^[^/]+\.mjs$/.test(file))) expect(text(name), name).not.toMatch(/SCCODE_FAKE_MODEL|自检|fakeConnect|sourceMappingURL/);
    expect(text('python-driver.py')).not.toMatch(/^\s*#/m);
    expect(text('python-driver.py')).toContain('Uses one; its result as a dict');
    expect(text('sccode.mjs')).not.toContain('// ');
    expect(text('reader.js')).not.toContain('/**');
    expect(files.filter((name) => name.endsWith('.map'))).toEqual([]);
    expect(readdirSync(maps)).toEqual(expect.arrayContaining(['relay.mjs.map', 'service.mjs.map']));

    // A place in a log, read back with the maps.
    const { where } = (await import(new URL('./where.mjs', import.meta.url).href)) as { where: (log: string, maps: string) => string };
    const lines = text('service.mjs').split('\n');
    const line = lines.findIndex((one) => one.includes('there is no session'));
    const said = where(`Error: x\n    at a (file:///Applications/sccode.app/Contents/Resources/service/service.mjs:${String(line + 1)}:${String(lines[line]!.indexOf('there is no session') + 1)})`, maps);
    expect(said).toMatch(/\(session\/[\w/.]+\.ts:\d+:\d+\)/);
  }, atLeast(40_000));

  it('the same code has the same stamp; other code another', async () => {
    const folder = source({ 'one.ts': "export const said: string = 'one';\nconsole.log(said);", 'two.ts': "console.log('two');" });
    const one = { one: join(folder, 'one.ts') };
    const [first, again, other] = [await bundleHost({ out: out(), programs: one }), await bundleHost({ out: out(), programs: one }), await bundleHost({ out: out(), programs: { one: join(folder, 'two.ts') } })];
    expect(again.stamp).toBe(first.stamp);
    expect(other.stamp).not.toBe(first.stamp);
  });

  it('a worker is a bundle of its own, a file is copied, a package loaded when needed comes with what it depends on', async () => {
    const folder = source({
      'main.ts': [
        "import { readFileSync } from 'node:fs';",
        "import { createRequire } from 'node:module';",
        "import { Worker } from 'node:worker_threads';",
        'const require = createRequire(import.meta.url);',
        "const words: string = readFileSync(new URL('./words.txt', import.meta.url), 'utf8');",
        "const lib = require('outer') as { said: string };",
        "new Worker(new URL('./work/reader.ts', import.meta.url)).once('message', (read: string) => console.log(`${words} ${lib.said} ${read}`));",
      ].join('\n'),
      'words.txt': '字',
      'work/reader.ts': "import { parentPort } from 'node:worker_threads';\nparentPort!.postMessage('read' as string);",
      'node_modules/outer/package.json': '{ "name": "outer", "version": "1.0.0", "main": "lib/index.js", "dependencies": { "inner": "1.0.0" } }',
      'node_modules/outer/lib/index.js': "exports.said = require('inner');",
      'node_modules/outer/lib/index.js.map': '{}',
      'node_modules/outer/src/index.ts': '',
      'node_modules/inner/package.json': '{ "name": "inner", "version": "1.0.0" }',
      'node_modules/inner/index.js': "module.exports = 'from inside';",
    });
    const to = out();
    const { files } = await bundleHost({ out: to, programs: { main: join(folder, 'main.ts') } });
    expect(files).toEqual(['main.mjs', 'node_modules/inner/index.js', 'node_modules/inner/package.json', 'node_modules/outer/lib/index.js', 'node_modules/outer/package.json', 'reader.mjs', 'words.txt']);
    rmSync(folder, { recursive: true });
    expect((await run(join(to, 'main.mjs'))).trim()).toBe('字 from inside read');
  });

  it('a native package keeps the part for its target, its helper made a program; without that part nothing is packed', async () => {
    const native = { 'node_modules/term/package.json': '{ "name": "term", "version": "1.0.0" }', 'node_modules/term/index.js': '', 'node_modules/term/binding.gyp': '' };
    const folder = source({
      'main.ts': "import { createRequire } from 'node:module';\nconst require = createRequire(import.meta.url);\nrequire('term');",
      ...native,
      'node_modules/term/prebuilds/darwin-arm64/term.node': '',
      'node_modules/term/prebuilds/darwin-arm64/spawn-helper': '',
      'node_modules/term/prebuilds/win32-x64/term.node': '',
      'node_modules/term/prebuilds/win32-x64/term.pdb': '',
      'node_modules/term/deps/big.c': '',
    });
    const programs = { main: join(folder, 'main.ts') };
    const mac = out();
    expect((await bundleHost({ out: mac, programs, platform: 'darwin', arch: 'arm64' })).files.filter((file) => file.includes('/term/'))).toEqual(['node_modules/term/index.js', 'node_modules/term/package.json', 'node_modules/term/prebuilds/darwin-arm64/spawn-helper', 'node_modules/term/prebuilds/darwin-arm64/term.node']);
    if (process.platform !== 'win32') expect(readdirSync(join(mac, 'node_modules/term/prebuilds/darwin-arm64'), { withFileTypes: true }).length).toBe(2);
    expect((await bundleHost({ out: out(), programs, platform: 'win32', arch: 'x64' })).files.filter((file) => file.includes('prebuilds'))).toEqual(['node_modules/term/prebuilds/win32-x64/term.node']);
    await expect(bundleHost({ out: out(), programs, platform: 'linux', arch: 'x64' })).rejects.toThrow('no native part for linux-x64');
  });

  it('what finds a file in a way that cannot be packed stops the build and says where', async () => {
    const cases: readonly (readonly [string, RegExp])[] = [
      ["console.log(new URL('./missing.txt', import.meta.url));", /not there/],
      ["console.log(new URL('..', import.meta.url));", /a folder/],
      ['console.log(import.meta.dirname);', /by its place/],
      ["const name: string = './x.txt'; console.log(new URL(name, import.meta.url));", /by its place/],
    ];
    for (const [text, why] of cases) await expect(bundleHost({ out: out(), programs: { main: join(source({ 'main.ts': text }), 'main.ts') } })).rejects.toThrow(why);
    // Said in a comment, it is not a use of it.
    await bundleHost({ out: out(), programs: { main: join(source({ 'main.ts': '// found by import.meta.url elsewhere\nconsole.log(1);' }), 'main.ts') } });
  });
});
