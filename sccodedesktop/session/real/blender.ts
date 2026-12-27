/** Blender: the add-on brought and installed as `facts` has it, Blender behind the scenes and with its window, and the tools that start it themselves. */

import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, readdirSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { presetOf } from '../presets.ts';
import { again, bring, calling, inTheEnd, listens, LINUX, MAC, madeSince, opened, pause, pictured, programsOf, ran, refusedSince, unpack, until, whoListens, WINDOWS, working, type Opened, type Ran, type Stage, type Tried } from './kit.ts';

const PORT = 9876;
const MIRRORS = ['https://download.blender.org/release', 'https://mirrors.dotsrc.org/blender/release', 'https://mirror.clarkson.edu/blender/release'];
const FILES: Readonly<Record<string, Readonly<Partial<Record<NodeJS.Platform, readonly [string, string]>>>>> = {
  '5.3.1': {
    darwin: ['blender-5.3.1-macos-arm64.dmg', '06033f8b57a87dc29cd93ad0046cb9b8aabfdcc7f03414bf31d652670da7288f'],
    linux: ['blender-5.3.1-linux-x64.tar.xz', '32949925325bb85ee4273ea4c05841aa7abad81c5549c1543409f6824bc182fe'],
    win32: ['blender-5.3.1-windows-x64.zip', '7545c1e6e505297e8ba63d2cd6939daeba6c90c91946a8f6b7ef741e334b8005'],
  },
  '5.1.2': {
    darwin: ['blender-5.1.2-macos-arm64.dmg', 'f104ffee2ba6aee32328e5c203b7e4608d8a1745f7bbcf2766f3b9777e8fbe17'],
    linux: ['blender-5.1.2-linux-x64.tar.xz', 'aaccb355f50183979b698bcce7467103a76261b5fa59f4972295842662a285fb'],
    win32: ['blender-5.1.2-windows-x64.zip', '345bedea7b0acf7cc9666423d8553f9129622aea34ded65c23e8cb70f83f14ff'],
  },
};

/** OpenGL drawn by the processor, for a Windows without a graphics card: beside Blender, only for it. */
const MESA = ['https://github.com/pal1000/mesa-dist-win/releases/download/26.3.3/mesa3d-26.3.3-release-msvc.7z', '13e1eac06eae95235d9fc539479e76249aae620073db2a9f3724c25a4d92f48c'] as const;

async function install(version: string, work: string, bin: string): Promise<string> {
  const [file, sha256] = FILES[version]![process.platform]!;
  const [archive, line] = [join(work, file), version.split('.').slice(0, 2).join('.')];
  await bring(MIRRORS.map((at) => `${at}/Blender${line}/${file}`), sha256, archive);
  if (MAC) {
    unpack(archive, '/Applications');
    return '/Applications/Blender.app/Contents/MacOS/Blender';
  }
  if (WINDOWS) {
    const folder = join(process.env['ProgramFiles']!, 'Blender Foundation');
    unpack(archive, folder);
    renameSync(join(folder, file.replace('.zip', '')), join(folder, `Blender ${line}`));
    return join(folder, `Blender ${line}`, 'blender.exe');
  }
  const folder = join(homedir(), '.local', 'blender');
  unpack(archive, folder);
  symlinkSync(join(folder, file.replace('.tar.xz', ''), 'blender'), join(bin, 'blender'));
  return join(bin, 'blender');
}

const summary = calling('mcp.blender.get_objects_summary');
const python = (code: string, tool = 'execute_blender_code', more: object = {}): string => calling(`mcp.blender.${tool}`, { ...more, code });
/** By its data alone, so that it goes the same way with a window and without one. */
const ADD = 'import bpy\nmesh = bpy.data.meshes.new("Proof")\nmesh.from_pydata([(0, 0, 0), (2, 0, 0), (0, 2, 0), (0, 0, 2)], [], [(0, 1, 2), (0, 1, 3), (0, 2, 3), (1, 2, 3)])\nthing = bpy.data.objects.new("ProofObject", mesh)\nbpy.context.scene.collection.objects.link(thing)\nresult = {"added": thing.name, "version": bpy.app.version_string, "background": bpy.app.background}';

async function tries(stage: Stage, program: string): Promise<void> {
  const { report, project, env, call, connections, keep, work } = stage;
  const agent = working(stage, connections);
  // As it is written in any shell; Windows takes / too.
  const its = `"${program.replaceAll('\\', '/')}"`;
  const file = join(project, 'scene.blend').replaceAll('\\', '/');
  const logs = (name: string): string => join(keep, `${name}.log`);
  const open = (name: string, args: readonly string[], more = {}): Opened => opened([program, ...args], { ...env, ...more }, project, logs(name));
  /** Waits for the add-on to listen; what Blender printed when it does not. */
  const listening = async (name: string, one: Opened, ms: number): Promise<boolean> => {
    const took = await until(async () => one.gone() !== undefined || (await listens(PORT)), ms);
    const well = one.gone() === undefined && took !== undefined;
    report.saw(`Port ${String(PORT)}`, well ? `after ${took}\n${whoListens([PORT])}` : `nothing listens (${one.gone() ?? `still open after ${String(ms / 1000)} s`}); its window: ${pictured(join(keep, `${name}.png`))}`);
    report.saw('Blender printed', one.printed());
    return well;
  };

  await report.step('The add-on, brought and built in the sandbox, installed by Blender', async () => {
    const pinned = /@([0-9a-f]{40})#/.exec(presetOf('blender')!.settings.args!.join(' '))![1]!;
    const brought = await agent.run('git -c advice.detachedHead=false clone --quiet --depth 1 --branch v1.0.3 https://projects.blender.org/lab/blender_mcp source && git -C source rev-parse HEAD');
    report.saw('Brought', brought.text);
    report.holds('the tag v1.0.3 is the commit the service is started from', brought.ok && brought.text.includes(pinned));
    const built = await agent.run(`mkdir -p built && ${its} --command extension build --source-dir source/addon/blender_mcp_addon --output-dir built && ls -l built`);
    report.saw('Built', built.text);
    report.holds('extension build gives a zip', built.ok && readdirSync(join(project, 'built')).some((one) => one.endsWith('.zip')));
    const put = `${its} --command extension install-file --repo user_default --enable built/*.zip`;
    const since = Date.now();
    const inside = await agent.run(put);
    report.saw(`Installed from inside the sandbox: ${inside.ok ? 'yes' : 'no'}`, inside.text);
    report.saw('Refused by the sandbox', refusedSince(since));
    if (WINDOWS) report.holds('extension install-file installs and enables it', inside.ok);
    else {
      const outside = await agent.run(put, { unconfined: true });
      report.saw('Installed outside the sandbox', outside.text);
      report.holds('extension install-file installs and enables it', outside.ok);
    }
    report.saw('Made in the person\'s folder', madeSince(since));
    const listed = ran([program, '--command', 'extension', 'list'], { env });
    report.saw('extension list', listed.text);
    report.holds('extension list has mcp', /\bmcp \[installed\]/.test(listed.text));
    const saved = ran([program, '--background', '--python-expr', `import bpy; bpy.ops.wm.save_as_mainfile(filepath="${file}")`], { env });
    report.saw('A file to work in', saved.text, 800);
    report.holds('a file to work in', existsSync(file));
  });

  await report.step('Behind the scenes, with online access not allowed', async () => {
    const { ok, text } = ran([program, '--background', file, '--command', 'blender_mcp'], { env, ms: 60_000 });
    report.saw('Blender printed', text);
    report.holds('it does not listen, and says that online access is what is missing', !ok && /online/i.test(text));
  });

  /** Read, changed and read again in one session; then closed, asked, and opened anew under the same session. */
  const throughout = async (name: string, args: readonly string[], more: object, window: boolean): Promise<void> => {
    let one = open(name, args, more);
    try {
      report.holds(`${name}: the add-on listens`, await listening(name, one, 120_000));
      const tested = await call('test', { name: 'blender' });
      report.saw('service.test', tested.text);
      report.holds(`${name}: service.test is answered by Blender`, tested.ok && /get_objects_summary.*was answered/.test(tested.text));
      const listed = await agent.run('sccode list mcp.blender');
      report.saw('sccode list mcp.blender', listed.text, 1500);
      const before = await again(() => agent.run(summary), 90_000);
      report.saw(`Read (${before.took})`, before.text);
      report.saw('The programs of the service', programsOf(/blender-mcp/));
      const changed = await agent.run(python(ADD));
      report.saw('Changed', changed.text);
      const after = await agent.run(summary);
      report.saw('Read again', after.text);
      report.holds(`${name}: a session reads, changes and sees the change`, before.ok && !before.text.includes('ProofObject') && changed.ok && after.ok && after.text.includes('ProofObject'));
      const picture = await agent.run(calling('mcp.blender.get_screenshot_of_window_as_image'));
      report.saw('A picture of its window', `${picture.text}\n${picture.pictures.join('\n')}`);
      picture.pictures.forEach((path, i) => copyFileSync(path, join(keep, `${name}-by-blender-${String(i)}.png`)));
      if (window) report.holds(`${name}: it gives a picture of its window`, picture.ok);
      const wrong = await agent.run(python('import bpy\nresult = bpy.data.objects["nothing of that name"].name'));
      report.saw('An error in the code it is given', wrong.text);
      report.saw(`The screen: ${pictured(join(keep, `${name}.png`))}`, '');
      await one.close();
      const closed = await agent.run(summary);
      report.saw('Asked while it is closed', closed.text);
      report.holds(`${name}: closed, the session is told that Blender is not there`, !closed.ok && /9876/.test(closed.text));
      one = open(`${name}-again`, args, more);
      report.holds(`${name}: opened again, it listens`, await listening(`${name}-again`, one, 120_000));
      const back = await again(() => agent.run(summary), 60_000);
      report.saw(`Asked once it is open again (${back.took})`, back.text, 800);
      report.holds(`${name}: opened again, the same session goes on with it`, back.ok && !back.text.includes('ProofObject'));
    } finally {
      await one.close();
    }
  };

  await report.step('Behind the scenes', () => throughout('background', ['--background', '--online-mode', file, '--command', 'blender_mcp'], {}, false));

  const size = ['--window-geometry', '0', '0', '1280', '800'];
  let drawn: object = {};
  if (WINDOWS) {
    await report.step('Whether a window opens on this Windows', async () => {
      const one = open('window-as-it-is', ['--online-mode', ...size, file]);
      const well = await listening('window-as-it-is', one, 60_000);
      await one.close();
      if (well) return;
      const archive = join(work, 'mesa.7z');
      await bring([MESA[0]], MESA[1], archive);
      unpack(archive, join(work, 'mesa'));
      for (const name of ['opengl32.dll', 'libgallium_wgl.dll']) copyFileSync(join(work, 'mesa', 'x64', name), join(program, '..', name));
      drawn = { GALLIUM_DRIVER: 'llvmpipe' };
      report.saw('Drawn by the processor from here on', JSON.stringify(drawn));
    });
    if (Object.keys(drawn).length > 0) size.push('--gpu-backend', 'opengl');
  }
  if (MAC) ran(['defaults', 'write', 'org.blenderfoundation.blender', 'ApplePersistenceIgnoreState', 'YES']);
  await report.step('With its window', () => throughout('window', ['--online-mode', ...size, file], drawn, true));

  await report.step('Online access allowed while the window is open', async () => {
    const allow = join(work, 'allow.py');
    // Allowed after 10 s, and the add-on's own button pressed 30 s later.
    writeFileSync(allow, 'import bpy\n\ndef allow():\n    bpy.context.preferences.system.use_online_access = True\n    print("online access is allowed from here on", flush=True)\n    bpy.app.timers.register(press, first_interval=30)\n\ndef press():\n    print("pressed:", bpy.ops.blmcp.server_start(), flush=True)\n\nbpy.app.timers.register(allow, first_interval=10)\n');
    const one = open('allowed-later', [...size, file, '--python', allow], drawn);
    try {
      const allowed = await until(() => one.gone() !== undefined || one.printed().includes('allowed from here on'), 90_000);
      const before = await until(() => listens(PORT), 25_000);
      const pressed = await until(() => one.gone() !== undefined || one.printed().includes('pressed:'), 60_000);
      const after = await until(() => listens(PORT), 15_000);
      report.saw('What came of it', `allowed: ${allowed ?? 'never'}; listens by itself: ${before ?? 'not within 25 s'}; pressed: ${pressed ?? 'never'}; listens then: ${after ?? 'not within 15 s'}`);
      report.saw('Blender printed', one.printed());
      report.holds('allowed while Blender is open, the add-on does not listen by itself', one.gone() === undefined && allowed !== undefined && before === undefined);
      report.holds('and does once its button is pressed', pressed !== undefined && after !== undefined);
    } finally {
      await one.close();
    }
  });

  await report.step('Online access allowed in the preferences, once and for all', async () => {
    const kept = ran([program, '--background', '--python-expr', 'import bpy; bpy.context.preferences.system.use_online_access = True; bpy.ops.wm.save_userpref()'], { env });
    report.saw('Kept', kept.text, 800);
    const one = open('allowed', [...size, file], drawn);
    try {
      report.holds('opened plainly, the add-on listens', await listening('allowed', one, 120_000));
      const tested = await call('test', { name: 'blender' });
      report.holds('and service.test is answered', tested.ok);
    } finally {
      await one.close();
    }
  });

  /**
   * The service gives the Blender it starts its own stdin. On Windows a program that looks at such a pipe waits for as
   * long as another reads from it. If that is what keeps it, it goes on as soon as the service is sent anything, and
   * it does not start either under a program that is no service.
   */
  const waitsForStdin = async (): Promise<void> => {
    const look = calling('mcp.blender.get_blendfile_summary_datablocks_for_cli', { blend_file: file });
    const other = calling('mcp.blender.search_manual_docs', { query: 'cube', max_results: 1 });
    const both = await agent.run(`began=$(date +%s); (${look} > looked.txt 2>&1; echo "answered after $(($(date +%s) - began)) s" > when.txt) & sleep 20; ls when.txt; ${other} > other.txt 2>&1; echo "the other after $(($(date +%s) - began)) s"; wait; cat when.txt; head -c 400 looked.txt`);
    report.saw('Asked, and the service sent another call after 20 s', both.text);
    if (!both.ok) report.saw('What it said in the end', await inTheEnd(both, 90_000, /^answered after/m));
    const script = join(work, 'stdin.py');
    writeFileSync(script, `import os, subprocess, sys, threading, time
threading.Thread(target=sys.stdin.buffer.readline, daemon=True).start()
time.sleep(1)
for name, stdin in (("a stdin of its own", subprocess.DEVNULL), ("the stdin that is being read", None)):
    began = time.time()
    try:
        how = "exit code " + str(subprocess.run([sys.argv[1], "--background", "--version"], stdin=stdin, capture_output=True, timeout=40).returncode)
    except subprocess.TimeoutExpired:
        how = "not over"
    print(name + ": " + how + " after " + str(round(time.time() - began, 1)) + " s", flush=True)
os._exit(0)
`);
    const child = spawn('uv', ['run', '--no-project', 'python', script, program], { cwd: work, env: env as NodeJS.ProcessEnv, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    let printed = '';
    let over = false;
    for (const from of [child.stdout, child.stderr]) from.on('data', (chunk: Buffer) => (printed += chunk.toString('utf8')));
    child.on('error', (error) => ([printed, over] = [printed + error.message, true]));
    child.on('exit', () => (over = true));
    await until(() => over, 120_000);
    if (!over) ran(['taskkill', '/PID', String(child.pid), '/T', '/F']);
    report.saw('Blender started by a program whose stdin is read, with', printed);
  };

  await report.step('The tools that start Blender themselves', async () => {
    const look = calling('mcp.blender.get_blendfile_summary_datablocks_for_cli', { blend_file: file });
    const run = python('import bpy\nresult = {"objects": len(bpy.data.objects), "version": bpy.app.version_string}', 'execute_blender_code_for_cli', { blend_file: file });
    const since = Date.now();
    let looked: Ran = await agent.run(look);
    report.saw(`With ${LINUX ? 'blender' : 'no blender'} on the PATH`, looked.text);
    if (!LINUX) {
      report.holds('without BLENDER_PATH it says so', !looked.ok && /BLENDER_PATH/.test(looked.text));
      const changed = await call('change', { name: 'blender', env: { BLENDER_PATH: program } });
      report.saw('service.change', changed.text, 800);
      await pause(1000);
      looked = await again(() => agent.run(look), 90_000);
      report.saw('With BLENDER_PATH', looked.text);
    }
    report.holds('a file is looked into with Blender closed', looked.ok && looked.text.includes('datablock_counts'));
    if (WINDOWS && !looked.ok) {
      report.saw('Its programs', programsOf(/blender-mcp|blender\.exe/));
      report.saw('What it said in the end', await inTheEnd(looked, 60_000));
      await waitsForStdin();
    }
    const done = await agent.run(run);
    report.saw('Code run in it', done.text);
    report.holds('code is run in a file with Blender closed', done.ok && done.text.includes('version'));
    if (!done.ok) report.saw('What it said in the end', await inTheEnd(done, 60_000));
    const itself = await agent.run(`${its} --background "${file}" --python-expr 'import bpy; print("objects:", len(bpy.data.objects))'`);
    report.saw('The same by its own command line', itself.text, 800);
    report.holds('its own command line does the same from a command', itself.ok && /objects: \d/.test(itself.text));
    report.saw('Refused by the sandbox', refusedSince(since));
  });
  await agent.close();
}

export const blender: Tried = { versions: { newest: '5.3.1', oldest: '5.1.2' }, install, closed: /Cannot connect to Blender at localhost:9876/, tries };
