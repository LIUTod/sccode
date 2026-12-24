/**
 * Errors nobody caught, and why the service ends. Unheard, Node ends the process for either
 * kind, and every session, terminal and background command with it.
 *
 * - A promise that failed with no one waiting for it: written down, and the service goes on. That piece of work has
 * unwound already; the others have nothing to do with it, and ending would take them all away.
 * - The system refusing something no one listened for (a pipe closed, a program not started): the same.
 * - A fault in the code: written down, and the service leaves. A step cut off in the middle may have left what the
 * sessions share half changed; what they said is in their records, and the next service goes on from those.
 */

/** Words of the engine's own about names in the code; what else an error says may be a person's words, or a key. */
const OWN = [
  /^Cannot (?:read|set) properties of (?:undefined|null)(?: \((?:reading|setting) '[\w$#]{1,60}'\))?$/,
  /^(?:\([a-z ]{1,30}\)|[\w$]{1,60})(?:\.[\w$#]{1,60}){0,6} is not (?:a function|a constructor|iterable|defined)$/,
  /^(?:Maximum call stack size exceeded|Invalid array length|Invalid string length|Assignment to constant variable\.)$/,
];
const FRAMES = 12;

/** What an error is, for the log: its kind, what the system or the engine says, and where in the code. Never words it was given. */
export function reasonOf(error: unknown, deep = 0): string {
  if (!(error instanceof Error)) return `${error === null ? 'null' : error === undefined ? 'nothing' : `a${typeof error === 'object' ? 'n' : ''} ${typeof error}`} was thrown, not an error`;
  const { code, syscall, cause } = error as { code?: unknown; syscall?: unknown; cause?: unknown };
  const message = String(error.message);
  const coded = typeof code === 'string' && /^[A-Z][A-Z0-9_]{1,50}$/.test(code) ? code : undefined;
  const name = /^[A-Z][A-Za-z]{1,40}$/.test(error.name) ? error.name : 'Error';
  const words =
    message === '' ? '' : (coded !== undefined && typeof syscall === 'string') || (code === undefined && OWN.some((form) => form.test(message))) ? `: ${message}` : `${coded === undefined ? '' : ` ${coded}`} (${String(message.length)} characters of its own, not written here)`;
  const stack = typeof error.stack === 'string' ? error.stack : '';
  const at = stack.indexOf(message);
  const frames = stack
    .slice(at < 0 ? 0 : at + message.length)
    .split('\n')
    .filter((line) => /^\s+at \S/.test(line))
    .slice(0, deep === 0 ? FRAMES : 3);
  const below = [cause, ...(error instanceof AggregateError ? error.errors.slice(0, 3) : [])].filter((one) => one instanceof Error);
  return [`${name}${words}`, ...frames, ...(deep > 2 ? [] : below.map((one) => `caused by ${reasonOf(one, deep + 1)}`))].join('\n');
}

const refused = (error: unknown): boolean => error instanceof Error && typeof (error as { syscall?: unknown }).syscall === 'string';

interface Ears {
  readonly log: (line: string) => void;
  /** Leaves in order, then ends the process: called once. */
  readonly leave: () => void;
  readonly process?: { on(event: string, listener: (error: unknown) => void): unknown };
}

export function hearErrors({ log, leave, process: from = process }: Ears): void {
  const times = new Map<string, number>();
  /** The same one again: the first three, then at 10, 100, 1000 … */
  const write = (what: string, error: unknown): void => {
    const line = `${what}: ${reasonOf(error)}`;
    const count = (times.get(line) ?? 0) + 1;
    if (times.size > 200) times.clear();
    times.set(line, count);
    if (count <= 3) log(line);
    else if (/^10+$/.test(String(count))) log(`(${String(count)} times) ${line}`);
  };
  let leaving = false;
  from.on('unhandledRejection', (error) => write('a promise failed with no one waiting for it, going on', error));
  from.on('uncaughtException', (error) => {
    if (refused(error)) return write('the system refused something no one was waiting for, going on', error);
    write('a fault no one caught, leaving', error);
    if (leaving) return;
    leaving = true;
    leave();
  });
}
