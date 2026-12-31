/**
 * The agent's terminals, in the library: `terminal.list`, `open`, `type`, `press`, `read`,
 * `wait`, `show`, `close`. What comes back is the screen as a person sees it, and facts the program measured — what
 * runs in front, how it ended, for how long nothing was printed. Whether a program waits for an answer is for the
 * model to read off the screen.
 *
 * A terminal is no way around the lock. The whole shell is shut in as a command is, and each line entered at its
 * prompt is asked about as a command (`run`), read off the prompt itself; while `ssh` runs in it, as the command that
 * would run the line on that machine from here. Typing into a program that runs is `type`.
 * The person's terminals are not shut in, so they are only read; and one the person has taken over takes nothing from
 * the agent.
 */

import { existsSync, statSync } from 'node:fs';
import { isAbsolute, posix, relative, resolve } from 'node:path';

import type { Hand, HandContext, HandResult } from '@sccode/kernel';

import { pathThere } from '../far/disk.ts';
import type { FarMachine } from '../far/machine.ts';
import { farWhy } from '../far/why.ts';
import { FarError } from '../far/sftp.ts';
import { fenced } from '../fence.ts';
import { toGate } from '../gate.ts';
import { asBash, asWindows, withItsTools } from '../gitbash.ts';
import { goesIn, saidFromHere, wayThere } from '../lock/danger.ts';
import type { Decision, Lock } from '../lock/lock.ts';
import { foldersNamed, madeFor, refusedSaid } from '../lock/opened.ts';
import { fromHome, writeVerdict, type Places } from '../lock/places.ts';
import { dialectOf, type Dialect } from '../lock/reading.ts';
import { firstOf, lastOf } from '../output.ts';
import { ahead, type Way } from '../servers/way.ts';
import { personsEnvironment, type Environment } from '../shell.ts';
import { KEY_NAMES, keyBytes, pasted } from './keys.ts';
import type { Mark } from './screen.ts';
import { Sent } from './sent.ts';
import { agentsStart, shellName, terminalEnvironment } from './shells.ts';
import type { Settled, Terminal, Terminals, Using } from './terminals.ts';

export interface TerminalHandsSetup {
  readonly lock: Lock;
  readonly terminals: Terminals;
  readonly project: string;
  readonly session: string;
  /** The shell commands run in; the agent's terminals run the same, without the person's start-up files. */
  readonly shell: string;
  readonly env?: Environment;
  /** Where the start-up files of the agent's shells are kept: a folder no command can write. */
  readonly place: string;
  /** How a command reaches the person's servers, when they have one. */
  readonly way?: () => Way | undefined;
  /** The server the project lies on: the agent's terminals are there. */
  readonly far?: { readonly machine: FarMachine; readonly folder: string };
  /** Only reads (a member's). */
  readonly reads?: boolean;
}

/** The most of a screen or of what was printed that is handed over at once. */
const MOST_CHARACTERS = 16_000;
/** Lines a read gives when asked for more than the screen, and the most. */
const MOST_LINES = 2000;
/** After typing: settled when nothing was printed for this long; at most this long is waited. */
const QUIET_MS = 300;
const SETTLE_MS = 2000;
/** A shell just opened has this long to show its prompt. */
const PROMPT_MS = 5000;
/** Escape alone is a key; right before other bytes it begins a sequence. It is given time to be taken as itself. */
const ESCAPE_MS = 100;
/** Enter comes this long after the text at most: programs that watch for pasted text take both together as one paste. */
const ENTER_MS = 150;
/**
 * A program that takes pasted text as such takes an Enter close behind other keys for a line break in it, and may draw
 * what it was given only a moment later: Enter comes once that has been still for a while, within these bounds.
 */
const BOX_STILL_MS = 100;
const BOX_LEAST_MS = 200;
const BOX_MOST_MS = 600;
/** What was typed has this long to show on the line before it is entered. */
const SHOWN_MS = 1000;
const WAIT_S = 30;
const MOST_WAIT_S = 600;

/** Programs that take lines as a prompt does: what is entered in them is asked about as a command. */
const SHELLS: ReadonlySet<string> = new Set(['sh', 'bash', 'zsh', 'fish', 'dash', 'ash', 'ksh', 'mksh', 'tcsh', 'csh', 'nu', 'pwsh', 'powershell', 'cmd', 'ssh', 'su']);

/** How a shell reads a line, and where: the lock tells by it what a line does (`lock/danger.ts`). */
const readBy = (shell: string, cwd: string): { readonly cwd: string; readonly dialect?: Dialect } => {
  const dialect = dialectOf(shell);
  return { cwd, ...(dialect === undefined ? {} : { dialect }) };
};

/** Of what is entered, what goes to another folder, for each row that does: a shell stands elsewhere once it has run. */
const goesTo = (line: string, dialect: Dialect | undefined): readonly { readonly row: number; readonly way: string }[] => {
  const rows = new Map<number, string>();
  for (const { text, row } of goesIn(line, dialect)) rows.set(row, `${rows.get(row) ?? ''}${text}\n`);
  return [...rows].map(([row, way]) => ({ row, way }));
};

/** Where a shell on a server stands once it has gone these ways (`goesTo`) from a folder, by their words; `/` where only the shell knows. A variable that is set moves nothing. */
const wentTo = (from: string, ways: string): string =>
  ways
    .split('\n')
    .filter((way) => way !== '' && !/^(?:(?:export|local|readonly) +)?\w+=/.test(way))
    .reduce<string | undefined>((at, way) => {
      const to = /^cd +(?:-- +)?([^\s'"\\$`*?[\]{}~()<>|;&#!-][^\s'"\\$`*?[\]{}~()<>|;&#!]*)$/.exec(way)?.[1];
      return to === undefined || (at === undefined && !to.startsWith('/')) ? undefined : posix.resolve(at ?? '/', to);
    }, from) ?? '/';

/** Characters that are keys, not text. */
const CONTROL = /[\0-\x08\x0b\x0c\x0e-\x1f\x7f]/;

const COMPLETES = 'it has a tab in it, which completes the line at this prompt as the key does.';

const object = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties, required, additionalProperties: false });
const terminalParameter = { type: 'number', description: 'Its number, as terminal.list shows it.' };
const seconds = (ms: number): string => `${String(Math.round(ms / 1000))} s`;

/** `text` as the model gave it: words to find, or a pattern between slashes. */
function finder(text: string): ((lines: string) => boolean) | undefined {
  const pattern = /^\/(.+)\/([imsu]*)$/s.exec(text);
  if (pattern === null) return (lines) => lines.includes(text);
  try {
    const found = new RegExp(pattern[1]!, pattern[2]!.includes('m') ? pattern[2] : `${pattern[2]!}m`);
    return (lines) => found.test(lines);
  } catch {
    return undefined;
  }
}

export function terminalHands(setup: TerminalHandsSetup): Hand[] {
  const { lock, terminals, far } = setup;
  /** What is typed is judged as what it does on the server, where the shell is there. */
  const on = far === undefined ? {} : { on: far.machine.name };
  /** Where the agent's last input in each terminal was made, and whether it was a line entered. */
  const inputs = new WeakMap<Terminal, { readonly mark: Mark; readonly entered: boolean }>();
  /** The table each one shut in was opened with, and the folders named for it. */
  const shutIn = new WeakMap<Terminal, { readonly within: Places; readonly opens: readonly string[] }>();
  /** What of the lines it printed says that the lock refused it. */
  const refusal = (one: Terminal, lines: readonly string[]): string[] => {
    const table = shutIn.get(one);
    const its = table === undefined ? undefined : refusedSaid(lines.join('\n'), table.within);
    return its === undefined ? [] : [its];
  };
  const escaped = new WeakMap<Terminal, number>();
  /** What was sent to each and not entered yet; begun anew once the person has had the keyboard. */
  const lines = new WeakMap<Terminal, { readonly sent: Sent; readonly takes: number }>();
  const sentTo = (one: Terminal): Sent => {
    const had = lines.get(one);
    if (had?.takes === one.takes) return had.sent;
    const sent = new Sent(one.takes === 0);
    lines.set(one, { sent, takes: one.takes });
    return sent;
  };

  /**
   * What of the lines entered goes to another folder, where the shell has not told of it: while one runs, those behind
   * it wait; one that does not mark its prompt never tells. `prompts`: how many it had marked as the first was entered;
   * `first`: how many of them came with the line that runs, which may have them in it.
   */
  const gone = new WeakMap<Terminal, { readonly prompts: number; readonly first: number; readonly ways: readonly string[] }>();
  /** Of a shell that tells its folder with each prompt and no more: the prompt by which all that was entered will have run, where each line brings one. */
  const due = new WeakMap<Terminal, number>();
  /** Notes where a line goes that is entered now. */
  const leaves = (one: Terminal, line: string): void => {
    if (one.screen.at === 'unknown') due.set(one, Math.max(due.get(one) ?? 0, one.screen.prompts) + line.split('\n').length);
    // At a prompt that is marked, the line that runs next says so itself: all of it where it goes in as one paste, else its first row.
    const told = one.screen.at !== 'prompt' ? -1 : one.screen.bracketedPaste ? Infinity : 0;
    const ways = goesTo(line, dialectOf(one.shell)).flatMap(({ row, way }) => (row > told ? [way] : []));
    if (ways.length === 0) return;
    const had = gone.get(one) ?? { prompts: one.screen.prompts, first: 0, ways: [] };
    gone.set(one, { ...had, first: had.first + (told < 0 ? 0 : ways.length), ways: [...had.ways, ...ways] });
  };
  /** Whether it is back at its prompt from all that was entered, as far as its prompts tell. */
  const isBack = (one: Terminal): boolean => one.screen.at === 'prompt' || (one.screen.at === 'unknown' && one.screen.prompts >= (due.get(one) ?? Infinity));
  /**
   * What the shell may still go through before a line entered now, each from the folder it last told of: the line that
   * runs, then those behind it, of which one may have run for each prompt since. Empty when it stands where it says.
   */
  const goesFirst = (one: Terminal, dialect: Dialect | undefined): readonly string[] => {
    const { at, command, prompts } = one.screen;
    // A prompt drawn just now may be about to take one that waits.
    if (isBack(one) && one.quiet > QUIET_MS) gone.delete(one);
    const { ways: waiting, prompts: since, first } = gone.get(one) ?? { ways: [], prompts, first: 0 };
    const now = at === 'running' ? goesTo(command?.line ?? '', dialect).map(({ way }) => way).join('') : '';
    return Array.from({ length: Math.min(waiting.length, prompts - since + first) + 1 }, (_, from) => `${now}${waiting.slice(from).join('')}`).filter((way) => way !== '');
  };

  /**
   * Where a line entered at its prompt now will run. On a server nothing shuts it in, and it is asked about by that: of
   * the folders the shell may stand in by then one outside the project, where there is one, else the highest. Where it
   * never told of its folder that is `/`.
   */
  const standsIn = (one: Terminal, before: readonly string[]): string => {
    const { cwd } = one.view();
    if (far === undefined) return cwd;
    if (one.screen.cwd === undefined) return '/';
    const all = [cwd, ...before.map((ways) => wentTo(cwd, ways))];
    return all.find((at) => at !== far.folder && !at.startsWith(`${far.folder}/`)) ?? all.reduce((highest, at) => (at.length < highest.length ? at : highest));
  };

  const whose = (one: Terminal): string => (one.by === 'person' ? "the person's" : one.session === setup.session ? 'yours' : "another session's");
  /** The facts about a terminal, in one line. */
  const facts = (one: Terminal): string => {
    const view = one.view();
    const at = far !== undefined && view.on !== undefined ? posix.relative(far.folder, view.cwd) : relative(setup.project, view.cwd);
    return [
      `Terminal ${String(one.n)}, ${whose(one)}`,
      view.exited !== undefined
        ? `its shell ended${view.exited.signal === undefined ? ` with exit code ${String(view.exited.code)}` : ` by signal ${String(view.exited.signal)}`}`
        : view.busy
          ? `running ${(one.front ?? 'a program').split('\n')[0]!}`
          : view.on !== undefined && one.screen.at === 'unknown'
            ? `on ${view.on}, whose shell does not say whether a program runs`
            : `at the prompt${view.code === undefined ? '' : `, the last command ended with exit code ${String(view.code)}`}`,
      ...(view.exited === undefined && view.full ? [`full-screen, ${String(view.cols)}×${String(view.rows)}, the cursor at row ${String(one.screen.cursor.row)}, column ${String(one.screen.cursor.col)}`] : []),
      ...(view.exited === undefined && one.quiet >= 1500 ? [`nothing printed for ${seconds(one.quiet)}`] : []),
      ...(at === '' ? [] : [`in ${at.startsWith('..') || isAbsolute(at) ? view.cwd : at}`]),
      ...(view.title === undefined || view.title === view.name ? [] : [`its title: ${view.title}`]),
      ...(view.taken ? ['the person has its keyboard'] : []),
    ].join(' · ');
  };

  const cut = (lines: readonly string[]): string => {
    let text = lines.join('\n');
    if (text.length <= MOST_CHARACTERS) return text;
    text = lastOf(text, MOST_CHARACTERS);
    text = text.slice(text.indexOf('\n') + 1);
    const left = lines.length - text.split('\n').length;
    return `[… ${String(left)} lines before these: terminal.read with lines and skip gives them …]\n${text}`;
  };
  const words = (one: Terminal, lines: readonly string[]): string => (lines.every((line) => line.trim() === '') ? '(nothing on it)' : fenced(`terminal ${String(one.n)}`, cut(lines)));

  /** The screen as it is, with the facts, and what is drawn as the chosen line of a menu. */
  const screenOf = (one: Terminal, first?: string): HandResult => {
    const marked = one.exited === undefined && one.busy ? one.screen.marked() : [];
    return {
      ok: true,
      text: [
        ...(first === undefined ? [] : [first]),
        facts(one),
        ...(marked.length === 0 ? [] : [`Drawn reversed or on a colour: ${marked.map((run) => `row ${String(run.row)} ${JSON.stringify(run.text.trim())}`).join(', ')}`]),
        words(one, one.screen.text()),
        ...refusal(one, one.screen.text()),
      ].join('\n'),
    };
  };
  /** After typing: what was printed since; the whole screen when a program has it. */
  const after = (one: Terminal, first?: string): HandResult => {
    const input = inputs.get(one);
    if (one.screen.full || input === undefined) return screenOf(one, first);
    const { lines, lost, redrawn } = one.screen.since(input.mark);
    if (lost || redrawn) return screenOf(one, first);
    const printed = lines.some((line) => line.trim() !== '');
    return { ok: true, text: [...(first === undefined ? [] : [first]), facts(one), ...(printed ? ['Since then:', words(one, lines), ...refusal(one, lines)] : ['Nothing was printed since.'])].join('\n') };
  };

  const find = (raw: unknown): Terminal | HandResult => {
    const n = (raw as { terminal?: unknown }).terminal;
    if (typeof n !== 'number') return { ok: false, text: 'Give the number of the terminal.' };
    return terminals.find(setup.project, n) ?? { ok: false, text: `There is no terminal ${String(n)} in this project now; terminal.list shows those there are.` };
  };
  /** One the agent may type into now, or why not. */
  const own = (raw: unknown, what: string): Terminal | HandResult => {
    const one = find(raw);
    if ('ok' in one) return one;
    if (one.by === 'person') return { ok: false, text: `${what}: terminal ${String(one.n)} is the person's: it can be read, not typed into or closed. terminal.open opens one of yours.` };
    if (one.session !== setup.session) return { ok: false, text: `${what}: terminal ${String(one.n)} is another session's: it can be read, not typed into or closed.` };
    return heldBack(one, what) ?? one;
  };
  const heldBack = (one: Terminal, what: string, signal?: AbortSignal): HandResult | undefined => {
    if (signal?.aborted === true) return { ok: false, text: `${what}: stopped.` };
    if (one.exited !== undefined) return { ok: false, text: `${what}: the shell of terminal ${String(one.n)} has ended.` };
    if (one.taken) return { ok: false, text: `${what}: the person has taken the keyboard of terminal ${String(one.n)}. It can still be read; it takes your input again once they give it back.` };
    return undefined;
  };
  const refused = (what: string, decision: Decision): HandResult => ({ ok: false, text: `${what}. ${decision.note ?? 'The lock said no.'}` });
  const reads = async (ctx: HandContext): Promise<void> => ctx.gate({ allow: true, by: 'rule', rule: 'reads' });

  /** Whether lines entered now are commands: the shell stands at its prompt, or what runs in it is a shell itself. */
  const atPrompt = (one: Terminal): boolean => !one.busy || (!one.screen.full && (one.front ?? '').split(/\s+/).some((word) => SHELLS.has(shellName(word))));

  /** Whether the shell would take a tab in the text for the key that completes: what is entered would then be another line. */
  const completes = (one: Terminal, text: string): boolean => text.includes('\t') && atPrompt(one) && !one.screen.bracketedPaste;

  /**
   * What would be entered with `text`: as the screen shows the line, and as it was sent, which is the same unless
   * history, completion, a program or something printed over it had a part in it. Undefined when nothing is entered.
   */
  const lineIn = async (one: Terminal, text: string, enters: boolean, prompt: boolean, signal: AbortSignal): Promise<{ readonly command: string; readonly also: readonly string[]; readonly unread?: true } | undefined> => {
    const sent = sentTo(one);
    const marked = one.screen.at === 'prompt';
    sent.at(marked ? one.screen.prompts : undefined, one.screen.typed(prompt));
    if (!enters) return undefined;
    const shown = (): string => (marked || !prompt ? one.screen.typed(prompt) : sent.after(one.screen.typed(true)));
    if (prompt && !sent.shownIn(shown())) await one.settled({ until: () => sent.shownIn(shown()), maxMs: SHOWN_MS, signal });
    const there = shown();
    const known = sent.with(text).trim();
    const read = `${there}${text}`.trim();
    if (known === '' && read === '') return undefined;
    // After Escape the first letter may be a key that enters what stands there without it.
    const without = text !== '' && sent.enters([...text][0]!) ? [sent.with('').trim(), there.trim()] : [];
    const either = (first: string, second: string) => ({ command: first === '' ? second : first, also: [second, ...without] });
    if (!prompt) return either(known, read);
    if (!sent.shownIn(there)) return { command: [...new Set([known, read])].filter((line) => line !== '').join('\n'), also: [known, read, ...without], unread: true };
    if (sent.is(there)) return { command: known, also: without };
    return sent.goesOn ? either(known, read) : either(read, known);
  };

  /** Asks the lock about typing `text` (entered, or only typed) or a key, and records the answer. */
  const allowed = async (one: Terminal, text: string, enters: boolean, said: string, ctx: HandContext, stops = false): Promise<HandResult | undefined> => {
    const what = `${one.view().name} (terminal ${String(one.n)}): ${said.length > 200 ? `${firstOf(said, 199)}…` : said}`;
    const prompt = atPrompt(one);
    const entered = await lineIn(one, text, enters, prompt, ctx.signal);
    const { unconfined } = one;
    const { opens = [] } = shutIn.get(one) ?? {};
    // A shell run inside this one may read lines in another way: nothing is vouched for by how this one would.
    // A prompt drawn just now may be about to take what waits, and does so at once: in a moment it is known where the shell stands.
    if (far !== undefined && prompt && gone.has(one) && isBack(one)) await one.settled({ quietMs: QUIET_MS + 20, maxMs: SETTLE_MS, signal: ctx.signal });
    const before = goesFirst(one, dialectOf(one.shell));
    const its = readBy(one.shell, prompt ? standsIn(one, before) : one.view().cwd);
    const there = one.busy ? wayThere(one.front ?? '') : undefined;
    const shell = there !== undefined ? { cwd: its.cwd, dialect: 'posix' as const } : one.busy && its.dialect === 'posix' ? { cwd: its.cwd } : its;
    // On another machine a line is that machine's; what it says here holds as well: a rule may forbid it, and `ssh` may end before it is read.
    const read = entered === undefined || there === undefined ? entered : { ...entered, command: saidFromHere(there, entered.command), also: [...entered.also.map((each) => saidFromHere(there, each)), entered.command, ...entered.also] };
    // The same words delete something else where the shell will stand by then.
    const line = read && { ...read, also: [...read.also, ...before.flatMap((way) => [entered!.command, ...entered!.also].map((each) => `${way}${each}`))] };
    const decision =
      prompt && line !== undefined
        ? await lock.check({ kind: 'run', ...line, unconfined, shell, typed: true, ...on, ...(one.agreed ? { agreed: true } : {}), ...(opens.length === 0 ? {} : { opens }) }, ctx.signal)
        : // Stopping what it started itself is no more than closing it.
          await lock.check({ kind: 'type', what, ...(prompt || stops ? {} : { program: one.front ?? one.view().name }), ...(line === undefined ? {} : { line: line.command, also: line.also, unconfined, shell, ...on }) }, ctx.signal);
    if (ctx.signal.aborted) return { ok: false, text: 'Not typed: stopped.' };
    await ctx.gate(toGate(decision));
    if (!decision.allow) return refused('Not typed', decision);
    if (entered !== undefined) leaves(one, entered.command);
    // The person may have been asked, and typed in it themselves meanwhile.
    return heldBack(one, 'Not typed');
  };

  /**
   * Puts bytes in, once a lone Escape before them has been taken as a key. Not when the call was stopped by then, or
   * the person has the keyboard: what is given back then says so, beginning with `otherwise`.
   */
  const put = async (one: Terminal, bytes: string, ctx: HandContext, otherwise: string): Promise<HandResult | undefined> => {
    const since = performance.now() - (escaped.get(one) ?? -Infinity);
    if (since < ESCAPE_MS) await new Promise((done) => setTimeout(done, ESCAPE_MS - since));
    const no = heldBack(one, otherwise, ctx.signal);
    if (no !== undefined) return no;
    one.enter(bytes);
    if (bytes === '\x1b') escaped.set(one, performance.now());
    return undefined;
  };

  /** `shows`: a prompt draws what it is given, and a program with a box what came of Enter. On a busy computer that comes later than what is still for a moment is taken for done: it is waited for first. */
  const settle = async (one: Terminal, ended: number, ctx: HandContext, shows = false): Promise<void> => {
    const began = performance.now();
    if (shows) await one.settled({ until: () => one.quiet < performance.now() - began, maxMs: SHOWN_MS, signal: ctx.signal });
    await one.settled({ until: () => one.screen.ended > ended && one.screen.at === 'prompt', quietMs: QUIET_MS, maxMs: SETTLE_MS, signal: ctx.signal });
  };

  const using = async (one: Terminal, how: Using, work: () => Promise<HandResult>): Promise<HandResult> => {
    const done = one.use(how);
    try {
      return await work();
    } finally {
      done();
    }
  };

  /** Until Enter may follow text given to a program that takes pastes. */
  const shownInBox = async (one: Terminal, signal: AbortSignal): Promise<void> => {
    const began = performance.now();
    const passed = (): number => performance.now() - began;
    await one.settled({ until: () => one.quiet < passed(), maxMs: BOX_MOST_MS, signal });
    await one.settled({ quietMs: BOX_STILL_MS, maxMs: Math.max(0, BOX_MOST_MS - passed()), signal });
    if (passed() < BOX_LEAST_MS && !signal.aborted) await new Promise((done) => setTimeout(done, BOX_LEAST_MS - passed()));
  };

  /** Types text, with Enter after it or not, and gives back what came of it. `otherwise`: what is said when nothing went in. */
  const typeInto = async (one: Terminal, text: string, enter: boolean, ctx: HandContext, otherwise = 'Not typed', first?: string): Promise<HandResult> => {
    terminals.tell({ kind: 'acts', terminal: one, session: setup.session });
    const { ended } = one.screen;
    inputs.set(one, { mark: one.mark(), entered: enter });
    const sent = sentTo(one);
    const prompt = atPrompt(one);
    /** A program of its own is in front, not a shell at its prompt, and takes pastes. */
    const box = !prompt && one.screen.bracketedPaste;
    if (text !== '') {
      // A tab goes in as a paste too: typed, it is the key that completes.
      const paste = /[\t\r\n]/.test(text);
      const whole = paste && one.screen.bracketedPaste;
      // Lines given to a program were judged as they went in; a shell keeps them at its prompt until Enter.
      const lasts = whole && box && /[\r\n]/.test(text);
      const no = await put(one, paste ? pasted(text, one.screen.bracketedPaste) : text, ctx, otherwise);
      if (no !== undefined) return no;
      if (lasts) sent.forget();
      else sent.typed(text, whole);
      if (enter) await (box ? shownInBox(one, ctx.signal) : one.settled({ quietMs: 30, maxMs: ENTER_MS, signal: ctx.signal }));
    }
    if (enter) {
      const no = await put(one, '\r', ctx, text === '' ? otherwise : `${first === undefined ? '' : `${first} `}The text was typed into terminal ${String(one.n)}; Enter was not pressed`);
      if (no !== undefined) return no;
      sent.pressed('\r');
    }
    await settle(one, ended, ctx, prompt || (box && enter));
    // Whether the program took it, or the text still stands in its box, is read off all of its screen.
    return box && enter && one.busy ? screenOf(one, first) : after(one, first);
  };

  const list: Hand = {
    name: 'terminal.list',
    description: "The terminals of this project, the person's and yours: number, name, what runs in it and how it stands.",
    parameters: object({}),
    concurrent: true,
    async run(_raw, ctx) {
      await reads(ctx);
      const all = terminals.list(setup.project);
      return { ok: true, text: all.length === 0 ? 'No terminals are open in this project.' : all.map(facts).join('\n') };
    },
  };

  const read: Hand = {
    name: 'terminal.read',
    description: "The screen of a terminal as it is now, as text: yours or the person's. With lines, the last lines it printed instead, further back with skip (not of a full-screen program, which has only its screen).",
    parameters: object({ terminal: terminalParameter, lines: { type: 'number', description: `How many of the last lines, at most ${String(MOST_LINES)}.` }, skip: { type: 'number', description: 'Leave out this many of the last ones.' } }, ['terminal']),
    concurrent: true,
    async run(raw, ctx) {
      const one = find(raw);
      if ('ok' in one) return one;
      await reads(ctx);
      return using(one, 'reading', async () => {
        // What was written before this moment is on it.
        await new Promise<void>((done) => one.screen.write('', done));
        const { lines, skip } = raw as { lines?: unknown; skip?: unknown };
        if (typeof lines !== 'number' || one.screen.full) return screenOf(one);
        const part = one.screen.lines(Math.max(1, Math.min(MOST_LINES, Math.floor(lines))), typeof skip === 'number' ? Math.max(0, Math.floor(skip)) : 0);
        return { ok: true, text: `${facts(one)}\nLines ${String(part.from)} to ${String(part.to)} of the ${String(part.of)} kept:\n${words(one, part.lines)}` };
      });
    },
  };

  const wait: Hand = {
    name: 'terminal.wait',
    description: "Wait in a terminal, yours or the person's, until a text appears, nothing has been printed for a while, or the program in front ends; then its screen. The time running out is no failure: the screen comes back as it is.",
    parameters: object(
      {
        terminal: terminalParameter,
        until: { type: 'string', description: 'A text on the screen (in one of yours, printed since you last typed), between slashes a regular expression (/passed|failed/); or "quiet": nothing printed for `quiet` seconds; or "ended": the program in front has ended. "quiet" by default.' },
        text: { type: 'string', description: 'The text, instead of in until.' },
        quiet: { type: 'number', description: 'Seconds without anything printed. 2 by default.' },
        timeout: { type: 'number', description: `Seconds at most, up to ${String(MOST_WAIT_S)}. ${String(WAIT_S)} by default.` },
      },
      ['terminal'],
    ),
    concurrent: true,
    async run(raw, ctx) {
      const one = find(raw);
      if ('ok' in one) return one;
      const { until: asked, text, quiet, timeout } = raw as { until?: unknown; text?: unknown; quiet?: unknown; timeout?: unknown };
      // The text may stand in either: `until: "ready"`, `text: "ready"`, `until: "text", text: "ready"`.
      const given = typeof text === 'string' && text !== '' ? text : typeof asked === 'string' && !['', 'text', 'quiet', 'ended'].includes(asked) ? asked : undefined;
      const until = asked === 'quiet' || asked === 'ended' ? asked : given !== undefined || asked === 'text' ? 'text' : 'quiet';
      const appears = until === 'text' && given !== undefined ? finder(given) : undefined;
      if (until === 'text' && appears === undefined) return { ok: false, text: given === undefined ? 'Give the text to wait for.' : `${given} is not a regular expression.` };
      // More than there can be is mostly milliseconds: waiting so long for nothing helps no one.
      if (typeof timeout === 'number' && timeout > MOST_WAIT_S) return { ok: false, text: `Not waited: timeout is in seconds, ${String(MOST_WAIT_S)} at most.` };
      const within = typeof timeout === 'number' && Number.isFinite(timeout) ? timeout : WAIT_S;
      if (until === 'quiet' && typeof quiet === 'number' && quiet > within) return { ok: false, text: `Not waited: quiet is in seconds, and ${String(quiet)} of them do not pass within the timeout of ${String(within)}.` };
      await reads(ctx);
      const most = (typeof timeout === 'number' && Number.isFinite(timeout) ? Math.max(0.1, Math.min(MOST_WAIT_S, timeout)) : WAIT_S) * 1000;
      const silence = (typeof quiet === 'number' && Number.isFinite(quiet) ? Math.max(0.1, quiet) : 2) * 1000;
      const seen = (): boolean => {
        const input = one.by === 'agent' ? inputs.get(one) : undefined;
        if (one.screen.full || input === undefined) return appears!(one.screen.text().join('\n'));
        const { lines, lost, redrawn } = one.screen.since(input.mark);
        // The line it entered is on the screen too, as typed: not what is waited for.
        const since = input.entered && !lost ? lines.slice(1) : lines;
        // Marked in a full-screen program that has gone since: what the buffer holds may all be from before it.
        if (input.mark.marker === undefined) return appears!(one.screen.text().join('\n'));
        return appears!([...(redrawn ? one.screen.text() : []), ...since].join('\n'));
      };
      const began = performance.now();
      return using(one, 'waiting', async () => {
        const came: Settled = await one.settled({
          ...(until === 'text' ? { until: seen } : until === 'ended' ? { until: () => !one.busy } : {}),
          ...(until === 'quiet' ? { quietMs: silence } : {}),
          maxMs: most,
          signal: ctx.signal,
        });
        if (came === 'stopped') return { ok: false, text: 'Stopped waiting.' };
        const took = `${String(Math.round((performance.now() - began) / 100) / 10)} s`;
        const said =
          came === 'time' ? `Not yet after ${took}.` : came === 'ended' ? `The terminal's shell ended after ${took}.` : until === 'text' ? `The text is there, after ${took}.` : until === 'quiet' ? `Nothing was printed for ${seconds(silence)}.` : `No program is in front, after ${took}.`;
        return screenOf(one, said);
      });
    },
  };
  if (setup.reads === true) return [list, read, wait];

  const open: Hand = {
    name: 'terminal.open',
    description: `Open a terminal of your own, for what needs one: a program that asks, a full-screen program, a server to watch, another agent. A shell starts in it, and your command is typed into it. It stays open, numbered beside the person's, who can see it and type into it. Commands that only run and end are simpler with shell.`,
    parameters: object({
      command: { type: 'string', description: 'Typed at its prompt and entered. Without one, only the shell.' },
      cwd: { type: 'string', description: 'The folder it starts in, in the project (relative) or absolute. The project by default.' },
      name: { type: 'string', description: 'What to call it for the person. What runs in it, by default.' },
      writable: { type: 'array', items: { type: 'string' }, description: "Folders outside the project a program in it must write: its own in the person's home, say. Asks the person." },
      unconfined: { type: 'boolean', description: "Without the lock: it may write anywhere but sccode's own record and settings. Asks the person." },
    }),
    concurrent: false,
    async run(raw, ctx) {
      const args = raw as { command?: unknown; cwd?: unknown; name?: unknown; writable?: unknown; unconfined?: unknown };
      const command = typeof args.command === 'string' ? args.command.trim() : '';
      if (CONTROL.test(command)) return { ok: false, text: 'Not opened: the command has control characters in it; keys are pressed with terminal.press.' };
      let cwd: string;
      let there: boolean;
      if (far === undefined) {
        cwd = typeof args.cwd === 'string' ? resolve(setup.project, asWindows(fromHome(args.cwd))) : setup.project;
        there = existsSync(cwd) && statSync(cwd).isDirectory();
      } else {
        try {
          cwd = typeof args.cwd === 'string' ? await pathThere(far.machine, far.folder, args.cwd) : far.folder;
          there = (await far.machine.files((files) => files.look(cwd), true))?.kind === 'folder';
        } catch (error) {
          return { ok: false, text: `Not opened: ${far.machine.name} cannot be reached: ${farWhy(error)}.` };
        }
      }
      if (!there) return { ok: false, text: `Not opened: there is no folder ${cwd}.` };
      // Nothing shuts a shell in there, so there is nothing to open to it.
      const unconfined = far === undefined && args.unconfined === true;
      const named = foldersNamed(far === undefined ? args.writable : undefined, setup.project);
      if ('not' in named) return { ok: false, text: `Not opened: ${named.not}` };
      const opens = unconfined ? [] : named.folders;
      // One decision is recorded for the call: the refusal, or the person's word when they were asked, or the rule.
      let decided: Decision | undefined;
      const asks = async (action: Parameters<Lock['check']>[0]): Promise<Decision> => {
        const decision = await lock.check(action, ctx.signal);
        if (decided?.by !== 'person' || !decision.allow) decided = decision;
        return decision;
      };
      const steps: Parameters<Lock['check']>[0][] = [
        { kind: 'type', what: 'open a terminal' },
        ...opens.filter((folder) => !['writable', 'scratch'].includes(writeVerdict(folder, lock.places))).map((path) => ({ kind: 'write', path, folder: true }) as const),
        // A shell alone does nothing there yet: each line entered in it is asked about.
        ...(far !== undefined && command === '' ? [] : [{ kind: 'run', command: command === '' ? shellName(setup.shell) : command, unconfined, shell: far === undefined ? readBy(setup.shell, cwd) : { cwd, dialect: 'posix' as const }, typed: true, begins: true, ...on, ...(opens.length === 0 ? {} : { opens }) } as const]),
      ];
      let within = lock.places;
      let agreed = false;
      for (const step of steps) {
        const decision = await asks(step);
        if (ctx.signal.aborted) return { ok: false, text: 'Not opened: stopped.' };
        if (!decision.allow) {
          await ctx.gate(toGate(decision));
          return refused('Not opened', decision);
        }
        if (step.kind === 'run') {
          within = decision.within ?? lock.places;
          // Asked of something else in the command, the person was not told that all entered here runs without the lock.
          agreed = unconfined && decision.by === 'person' && decision.note?.startsWith('open a terminal without the lock') === true;
        }
      }
      await ctx.gate(toGate(decided!));
      madeFor(opens);
      const { confinement } = lock;
      let one: Terminal;
      const given = typeof args.name === 'string' && args.name.trim() !== '' ? { name: args.name } : {};
      if (far !== undefined) {
        const { machine } = far;
        try {
          const { argv, env, shell, done } = await machine.terminal(cwd);
          if (ctx.signal.aborted) {
            done();
            return { ok: false, text: 'Not opened: stopped.' };
          }
          const start = { argv, env: { ...env, TERM: 'xterm-256color' } };
          one = terminals.open({ project: setup.project, cwd, on: { server: machine.name, done }, by: 'agent', session: setup.session, shell, start, ...given, confined: false, why: `it runs on ${machine.name}` });
        } catch (error) {
          return { ok: false, text: `Not opened: ${error instanceof FarError ? `${machine.name} cannot be reached: ` : ''}${farWhy(error)}.` };
        }
      } else try {
        const its = terminalEnvironment(withItsTools(setup.shell, setup.env ?? (await personsEnvironment(setup.shell))));
        const way = setup.way?.();
        // Git's `bash.exe` puts its own programs first at its start, an `ssh` among them: its start-up file puts this before them again (`shells.ts`).
        const env = way === undefined ? its : { ...ahead(its, way.bin), ...(/(?:^|[\\/])bash\.exe$/i.test(setup.shell) ? { SCCODE_FIRST: asBash(way.bin) } : {}) };
        const start = agentsStart(setup.shell, setup.place, env);
        one = terminals.open({
          project: setup.project,
          cwd,
          by: 'agent',
          session: setup.session,
          shell: start.argv[0]!,
          start: { argv: confinement.wrap(start.argv, within), env: start.env },
          ...given,
          confined: confinement.working && !unconfined,
          ...(unconfined ? { why: 'opened without the lock' } : confinement.working ? {} : { why: confinement.why ?? 'nothing shuts commands in here' }),
          ...(unconfined ? { unconfined: true, ...(agreed ? { agreed } : {}) } : {}),
        });
        if (confinement.working && !unconfined) shutIn.set(one, { within, opens });
      } catch (error) {
        return { ok: false, text: `Not opened: ${error instanceof Error ? error.message : String(error)}.` };
      }
      terminals.tell({ kind: 'acts', terminal: one, session: setup.session });
      return using(one, 'typing', async () => {
        // Its prompt: marked, or for a shell without marks, the first thing it printed, once it has stopped printing.
        const prompted = (): boolean => one.screen.at === 'prompt';
        let ready = await one.settled({ until: () => prompted() || one.screen.text().length > 0, maxMs: PROMPT_MS, signal: ctx.signal });
        if (ready === 'until' && !prompted()) ready = await one.settled({ until: prompted, quietMs: 150, maxMs: PROMPT_MS, signal: ctx.signal });
        const { confined, why } = one.view();
        const first = `Opened terminal ${String(one.n)}${far !== undefined ? ` on ${far.machine.name}` : confined ? '' : `; what runs in it is not shut in${why === undefined ? '' : `: ${why}`}`}.`;
        if (ready === 'ended') return screenOf(one, first);
        if (command === '') return screenOf(one, first);
        if (completes(one, command)) return { ok: false, text: `${first} Its command was not typed: ${COMPLETES}` };
        leaves(one, command);
        return typeInto(one, command, true, ctx, `${first} Its command was not typed`, first);
      });
    },
  };

  const type: Hand = {
    name: 'terminal.type',
    description: 'Type text into a terminal of yours, and press Enter after it if asked. Several lines go in as one paste where the program takes that. Comes back once it has settled, with what was printed since, or the screen of a full-screen program.',
    parameters: object({ terminal: terminalParameter, text: { type: 'string' }, enter: { type: 'boolean', description: 'Press Enter after.' } }, ['terminal', 'text']),
    concurrent: false,
    async run(raw, ctx) {
      const { text, enter } = raw as { text?: unknown; enter?: unknown };
      if (typeof text !== 'string') return { ok: false, text: 'Give the text to type.' };
      if (CONTROL.test(text)) return { ok: false, text: 'Not typed: the text has control characters in it; keys are pressed with terminal.press.' };
      const one = own(raw, 'Not typed');
      if ('ok' in one) return one;
      const enters = enter === true || sentTo(one).enters(text);
      if (enters && completes(one, text)) return { ok: false, text: `Not typed: ${COMPLETES}` };
      const no = await allowed(one, text, enters, `${text}${enter === true ? ' ⏎' : ''}`, ctx);
      return no ?? using(one, 'typing', () => typeInto(one, text, enter === true, ctx));
    },
  };

  const press: Hand = {
    name: 'terminal.press',
    description: 'Press a key in a terminal of yours. Comes back as terminal.type does.',
    parameters: object({ terminal: terminalParameter, key: { type: 'string', description: `${KEY_NAMES}.` }, times: { type: 'number', description: 'How often, up to 50.' } }, ['terminal', 'key']),
    concurrent: false,
    async run(raw, ctx) {
      const { key, times } = raw as { key?: unknown; times?: unknown };
      const often = typeof times === 'number' && Number.isFinite(times) ? Math.max(1, Math.min(50, Math.floor(times))) : 1;
      const one = own(raw, 'Not pressed');
      if ('ok' in one) return one;
      const bytes = typeof key === 'string' ? keyBytes(key, one.screen.applicationCursor) : undefined;
      if (bytes === undefined) return { ok: false, text: `Give a key: ${KEY_NAMES}.` };
      // What enters the line at a prompt: Enter, and the keys that do the same.
      const sent = sentTo(one);
      const enters = sent.enters(bytes);
      if (enters && often > 1 && atPrompt(one) && !/[\r\n]/.test(bytes)) return { ok: false, text: `Not pressed: ${String(key)} enters another line each time, and each is asked about; press it once at a time.` };
      const no = await allowed(one, '', enters, `${String(key)}${often === 1 ? '' : ` ×${String(often)}`}`, ctx, bytes === '\x03');
      if (no !== undefined) return no;
      return using(one, 'typing', async () => {
        terminals.tell({ kind: 'acts', terminal: one, session: setup.session });
        const { ended } = one.screen;
        const shows = enters && atPrompt(one);
        inputs.set(one, { mark: one.mark(), entered: enters });
        for (let n = 0; n < often; n += 1) {
          // One at a time, so a program that draws after each key is where the next one finds it.
          if (n > 0) await one.settled({ quietMs: 15, maxMs: 60, signal: ctx.signal });
          const no = await put(one, bytes, ctx, n === 0 ? 'Not pressed' : `Pressed ${String(n)} of ${String(often)} times, then not`);
          if (no !== undefined) return no;
          sent.pressed(bytes);
        }
        await settle(one, ended, ctx, shows);
        if (bytes === '\x03' || (bytes === '\x15' && sent.after(one.screen.typed(atPrompt(one))).trim() === '')) sent.forget();
        return after(one);
      });
    },
  };

  const show: Hand = {
    name: 'terminal.show',
    description: "Offer a terminal to the person, yours or one of theirs: it comes to the front of the terminal window, which they open from its mark beside the conversation. Typing in one does not do that.",
    parameters: object({ terminal: terminalParameter }, ['terminal']),
    concurrent: false,
    async run(raw, ctx) {
      const one = find(raw);
      if ('ok' in one) return one;
      await reads(ctx);
      terminals.tell({ kind: 'show', terminal: one, session: setup.session });
      return { ok: true, text: `Terminal ${String(one.n)} comes to the front of the terminal window beside the conversation, once the person is not typing in another.` };
    },
  };

  const close: Hand = {
    name: 'terminal.close',
    description: 'End a terminal of yours, with what runs in it. They end by themselves with the session.',
    parameters: object({ terminal: terminalParameter }, ['terminal']),
    concurrent: false,
    async run(raw, ctx) {
      const one = find(raw);
      if ('ok' in one) return one;
      if (one.exited === undefined || one.by === 'person' || one.session !== setup.session) {
        const mine = own(raw, 'Not closed');
        if ('ok' in mine) return mine;
      }
      // Ending what this session itself started: nothing to ask, whatever the mode.
      await ctx.gate({ allow: true, by: 'rule', rule: 'own-terminal' });
      const front = one.front;
      await terminals.close(one.id, 'agent');
      return { ok: true, text: `Closed terminal ${String(one.n)}${front === undefined ? '' : `, and ended ${front.split('\n')[0]!}`}.` };
    },
  };

  return [list, open, type, press, read, wait, show, close];
}
