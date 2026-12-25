/**
 * The window's end of the service, in its own process (Electron's utilityProcess).
 * It runs no session: it reaches the home's service — starting it when none runs, as a process of its own that
 * outlives the window — and carries messages unchanged between the window's ports and the socket. A service running
 * other code (an update, a change while developing) is asked to make way. When the socket closes this process leaves,
 * with a code of its own when the service did not mean to go; the main process starts it again, and it reconnects.
 * When sccode quits it tells the service that no window comes back, so one with nothing to do ends with it.
 */

import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { codeStamp, keepDebuggerShut, reachService, SERVICE_FELL, servicePlace, startApart, type ServiceLink } from '@sccode/service/client';

interface Port {
  on(event: 'message', listener: (event: { data: unknown }) => void): void;
  on(event: 'close', listener: () => void): void;
  postMessage(message: unknown): void;
  start(): void;
}
interface ParentPort {
  on(event: 'message', listener: (event: { data: unknown; ports: Port[] }) => void): void;
  postMessage(message: unknown): void;
}

keepDebuggerShut();

const parent = (process as unknown as { parentPort: ParentPort }).parentPort;
const home = process.env['SCCODE_HOME'] ?? join(homedir(), '.sccode');
const { socket, lock } = servicePlace(home);
/** How the service is started, as the main process says it (`src/main/platform/programs.ts`): a program and its arguments. */
const SERVICE = JSON.parse(process.env['SCCODE_SERVICE'] ?? 'null') ?? [process.execPath, fileURLToPath(new URL('../../../service/main.ts', import.meta.url))] as string[];

/** When the service this process started has ended; undefined when one ran already. */
let over: Promise<void> | undefined;
/** Starts the service: this program run as Node, on its own, so it lives on when the window closes. */
const start = (): void => void (over = startApart(home, SERVICE));

const faces = new Set<Port>();
/** Each window numbers its own requests; on the shared socket they get the relay's numbers, and answers go back. */
const asked = new Map<number, { readonly port: Port; readonly id: number }>();
let counter = 0;
let link: ServiceLink | undefined;
/** What windows said before the service was reached. */
const early: { port: Port; data: unknown }[] = [];
/** What the main process last said of the system's proxy: for a service reached only after it. */
let ways: unknown;
let hello: ((answer: { stamp?: string; running?: number }) => void) | undefined;

function fromService(message: unknown): void {
  const said = message as { id?: unknown; service?: unknown };
  if (said.service === 'hello') return hello?.(message as { stamp?: string; running?: number });
  if (said.service === 'leaving') return void (leaving = true);
  // It asks what the system's proxy is: the main process asks the system.
  if (said.service === 'ways') return parent.postMessage(message);
  if (typeof said.id === 'number') {
    const to = asked.get(said.id);
    if (to === undefined) return;
    asked.delete(said.id);
    to.port.postMessage({ ...(message as object), id: to.id });
    return;
  }
  for (const face of faces) face.postMessage(message);
}

function toService(port: Port, data: unknown): void {
  if (link === undefined) return void early.push({ port, data });
  // The service's own word a window may say: to stay with no face (the login setting), or not.
  if ((data as { service?: unknown }).service === 'stay') return link.send(data);
  const request = data as { id?: unknown };
  if (typeof request.id !== 'number') return;
  counter += 1;
  asked.set(counter, { port, id: request.id });
  link.send({ ...(data as object), id: counter });
}

/** The service said that it leaves: asked to, or told to by the system. */
let leaving = false;
/** How long the system may take to say how a service that fell has ended. */
const HOW_MS = 300;
/** The socket closed: this process leaves, and the main process starts it again. */
const lost = (): void => {
  if (leaving) process.exit(1);
  void Promise.race([over, new Promise((done) => setTimeout(done, HOW_MS))]).then(() => process.exit(SERVICE_FELL));
};

/** sccode quits: it has been said to the service, and this process ends once that is on its way. */
let quits = false;
/** The socket in use. What one that was given up still says, and that it closes, comes when it comes: maybe after the next one is asked for. */
let used: object | undefined;
function open(): Promise<ServiceLink> {
  const own = {};
  used = own;
  return reachService(socket, start, (message) => (used === own ? fromService(message) : undefined), () => (used === own ? lost() : quits ? process.exit(0) : undefined), { held: () => existsSync(lock) });
}

async function reach(): Promise<ServiceLink> {
  const reached = await open();
  // A service that does not say who it is within 3 s is treated as one running other code.
  const answer = await new Promise<{ stamp?: string; running?: number }>((resolve) => {
    hello = resolve;
    setTimeout(() => resolve({}), 3000);
    reached.send({ service: 'hello' });
  });
  hello = undefined;
  if (answer.stamp === codeStamp()) return reached;
  // Other code: idle, it leaves now and a new one starts; at work, it is used until its turns end, then leaves.
  // With no window left by then, and to stay, it starts the newer one itself: hence how.
  if ((answer.running ?? 0) > 0) {
    reached.send({ service: 'leave', next: SERVICE });
    return reached;
  }
  // Making way for one with newer code: its socket closing then is expected.
  used = undefined;
  reached.send({ service: 'leave' });
  // It is gone when its lock is: that is the last thing it removes.
  for (const until = Date.now() + 10_000; existsSync(lock) && Date.now() < until; ) await new Promise((resolve) => setTimeout(resolve, 100));
  const newer = await open();
  newer.send({ service: 'hello' });
  return newer;
}

/** How long that word may take to be on its way (ms). */
const LAST_MS = 300;
/** sccode quits: the last this process does. */
function goodbye(): void {
  if (link === undefined) process.exit(0);
  quits = true;
  used = undefined;
  link.leave({ service: 'gone' });
  setTimeout(() => process.exit(0), LAST_MS);
}

parent.on('message', (event) => {
  if ((event.data as { service?: unknown } | undefined)?.service === 'gone') return goodbye();
  if ((event.data as { service?: unknown } | undefined)?.service === 'ways') {
    ways = event.data;
    link?.send(ways);
  }
  for (const port of event.ports) {
    faces.add(port);
    port.on('message', (message) => toService(port, message.data));
    port.on('close', () => faces.delete(port));
    port.start();
  }
});

void reach().then(
  (reached) => {
    link = reached;
    if (ways !== undefined) link.send(ways);
    for (const { port, data } of early.splice(0)) toService(port, data);
  },
  () => process.exit(1),
);

process.on('SIGTERM', goodbye);
