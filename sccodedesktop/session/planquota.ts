/**
 * What is left of the ChatGPT plan, asked of the other agent on this computer that knows (`agents/agents.json`,
 * `limits`), which is signed in for itself: it reads its account and is let go again. Nothing of its keys is read here. Whose account it is comes along, for it
 * may be another one's.
 */

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { otherAgents } from './import/catalog.ts';

export interface PlanLimit {
  /** How long a stretch it is for, in minutes: 300 is five hours, 10080 a week. */
  readonly minutes: number;
  /** What is left of it, of a hundred. */
  readonly left: number;
  readonly resetsAt?: string;
}
export interface PlanQuota {
  readonly at: string;
  readonly plan?: string;
  readonly email?: string;
  readonly limits: readonly PlanLimit[];
  /** How many times a limit can be set back by the person. */
  readonly resets?: number;
}
/** `program`: who was asked, for a person to know what to look for. */
export type QuotaRead = { readonly program: string } & ({ readonly quota: PlanQuota } | { readonly none: 'no-program' | 'signed-out' | 'failed'; readonly detail?: string });
type Read = Omit<Extract<QuotaRead, { quota: unknown }>, 'program'> | Omit<Extract<QuotaRead, { none: unknown }>, 'program'>;

type Raw = Readonly<Record<string, unknown>>;
const object = (value: unknown): Raw | undefined => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Raw) : undefined);
const number = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);

/** The limits in what it answers; a stretch it does not say the length of is left out. */
export function quotaIn(account: unknown, limits: unknown, now: Date): PlanQuota {
  const its = object(object(account)?.['account']);
  const rates = object(object(limits)?.['rateLimits']);
  const stretch = (value: unknown): PlanLimit[] => {
    const one = object(value);
    const [minutes, used, resets] = [number(one?.['windowDurationMins']), number(one?.['usedPercent']), number(one?.['resetsAt'])];
    if (minutes === undefined || used === undefined) return [];
    return [{ minutes, left: Math.max(0, Math.min(100, Math.round(100 - used))), ...(resets === undefined ? {} : { resetsAt: new Date(resets * 1000).toISOString() }) }];
  };
  const own = object(rates?.['individualLimit']);
  const [ownLeft, ownResets] = [number(own?.['remainingPercent']), number(own?.['resetsAt'])];
  const stretches = [...stretch(rates?.['primary']), ...stretch(rates?.['secondary'])].toSorted((a, b) => a.minutes - b.minutes);
  // A seat of a company's has a limit of its own for the month, and no others.
  const month: PlanLimit[] = stretches.length > 0 || ownLeft === undefined ? [] : [{ minutes: 43_200, left: Math.max(0, Math.min(100, Math.round(ownLeft))), ...(ownResets === undefined ? {} : { resetsAt: new Date(ownResets * 1000).toISOString() }) }];
  const plan = rates?.['planType'] ?? its?.['planType'];
  const email = its?.['email'];
  const resets = number(object(object(limits)?.['rateLimitResetCredits'])?.['availableCount']);
  return { at: now.toISOString(), ...(typeof plan === 'string' ? { plan } : {}), ...(typeof email === 'string' ? { email } : {}), limits: [...stretches, ...month], ...(resets === undefined || resets <= 0 ? {} : { resets }) };
}

const WAIT_MS = 30_000;
/** Who is asked: its name, and what it is started with. */
interface Knows {
  readonly name: string;
  readonly ask: readonly [string, ...string[]];
  /** Where it is when it is not on the path: inside an application of its maker's. */
  readonly also?: readonly string[];
}
const whoKnows = (): Knows | undefined => otherAgents().flatMap(({ name, limits, inside }) => (limits === undefined ? [] : [{ name, ask: limits, also: (inside?.[process.platform] ?? []).flatMap((place) => [place, join(homedir(), place)]) }]))[0];

/** Asks the one on the path, then those kept inside an application: the first there is answers. */
export async function readQuota(env: Readonly<Record<string, string | undefined>>, now: () => Date = () => new Date(), knows: Knows | undefined = whoKnows(), waitMs = WAIT_MS): Promise<QuotaRead> {
  if (knows === undefined) return { program: '', none: 'no-program' };
  const { name: program, ask: [command, ...given], also = [] } = knows;
  for (const one of [command, ...also.filter((place) => existsSync(place))]) {
    const read = await askOne(one, given, env, now, waitMs);
    if (!('none' in read) || read.none !== 'no-program') return { program, ...read };
  }
  return { program, none: 'no-program' };
}

/** Starts it, asks both, and lets it go. */
function askOne(command: string, given: readonly string[], env: Readonly<Record<string, string | undefined>>, now: () => Date, waitMs: number): Promise<Read> {
  return new Promise((done) => {
    // On Windows it is a script beside the program, which only a shell starts; no word of a person's is in it.
    const child = spawn(command, given, { env: env as NodeJS.ProcessEnv, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, shell: process.platform === 'win32' && !command.includes('\\') });
    let over = false;
    const end = (read: Read): void => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      child.stdin.end();
      child.kill();
      done(read);
    };
    const timer = setTimeout(() => end({ none: 'failed', detail: 'it did not answer in time' }), waitMs);
    const say = (message: Raw): void => void child.stdin.write(`${JSON.stringify(message)}\n`);
    let account: unknown;
    const heard = (message: Raw): void => {
      const error = object(message['error']);
      if (error !== undefined && message['id'] !== undefined) return end({ none: 'failed', detail: typeof error['message'] === 'string' ? error['message'] : 'it refused' });
      if (message['id'] === 1) {
        say({ method: 'initialized' });
        say({ id: 2, method: 'account/read', params: {} });
      } else if (message['id'] === 2) {
        account = message['result'];
        // Signed in with a key, or not at all: there is no plan to read.
        if (object(object(account)?.['account'])?.['type'] !== 'chatgpt') return end({ none: 'signed-out' });
        say({ id: 3, method: 'account/rateLimits/read' });
      } else if (message['id'] === 3) end({ quota: quotaIn(account, message['result'], now()) });
    };
    let rest = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      const lines = (rest + chunk).split('\n');
      rest = lines.pop() ?? '';
      for (const line of lines) {
        try {
          const message = object(JSON.parse(line));
          if (message !== undefined) heard(message);
        } catch {
          // Not one of its messages.
        }
      }
    });
    child.stdin.on('error', () => undefined);
    child.once('error', (error: NodeJS.ErrnoException) => end(error.code === 'ENOENT' ? { none: 'no-program' } : { none: 'failed', detail: error.message }));
    child.once('close', (code) => end(process.platform === 'win32' && code === 1 ? { none: 'no-program' } : { none: 'failed', detail: 'it ended before it answered' }));
    say({ id: 1, method: 'initialize', params: { clientInfo: { name: 'sccode', title: 'sccode', version: '1' } } });
  });
}
