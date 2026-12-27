/**
 * The presets (`presets.ts`) against the real programs, on a computer lent for it (`desktop-presets.yml`): what is said
 * with nothing installed, with the program closed, and with it open; a session that reads, changes and reads again; and
 * whether what `facts` says is so. The programs go to their usual places and are opened there, so it runs nowhere else.
 *
 *   node session/real/main.ts <blender|godot> [newest|oldest]
 */

import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, statSync, symlinkSync } from 'node:fs';
import { homedir, release, tmpdir, version } from 'node:os';
import { join } from 'node:path';

import { findConfinement, type Environment } from '@sccode/hands';
import { openHome } from '@sccode/home/store';

import { presetOf } from '../presets.ts';
import { blender } from './blender.ts';
import { godot } from './godot.ts';
import { bring, handsOn, LINUX, MAC, madeSince, must, openReport, pause, programsOf, ran, refusedSince, unpack, WINDOWS, withPath, type Parts, type Stage, type Tried } from './kit.ts';

const TRIED: Readonly<Record<string, Tried>> = { blender, godot };

const UV = '0.14.0';
const UV_FILES: Readonly<Partial<Record<NodeJS.Platform, readonly [string, string]>>> = {
  darwin: ['uv-aarch64-apple-darwin.tar.gz', '9f29a3f22aff771cb5695eb5e3f77e359177e6d09ea0278b0aa3928ec6b63fb1'],
  linux: ['uv-x86_64-unknown-linux-gnu.tar.gz', '5ef099434875a9c9178db4c6d058b829f9b0619aaf9258ee38dec848acc216b9'],
  win32: ['uv-x86_64-pc-windows-msvc.zip', '4599e5fcab7f4eb1c1524c2ead0a95f825971b5d32015cdc22477193b4b7e27f'],
};
/** uv in the folder its own installer puts it in. */
async function bringUv(work: string, bin: string): Promise<void> {
  const [file, sha256] = UV_FILES[process.platform]!;
  const archive = join(work, file);
  await bring([`https://github.com/astral-sh/uv/releases/download/${UV}/${file}`], sha256, archive);
  const into = join(work, 'uv');
  unpack(archive, into);
  for (const name of WINDOWS ? ['uv.exe', 'uvx.exe'] : ['uv', 'uvx']) {
    copyFileSync(join(into, WINDOWS ? name : join(file.replace('.tar.gz', ''), name)), join(bin, name));
    chmodSync(join(bin, name), 0o755);
  }
}

const mode = (path: string): string => {
  try {
    const found = statSync(path);
    return `${path} ${(found.mode & 0o777).toString(8)} of ${String(found.uid)}`;
  } catch {
    return `${path} is not there`;
  }
};

async function main(): Promise<boolean> {
  const [name = '', line = 'newest'] = process.argv.slice(2);
  const [tried, preset] = [TRIED[name], presetOf(name)];
  if (tried === undefined || preset === undefined || (line !== 'newest' && line !== 'oldest')) throw new Error('usage: node session/real/main.ts <blender|godot> [newest|oldest]');
  if (process.env['GITHUB_ACTIONS'] !== 'true') throw new Error('It installs programs on this computer and opens them: only where the workflow runs it.');

  const report = openReport();
  const work = realpathSync.native(mkdtempSync(join(process.env['RUNNER_TEMP'] ?? tmpdir(), 'presets-')));
  const keep = process.env['PRESETS_KEEP'] ?? join(work, 'keep');
  const [project, bin, empty] = [join(work, 'project'), join(homedir(), '.local', 'bin'), join(work, 'empty')];
  for (const folder of [keep, project, bin, empty]) mkdirSync(folder, { recursive: true });
  // What every system has is no part of what is missing: what shuts commands in on Linux, and what a Python program is started with.
  for (const one of WINDOWS ? [] : ['dirname', 'realpath', ...(LINUX ? ['bwrap'] : [])]) symlinkSync(must(['which', one]).trim(), join(empty, one));
  must(['git', 'init', '--quiet', project]);
  const confinement = findConfinement();
  const own: Environment = { ...process.env };
  const env = withPath(own, [bin]);
  const parts: Parts = { home: openHome(join(work, '.sccode'), ''), project, confinement, env };
  /** The hands on another computer, as it were: with this environment. */
  const elsewhere = (its: Environment): ReturnType<typeof handsOn> => handsOn({ ...parts, env: its });

  await report.step(`This computer, for ${name} ${tried.versions[line]}`, async () => {
    const programs = [['node', '--version'], ['git', '--version'], [WINDOWS ? 'python' : 'python3', '--version'], ['uv', '--version']].map((argv) => `${argv[0]!}: ${ran(argv).text.trim()}`);
    const folders = WINDOWS ? [] : [homedir(), ...['.config', '.local', '.local/share', '.cache'].map((one) => join(homedir(), one)), tmpdir(), ...(own['XDG_RUNTIME_DIR'] === undefined ? [] : [own['XDG_RUNTIME_DIR']])].map(mode);
    report.saw('System', `${version()} ${release()} ${process.arch}`);
    report.saw('Programs', programs.join('\n'));
    report.saw('Folders', [...folders, `umask ${process.umask().toString(8)}`].join('\n'));
    report.saw('Variables', ['HOME', 'USERPROFILE', 'SHELL', 'TMPDIR', 'XDG_CONFIG_HOME', 'XDG_RUNTIME_DIR', 'DISPLAY', 'LANG'].map((one) => `${one}=${own[one] ?? ''}`).join('\n'));
    if (WINDOWS) report.saw('How it writes the names of these', Object.keys(own).filter((one) => /^(?:programfiles|appdata|localappdata|path)$/i.test(one)).join('\n'));
    report.saw('Sandbox', `${confinement.kind}${confinement.why === undefined ? '' : `: ${confinement.why}`}`);
    report.holds(WINDOWS ? 'there is no sandbox on Windows' : 'commands are shut in', confinement.working !== WINDOWS);
  });

  await report.step('Nothing installed', async () => {
    const { call } = elsewhere(withPath(own, [empty], true));
    const list = await call('list', { name });
    report.saw('service.list', list.text, 4000);
    for (const need of [...preset.needs.map((one) => `${one.name} not found`), `${preset.program.name} not seen`]) report.holds(`service.list says: ${need}`, list.text.includes(need));
    const add = await call('add', { preset: name });
    report.saw('service.add', add.text, 4000);
    report.holds('service.add says that uv is what is missing', !add.ok && /\buvx?\b/.test(add.text.split('Of this preset')[0]!));
    await call('remove', { name });
  });

  await report.step(`uv ${UV}, and nothing else on the PATH`, async () => {
    await bringUv(work, bin);
    const since = Date.now();
    const { call } = elsewhere(withPath(own, [bin, empty], true));
    const add = await call('add', { preset: name });
    report.saw('service.add', add.text, 4000);
    report.saw('Made in the person\'s folder', madeSince(since));
    report.saw('Refused by the sandbox', refusedSince(since));
    const words = add.text.split('Of this preset')[0]!;
    // Python is brought by uv itself; git is needed only by what is fetched with it.
    if (preset.needs.some((one) => one.command === 'git')) report.holds('service.add says that git is what is missing', !add.ok && /\bgit\b/i.test(words));
    else report.holds('it starts with uv alone', /answered in .* with \d+ tools/.test(words));
    await call('remove', { name });
  });

  let program: string | undefined;
  await report.step(`${preset.program.name} ${tried.versions[line]} in its usual place`, async () => {
    program = await tried.install(tried.versions[line], work, bin);
    report.saw('It says', ran([program, '--version'], { env }).text, 600);
    const { text } = await elsewhere(env).call('list', { name });
    const seen = text.split('\n').find((one) => one.startsWith('On this computer')) ?? '';
    report.saw('service.list', seen);
    report.holds(`service.list sees ${preset.program.name}`, seen.includes(`${preset.program.name} at `));
  });

  const { call, connections } = handsOn(parts);
  const stage: Stage = { ...parts, report, connections, call, work, keep };
  if (tried.first !== undefined) await tried.first(stage);

  await report.step(`Connected while ${preset.program.name} is closed`, async () => {
    const since = Date.now();
    const add = await call('add', { preset: name });
    report.saw('service.add', add.text, 4000);
    report.saw('Made in the person\'s folder', madeSince(since));
    report.saw('Refused by the sandbox', refusedSince(since));
    report.holds('it starts and has its tools', /answered in .* with \d+ tools/.test(add.text));
    report.holds('and says that the program is not there to answer', !add.ok && tried.closed.test(add.text));
  });

  if (program !== undefined) await tried.tries(stage, program);
  connections.close();
  await report.step('What is left once all of it is closed', async () => {
    await pause(5000);
    report.saw('Programs of the service', programsOf(/blender-mcp|godot-ai|godot_ai/));
    report.saw('In the temporary folder', readdirSync(tmpdir()).filter((one) => one.startsWith('sccode-')).join('\n'));
  });
  return report.end();
}

if (!LINUX && !MAC && !WINDOWS) throw new Error(`not tried on ${process.platform}`);
main().then(
  (well) => process.exit(well ? 0 : 1),
  (error: unknown) => {
    process.stderr.write(`${(error as Error).message}\n`);
    process.exit(2);
  },
);
