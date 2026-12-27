/**
 * The service as a program: `node surfaces/service/main.ts [--stay]`, for the home in `SCCODE_HOME` (or `~/.sccode`).
 * Started by the window when none runs (it outlives the window), or by the login item with `--stay`. Its log is in the
 * home's `derived/`, a file a day, seven days kept; no session's words and no key are written there.
 */

import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { keepDebuggerShut } from '@sccode/session/place';
import { followSystem, personsEnvironment, useThisNetwork } from '@sccode/session';

import { keepAwake } from './awake.ts';
import { hearErrors, reasonOf } from './ending.ts';
import { withoutImage } from './image.ts';
import { dropOldLogs, logLine } from './log.ts';
import { AlreadyRunning, startService, type Service } from './service.ts';
import { dropOldCompiled, startApart } from './start.ts';

/** False in a build that goes out (`surfaces/desktop/scripts/host.mjs`): what only checks need is not in it. From the sources: true. */
declare const CHECKS: boolean;

keepDebuggerShut();
// Read by the runtime as it began: where it keeps what it compiled of this program (`start.ts`), and of no other.
delete process.env['NODE_COMPILE_CACHE'];
const home = process.env['SCCODE_HOME'] ?? join(homedir(), '.sccode');
mkdirSync(join(home, 'derived'), { recursive: true });
const log = (line: string): void => logLine(home, line);
// Its standard error is the log too, for what the runtime says at its end. What a library prints there may be anyone's words.
if (!process.stderr.isTTY) process.stderr.write = () => true;
/** The most a service that has a fault takes to end what it runs. */
const LEAVE_MS = 3000;
let service: Service | undefined;
hearErrors({
  log,
  leave: () => {
    const end = (): never => process.exit(1);
    setTimeout(end, LEAVE_MS);
    void (service?.fall() ?? Promise.resolve()).then(end, end);
  },
});
/** `SCCODE_FAKE_MODEL=1`: tried without a model service (`trying.ts`). */
const tried = (typeof CHECKS === 'undefined' || CHECKS) && process.env['SCCODE_FAKE_MODEL'] === '1' ? (await import('./trying.ts')).trying : undefined;
// From an AppImage: its own paths are not for what runs here (`image.ts`).
const image = process.env['APPIMAGE'] !== undefined;
const environment = withoutImage(process.env);
for (const name of Object.keys(process.env)) if (environment[name] === undefined) delete process.env[name];
Object.assign(process.env, environment);
// Model services and web pages through the proxy the environment names (the desktop tells Node itself; started some other
// way, this does), else the system's, as the window last said it; and with the certificates this computer trusts, read
// when one is first not known.
useThisNetwork({ said: log });
const network = followSystem({ kept: join(home, 'derived', 'proxy.json'), said: log });
// Read by now when it is first needed: their shell may take a second to start.
void personsEnvironment();
dropOldLogs(home);
dropOldCompiled(home);

/**
 * The person's own folder, where their instructions and skills for every agent are. `SCCODE_PERSON` names another; with
 * the fake model (tests, the self-test) none unless it does, so theirs is never read there.
 */
const user = process.env['SCCODE_PERSON'] ?? (tried === undefined ? homedir() : undefined);

try {
  const started = await startService({ home, stay: process.argv.includes('--stay'), host: { ...(user === undefined ? {} : { user }), face: 'window', ...tried }, awake: keepAwake, network, startNext: (command) => void startApart(home, [...command, '--stay'], process.env, image), log });
  service = started;
  log(`started (process ${String(process.pid)})`);
  const leave = (): void => void started.close();
  process.on('SIGTERM', leave);
  process.on('SIGINT', leave);
  await started.done;
  log('left');
  process.exit(0);
} catch (error) {
  log(error instanceof AlreadyRunning ? `not started: ${error.message}` : `failed: ${reasonOf(error)}`);
  process.exit(error instanceof AlreadyRunning ? 0 : 1);
}
