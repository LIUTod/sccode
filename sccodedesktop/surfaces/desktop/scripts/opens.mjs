// Opens an app as it goes out, with an empty home, and sees that its window reached its service: what goes out has no
// self-test in it, so this is what is known of it itself. The rest is the self-test's, on the same app made with it.
// node scripts/opens.mjs <the .app, the program, or the AppImage>

import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';

const packed = resolve(process.argv[2] ?? '');
if (!existsSync(packed)) throw new Error(`there is no app at ${packed}`);
const root = mkdtempSync(join(tmpdir(), 'sccode-opens-'));
const home = join(root, 'home');
const program = packed.endsWith('.app') ? join(packed, 'Contents/MacOS', basename(packed, '.app')) : packed;
// The self-test is asked for as well: an app that goes out does not know it, and opens as for anyone.
const env = { ...process.env, SCCODE_HOME: home, SCCODE_USER_DATA: join(root, 'userdata'), SCREAM_CODE_HOME: join(root, 'old'), SCCODE_SELFTEST: join(root, 'selftest'), SCCODE_FAKE_MODEL: '1' };
const child = spawn(program, process.env.SCCODE_SELFTEST_NO_SANDBOX === '1' ? ['--no-sandbox'] : [], { cwd: root, env, stdio: 'ignore' });
let gone = false;
child.on('exit', () => (gone = true));

const log = () => {
  const folder = join(home, 'derived');
  return existsSync(folder) ? readdirSync(folder).filter((name) => /^service-.*\.log$/.test(name)).map((name) => readFileSync(join(folder, name), 'utf8')).join('') : '';
};
const begun = Date.now();
while (!gone && !log().includes('a face connected') && Date.now() - begun < 60_000) await pause(200);
const reached = log().includes('a face connected');
const took = Date.now() - begun;
// Open for a moment longer: a window that fails right after is not one that opens.
await pause(3000);
const stayed = !gone;
// Its service outlives the window by design: it is asked to leave too.
let service;
try {
  service = JSON.parse(readFileSync(join(home, 'service.lock'), 'utf8')).pid;
} catch {
  // None, or it has left.
}
child.kill();
for (const until = Date.now() + 15_000; !gone && Date.now() < until; ) await pause(100);
const tested = existsSync(join(root, 'selftest'));
if (service !== undefined) {
  try {
    process.kill(service);
  } catch {
    // Gone already.
  }
}
await pause(1500);
rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
const wrong = [...(reached ? [] : ['its window did not reach its service']), ...(stayed ? [] : ['it closed by itself']), ...(tested ? ['it still has the self-test in it'] : [])];
console.log(wrong.length === 0 ? `it opens: the window reached the service in ${String(took)} ms` : `it does not open as it should: ${wrong.join('; ')}`);
process.exitCode = wrong.length === 0 ? 0 : 1;
