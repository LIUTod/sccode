// The app to look at and try: the real window over the example home (example.mjs) and a model that answers from a
// script. Nothing of the person's is read, and no tokens are spent.
// node preview.mjs <folder> build, make the example there once for each version of the code, open the window
// node preview.mjs <folder> --first build, open the window as someone sees it who has just installed it: empty
// folders each time, no model, no project
// The look the person chose (settings, backgrounds) goes on from version to version. Opened again while it runs, the
// window that runs comes to the front.
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { example, folders } from './example.mjs';

const here = dirname(fileURLToPath(import.meta.url));
if (process.argv[2] === undefined) throw new Error('node preview.mjs <folder>');
const kept = resolve(process.argv[2]);
mkdirSync(kept, { recursive: true });
const running = join(kept, 'running.json');
const open = (root) => spawn(createRequire(import.meta.url)('electron'), ['.'], { cwd: here, env: { ...process.env, ...folders(root).env }, stdio: 'inherit' });

if (process.argv[3] === '--first') {
  if (spawnSync(process.execPath, [join(here, 'build.mjs')], { stdio: 'inherit' }).status !== 0) process.exit(1);
  const root = join(kept, 'first');
  rmSync(root, { recursive: true, force: true });
  const { home, data, old, env } = folders(root);
  for (const folder of [home, data, old]) mkdirSync(folder, { recursive: true });
  const { SCCODE_HOME, SCCODE_USER_DATA, SCREAM_CODE_HOME } = env;
  const window = spawn(createRequire(import.meta.url)('electron'), ['.'], { cwd: here, env: { ...process.env, SCCODE_HOME, SCCODE_USER_DATA, SCREAM_CODE_HOME }, stdio: 'inherit' });
  process.exit((await new Promise((done) => window.on('exit', done))) ?? 0);
}

const alive = (() => {
  try {
    const { pid, root } = JSON.parse(readFileSync(running, 'utf8'));
    process.kill(pid, 0);
    return root;
  } catch {
    return undefined;
  }
})();
if (alive !== undefined) {
  await new Promise((done) => open(alive).on('exit', done));
  process.exit(0);
}

if (spawnSync(process.execPath, [join(here, 'build.mjs')], { stdio: 'inherit' }).status !== 0) process.exit(1);
const version = spawnSync('git', ['-C', here, 'rev-parse', '--short=12', 'HEAD'], { encoding: 'utf8' }).stdout.trim() || 'now';
const root = join(kept, `example-${version}`);
const others = readdirSync(kept).filter((name) => /^example-/.test(name) && join(kept, name) !== root);
if (!existsSync(join(root, 'made'))) {
  rmSync(root, { recursive: true, force: true });
  await example(root);
  // The look goes on from the last one; what was done in it does not, its example is another.
  const last = existsSync(join(kept, 'last')) ? join(kept, readFileSync(join(kept, 'last'), 'utf8'), 'userdata') : undefined;
  if (last !== undefined) for (const name of ['prefs.json', 'backgrounds']) if (existsSync(join(last, name))) cpSync(join(last, name), join(root, 'userdata', name), { recursive: true });
  writeFileSync(join(root, 'made'), '');
}
writeFileSync(join(kept, 'last'), `example-${version}`);
// Older examples go, unless a service still runs over one.
for (const name of others) if (!existsSync(join(kept, name, 'home', 'service.lock'))) rmSync(join(kept, name), { recursive: true, force: true });

const window = open(root);
writeFileSync(running, JSON.stringify({ pid: window.pid, root }));
const code = await new Promise((done) => window.on('exit', done));
rmSync(running, { force: true });
// What an example keeps open (a small server to sign in to) ends with this.
process.exit(code ?? 0);
