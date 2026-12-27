/** Godot: a project with the plugin in it as `facts` has it, the editor with its window, and what is in the scene's file. */

import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { presetOf } from '../presets.ts';
import { again, bring, calling, crashedSince, handsOn, listens, LINUX, MAC, madeSince, must, opened, pause, pictured, programsOf, ran, refusedSince, unpack, until, whoListens, WINDOWS, working, type Opened, type Stage, type Tried } from './kit.ts';

const PORTS = [8642, 9500];
const FILES: Readonly<Record<string, Readonly<Partial<Record<NodeJS.Platform, readonly [string, string]>>>>> = {
  '4.8': {
    darwin: ['Godot_v4.8-stable_macos.arm64.zip', 'dfeed8673bc0795672fd895cec7ec0b0a7fe11185b1bff75cfe9883af6f1868a'],
    linux: ['Godot_v4.8-stable_linux.x86_64.zip', 'df6cc1aa1dab73ae61bfe9607a4cbcd8e9d8312f1c2792bc7234c2c3bb3b8893'],
    win32: ['Godot_v4.8-stable_win64.exe.zip', 'a7e86c1dcbf8a1846f5f26c3d35a2bdd222459b5fc74c52f13f4422941e38001'],
  },
  '4.7': {
    darwin: ['Godot_v4.7-stable_macos.universal.zip', 'a6708c336f690e0dd8abd3d587d661707f4f33ed436946a3ec000d2fb497fd6c'],
    linux: ['Godot_v4.7-stable_linux.x86_64.zip', '0b1a6c54c2c619c12e169fe9241edda4b81080b519451cec2984bf0d2c6cb73c'],
    win32: ['Godot_v4.7-stable_win64.exe.zip', '02a5312236f4e0209c78bcb2f52135b1963e6b8888c873c9cee81459e60bcd71'],
  },
};

async function install(version: string, work: string, bin: string): Promise<string> {
  const [file, sha256] = FILES[version]![process.platform]!;
  const archive = join(work, file);
  await bring([`https://github.com/godotengine/godot/releases/download/${version}-stable/${file}`], sha256, archive);
  if (MAC) {
    unpack(archive, '/Applications');
    return '/Applications/Godot.app/Contents/MacOS/Godot';
  }
  if (WINDOWS) {
    const folder = join(process.env['ProgramFiles']!, 'Godot');
    unpack(archive, folder);
    // Beside the one with the window alone: it prints as well.
    return join(folder, file.replace('.exe.zip', '_console.exe'));
  }
  const into = join(work, 'godot');
  unpack(archive, into);
  copyFileSync(join(into, file.replace('.zip', '')), join(bin, 'godot'));
  chmodSync(join(bin, 'godot'), 0o755);
  return join(bin, 'godot');
}

/** Where the plugin's program keeps who may connect: names and rights only. */
const OWN = join(homedir(), MAC ? 'Library/Application Support/godot-ai' : WINDOWS ? 'AppData/Local/godot-ai' : '.config/godot-ai');
const kept = (): string =>
  existsSync(OWN)
    ? ['.', ...(readdirSync(OWN, { recursive: true }) as string[])].sort().slice(0, 40).map((name) => `${join(OWN, name).replace(homedir(), '~')} ${(statSync(join(OWN, name)).mode & 0o777).toString(8)}`).join('\n')
    : `${OWN.replace(homedir(), '~')} is not there`;

/** Many a Linux gives new folders to the group too, and the service keeps nothing in one that others can write in; some keep such folders elsewhere. */
async function first({ report, call, home, project, confinement, env }: Stage): Promise<void> {
  if (!LINUX) return;
  await until(async () => !(await listens(PORTS[0]!)), 30_000);
  await report.step('Where new folders are the group\'s too (umask 002), before the editor was ever open', async () => {
    rmSync(OWN, { recursive: true, force: true });
    const before = process.umask(0o002);
    try {
      const add = await call('add', { preset: 'godot' });
      report.saw('service.add', add.text, 3000);
      report.saw('Its folder', kept());
      report.holds('umask 002: it starts and has its tools', /answered in .* with \d+ tools/.test(add.text));
    } finally {
      process.umask(before);
      await call('remove', { name: 'godot' });
      rmSync(OWN, { recursive: true, force: true });
      await until(async () => !(await listens(PORTS[0]!)), 30_000);
    }
  });
  await report.step('Where such folders are elsewhere (XDG_DATA_HOME, XDG_CONFIG_HOME)', async () => {
    const [data, config] = [join(homedir(), 'elsewhere', 'data'), join(homedir(), 'elsewhere', 'config')];
    const there = handsOn({ home, project, confinement, env: { ...env, XDG_DATA_HOME: data, XDG_CONFIG_HOME: config, UV_PYTHON_PREFERENCE: 'only-managed' } });
    try {
      const add = await there.call('add', { preset: 'godot' });
      report.saw('service.add', add.text, 3000);
      const made = (folder: string): string[] => (existsSync(folder) ? readdirSync(folder) : []);
      report.saw('In them', `${join(data, 'uv')}: ${made(join(data, 'uv')).join(', ')}\n${join(config, 'godot-ai')}: ${made(join(config, 'godot-ai')).join(', ')}`);
      report.holds('elsewhere: it starts and has its tools', /answered in .* with \d+ tools/.test(add.text));
      report.holds('elsewhere: it keeps its things there, and none in the usual place', made(join(data, 'uv')).includes('python') && made(join(config, 'godot-ai')).length > 0 && !existsSync(OWN));
    } finally {
      await there.call('remove', { name: 'godot' });
      there.connections.close();
      await until(async () => !(await listens(PORTS[0]!)), 30_000);
    }
  });
}

const PROJECT = `config_version=5

[application]

config/name="Proof"
run/main_scene="res://main.tscn"
config/features=PackedStringArray("4.7", "GL Compatibility")

[editor_plugins]

enabled=PackedStringArray("res://addons/godot_ai/plugin.cfg")

[rendering]

renderer/rendering_method="gl_compatibility"
renderer/rendering_method.mobile="gl_compatibility"
`;

const SCENE = '[gd_scene format=3]\n\n[node name="Main" type="Node2D"]\n';

const on = (tool: string, args: object = {}): string => calling(`mcp.godot.${tool}`, args);

async function tries(stage: Stage, program: string): Promise<void> {
  const { report, project, env, call, connections, keep, work } = stage;
  const agent = working(stage, connections);
  const quiet = { GODOT_AI_DISABLE_TELEMETRY: 'true' };
  const scene = join(project, 'main.tscn');

  await report.step('A project with the plugin in it', async () => {
    const { facts } = presetOf('godot')!;
    const [from, sha256] = [/https:\S+godot-ai-v4-plugin\.zip/.exec(facts)![0], /sha256 ([0-9a-f]{64})/.exec(facts)![1]!];
    const archive = join(work, 'plugin.zip');
    await bring([from], sha256, archive);
    writeFileSync(join(project, 'project.godot'), PROJECT);
    writeFileSync(scene, SCENE);
    unpack(archive, project);
    // So that what is changed in it afterwards can be told from what was put there.
    must(['git', '-c', 'core.safecrlf=false', 'add', '--all'], { cwd: project });
    report.saw('The project', ran(['git', 'status', '--short'], { cwd: project }).text.replace(/(A {2}addons\/godot_ai\/.*\n)+/g, 'A  addons/godot_ai/…\n'));
    report.holds('addons/godot_ai is beside project.godot, with its plugin.cfg', existsSync(join(project, 'addons/godot_ai/plugin.cfg')));
    report.saw('plugin.cfg', readFileSync(join(project, 'addons/godot_ai/plugin.cfg'), 'utf8'));
  });

  if (MAC) ran(['defaults', 'write', 'org.godotengine.godot', 'ApplePersistenceIgnoreState', 'YES']);
  /** How the editor is opened, from as a person does to what a computer without a screen may need; `plain`: with nothing done beforehand. */
  const ways: readonly { readonly name: string; readonly args: readonly string[]; readonly env?: object; readonly import?: true; readonly plain?: true }[] = [
    { name: 'as-it-is', args: [], plain: true },
    { name: 'as-it-is-once-more', args: [], plain: true },
    { name: 'imported-first', args: [], import: true },
    ...(WINDOWS ? [{ name: 'angle', args: ['--rendering-driver', 'opengl3_angle'] }] : []),
    { name: 'headless-allowed', args: ['--headless'], env: { GODOT_AI_ALLOW_HEADLESS: '1' } },
  ];
  const open = (way: (typeof ways)[number], log = way.name): Opened => opened([program, '--editor', '--path', project, ...way.args], { ...env, ...quiet, ...way.env }, project, join(keep, `${log}.log`));
  const state = (): Promise<Awaited<ReturnType<typeof call>>> => call('test', { name: 'godot' });

  let one: Opened | undefined;
  let way: (typeof ways)[number] | undefined;
  await report.step('The editor opened, and asked by the service', async () => {
    const since = Date.now();
    for (const next of ways) {
      if (next.import === true) report.saw('--import', ran([program, '--headless', '--path', project, '--import'], { env: { ...env, ...quiet }, ms: 180_000 }).text);
      const now = open(next);
      const took = await until(() => now.gone() !== undefined || Promise.all(PORTS.map(listens)).then((all) => all.every(Boolean)), 120_000);
      const tested = now.gone() === undefined ? await again(state, 60_000, 5000) : { ok: false, text: '', took: 'not asked' };
      report.saw(`Opened ${next.name}`, `ports ${PORTS.join(' and ')}: ${took ?? 'not both within 120 s'}; ${now.gone() ?? 'open'}; answered: ${tested.took}; the screen: ${pictured(join(keep, `${next.name}.png`))}`);
      report.saw('service.test', tested.text);
      report.saw('Godot printed', now.printed(), 3000);
      if (tested.ok) {
        [one, way] = [now, next];
        break;
      }
      if (now.gone() !== undefined) {
        report.saw('What Windows noted of it', crashedSince(since), 3000);
        // Whether it is the plugin's doing: a project that was never opened either, without it.
        const bare = join(work, `without-the-plugin-${next.name}`);
        mkdirSync(bare);
        writeFileSync(join(bare, 'project.godot'), PROJECT.replace(/\[editor_plugins\]\n\nenabled=.*\n/, ''));
        writeFileSync(join(bare, 'main.tscn'), SCENE);
        const alone = opened([program, '--editor', '--path', bare, ...next.args], { ...env, ...quiet }, bare, join(keep, `${next.name}-without-the-plugin.log`));
        await until(() => alone.gone() !== undefined, 40_000);
        report.saw('The same without the plugin', `${alone.gone() ?? 'still open after 40 s'}\n${alone.printed()}`);
        await alone.close();
      }
      await now.close();
    }
    report.saw('Who listens', whoListens(PORTS));
    report.saw('What the plugin keeps', kept());
    report.saw('Made in the person\'s folder', madeSince(since));
    report.saw('Refused by the sandbox', refusedSince(since));
    report.saw('The programs of the service', programsOf(/godot-ai|godot_ai/));
    report.holds('opened as a person does, with nothing imported beforehand, the editor answers service.test', way?.plain === true);
    report.holds('service.test is answered by an editor with its window', way !== undefined && way.env === undefined);
  });
  if (one === undefined || way === undefined) return agent.close();
  const its = way;

  await report.step('Read, changed and read again in one session', async () => {
    const listed = await agent.run('sccode list mcp.godot');
    report.saw('sccode list mcp.godot', listed.text, 1500);
    const at = await again(() => agent.run(on('scene_open', { path: 'res://main.tscn' })), 90_000);
    report.saw(`Opened (${at.took})`, at.text);
    const before = await agent.run(on('scene_get_hierarchy'));
    report.saw('Read', before.text);
    report.saw('The programs of the service', programsOf(/godot-ai|godot_ai/));
    const changed = await agent.run(on('node_create', { type: 'Node2D', name: 'ProofNode' }));
    report.saw('Changed', changed.text);
    const after = await agent.run(on('scene_get_hierarchy'));
    report.saw('Read again', after.text);
    report.holds('a session reads, changes and sees the change', before.ok && !before.text.includes('ProofNode') && changed.ok && after.ok && after.text.includes('ProofNode'));
    const unsaved = readFileSync(scene, 'utf8');
    const saved = await agent.run(on('scene_save'));
    report.saw('Saved', saved.text);
    const file = readFileSync(scene, 'utf8');
    report.saw('main.tscn', file);
    report.holds('the change is in the file once the scene is saved, and not before', !unsaved.includes('ProofNode') && saved.ok && file.includes('ProofNode'));
    const picture = await agent.run(on('editor_screenshot', { source: 'viewport_2d' }));
    report.saw('A picture of the editor', `${picture.text}\n${picture.pictures.join('\n')}`);
    picture.pictures.forEach((path, i) => copyFileSync(path, join(keep, `by-godot-${String(i)}.png`)));
    report.holds('it gives a picture of its scene', picture.ok && picture.pictures.length > 0);
    const wrong = await agent.run(on('node_create', { type: 'NothingOfThatName' }));
    report.saw('A node of no kind there is', wrong.text);
    report.saw(`The screen: ${pictured(join(keep, 'editor.png'))}`, '');
    report.saw('Changed in the project', `${ran(['git', 'status', '--short'], { cwd: project }).text.split('\n').filter((one) => !one.startsWith('A ')).join('\n')}\n${ran(['git', 'diff', '--', 'project.godot'], { cwd: project }).text}`);
    report.holds('the plugin adds its autoload to project.godot', /^_mcp_game_helper=/m.test(readFileSync(join(project, 'project.godot'), 'utf8')));
  });

  await report.step('The editor closed, and opened again', async () => {
    const quit = await agent.run(on('editor_manage', { op: 'quit' }));
    report.saw('Asked to close', quit.text);
    report.saw('How it ended', (await until(() => one!.gone() !== undefined, 30_000)) ?? 'still open after 30 s');
    await one!.close();
    const closed = await agent.run(on('editor_state'));
    report.saw('Asked while it is closed', closed.text);
    report.holds('closed, the session is told that no editor is there', !closed.ok && /No active Godot session/.test(closed.text));
    report.saw('Who listens', whoListens(PORTS));
    one = open(its, 'opened-again');
    const back = await again(() => agent.run(on('editor_state')), 180_000, 5000);
    report.saw(`Asked once it is open again (${back.took})`, back.text);
    report.saw('Godot printed', one.printed());
    report.holds('opened again, the same session goes on with it', back.ok);
    const there = await agent.run(on('scene_get_hierarchy'));
    report.saw('Its scene', there.text);
  });
  await one.close();
  await agent.close();
  report.saw('What the plugin keeps', kept());

  await report.step('The service before the editor, and a second session after the first', async () => {
    // The server the last ones left ends by itself once nobody uses it.
    report.saw('The ports are free again', (await until(async () => !(await listens(PORTS[0]!)), 240_000, 2000)) ?? 'not within 240 s');
    const before = working(stage, connections);
    const early = await before.run(on('editor_state'));
    report.saw('Asked before the editor is open', early.text);
    report.saw('Who listens', whoListens(PORTS));
    const editor = open(its, 'after-the-service');
    try {
      const met = await again(() => before.run(on('editor_state')), 180_000, 5000);
      report.saw(`Asked with the editor open (${met.took})`, met.text);
      report.holds('an editor opened after the service is reached by it', met.ok);
      await before.close();
      await pause(3000);
      report.saw('Who listens with the session closed', whoListens(PORTS));
      const next = working(stage, connections);
      const then = await again(() => next.run(on('editor_state')), 180_000, 5000);
      report.saw(`Asked by a second session (${then.took})`, then.text);
      report.saw('Godot printed', editor.printed(), 3000);
      report.holds('a second session reaches the same editor', then.ok);
      await next.close();
    } finally {
      await editor.close();
    }
  });
}

export const godot: Tried = { versions: { newest: '4.8', oldest: '4.7' }, install, closed: /No active Godot session/, first, tries };
