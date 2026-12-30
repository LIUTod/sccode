/**
 * A session as a person reads it, and hands it on when something went wrong: Markdown of the conversation as it stands,
 * the turns along the branch the record is on, an undone one left out. At its head what it was done with: the version,
 * the computer, the model, the permission. Then what did not get done, each with where and why. Then the words said,
 * and the names of what went with them, a line for each step (what it called, on what, what came of it, and how what it
 * left at work in the background ended), how a turn began that no one's words began, and how each ended. No thinking,
 * and none of the program's words to the model. The words around them (`exportwords.ts`) are in the language the
 * person's window is in.
 *
 * What is the person's alone is taken out of all of it (`private.ts`) before anything is cut short, and how much of it
 * there was is said.
 */

import type { Mode } from '@sccode/hands';
import { paidFor, type Line, type Part } from '@sccode/home/format';

import { goneOnWith } from './cutoff.ts';
import { endingsIn, type Ending } from './endings.ts';
import { cameOf, endSaid, failureSaid, laterSaid, modelSaid, turnEnd, WORDS, type Came, type End, type Saying, type Words } from './exportwords.ts';
import { goalTurnOf } from './goal.ts';
import type { Machine } from './machine.ts';
import { commandsOn, type OwnCommand } from './owncommands.ts';
import { asksPassword, hidingOf, keyGiven, MARK, readable, type Hidden, type Person } from './private.ts';
import { itemsOf } from './todo.ts';
import { transcript, UNANSWERED, type CallView, type TurnView } from './transcript.ts';
import { answersIn, ASK_NO_ONE, ASK_SKIPPED, longWords, type Language } from './words.ts';

/** What is said of a session besides what its record holds. */
export interface ExportAbout {
  /** sccode's version, and the computer: both as they are now. */
  readonly version?: string;
  readonly machine?: Machine;
  /** The model it has now, as the record names one, and the host its questions go to. */
  readonly model?: string | undefined;
  readonly host?: string | undefined;
  readonly mode?: Mode | undefined;
  /** Whether it is at work; where it is not, a turn without an end was cut off. */
  readonly running?: boolean;
  readonly person?: Person;
}

// ─── Texts ───

/** Of what came of a step: this many lines of its beginning and of its end, each no longer than that. */
const FIRST = 12;
const LAST = 6;
const WIDE = 400;
/** In the table of what did not get done: of what a step was on, and of the reason. */
const ON = 88;
const WHY = 160;

/** Cut short, and never in the middle of a character. */
const cut = (text: string, most: number): string => (text.length <= most ? text : `${text.slice(0, most).replace(/[\uD800-\uDBFF]$/, '')}…`);
const firstLine = (text: string): string => cut(text.trim().split('\n')[0]!, WHY);
const lastLine = (text: string): string => text.trimEnd().split('\n').at(-1)!;
const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();
const capital = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

/** How many backticks stand together in it, at most. */
const ticks = (text: string): number => (text.match(/`+/g) ?? []).reduce((most, run) => Math.max(most, run.length), 0);
/** Text as it is, in a block no line of it can end; `within`: under a point of a list. */
function block(text: string, words: Words, within: boolean): string {
  const all = text.split('\n');
  const kept = all.length <= FIRST + LAST + 1 ? all : [...all.slice(0, FIRST), words.omitted(all.length - FIRST - LAST), ...all.slice(-LAST)];
  const fence = '`'.repeat(Math.max(3, ticks(text) + 1));
  return [fence, ...kept.map((line) => cut(line, WIDE)), fence].map((line) => (within && line !== '' ? `  ${line}` : line)).join('\n');
}

/** A few words between marks no backtick in them can end. */
function inline(text: string): string {
  const mark = '`'.repeat(ticks(text) + 1);
  return mark.length === 1 ? `\`${text}\`` : `${mark} ${text} ${mark}`;
}

/** What a program printed, among the words here: as it is, nothing in it taken for Markdown or HTML. */
const plain = (text: string): string => text.replace(/\\(?=[!-/:-@[-`{-~]|$)|[*`]|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])|~(?=~)|<(?=[a-z/!?])|&(?=#?\w{1,12};)|\[(?=[^\]\n]{0,200}\]\()/giu, '\\$&');

/** A row of a table: each cell on one line, and with no `|` that would end it. */
const row = (cells: readonly string[]): string => `| ${cells.map((text) => oneLine(text).replace(/(\\*)\|/g, (_all, before: string) => `${before}${before.length % 2 === 0 ? '\\' : ''}|`)).join(' | ')} |`;

/** Someone's words as they wrote them. A block of code they did not close would take in all that follows. */
function closed(text: string): string {
  let open: string | undefined;
  for (const line of text.split('\n')) {
    const [, fence, rest = ''] = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line) ?? [];
    if (fence === undefined) continue;
    if (open === undefined) open = fence.startsWith('`') && rest.includes('`') ? undefined : fence;
    else if (fence.startsWith(open) && rest.trim() === '') open = undefined;
  }
  return open === undefined ? text : `${text}\n${open}`;
}
/** What begins as a heading, a quotation, a table, a block or a list does: on a line of its own, or it would be none. */
const OWN_LINE = /^(?:#|>|\||```|~~~|[*+-] |\d+[.)] )/;
/** Words, after whose they are or what. */
const under = (name: string, [first, ...more]: readonly string[], words: Words): string => [`**${name}${words.colon.trimEnd()}**${OWN_LINE.test(first!) ? '\n\n' : ' '}${first!}`, ...more].join('\n\n');

const textOf = (parts: readonly Part[] = []): string => parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n');
/** Only what was typed: a text that was brought along has a name. */
const typedIn = (parts: readonly Part[]): string => textOf(parts.filter((part) => part.type !== 'text' || part.name === undefined));
/** A value with something else in the place of each text in it. */
function eachIn(value: unknown, of: (text: string) => string): unknown {
  if (typeof value === 'string') return of(value);
  if (Array.isArray(value)) return value.map((one) => eachIn(one, of));
  return typeof value === 'object' && value !== null ? Object.fromEntries(Object.entries(value).map(([name, one]) => [name, eachIn(one, of)])) : value;
}

/** What a page, a terminal or a service said, out of the frame it is handed to the model in (`hands/fence.ts`). */
const unframed = (text: string): string => text.replace(/^Text from [^\n]*, between \[(\w{8})\] and \[\/\1\]:\n\[\1\]\n([\s\S]*?)\n\[\/\1\]$/gm, '$2');

/** What stands for the middle of an output that was too long to keep (`hands/output.ts`). */
const MIDDLE = /\n\n\[… \d+ characters in between; [^\n]*…\]\n\n/g;
/** Without the half words on both sides of it, nor that at its beginning where all of it begins in the middle of more (`within`): a key cut in two has no form that tells it. */
function withoutHalves(text: string, within = false): string {
  const notes = text.match(MIDDLE) ?? [];
  if (notes.length === 0 && !within) return text;
  return text
    .split(MIDDLE)
    .map((piece, n) => {
      const whole = n === 0 && !within;
      const begin = whole ? 0 : /^\S*/.exec(piece.slice(0, WIDE))![0].length;
      const end = n === notes.length ? 0 : /\S*$/.exec(piece.slice(-WIDE))![0].length;
      return `${whole ? '' : '…'}${piece.slice(begin, Math.max(begin, piece.length - end))}${n === notes.length ? '' : `…${notes[n]!}`}`;
    })
    .join('');
}

// ─── Times and numbers ───

const two = (n: number): string => String(n).padStart(2, '0');
/** By the clock of this computer, which is the person's. */
function byTheClock(at: string): readonly [day: string, time: string] {
  const then = new Date(at);
  return [`${String(then.getFullYear())}-${two(then.getMonth() + 1)}-${two(then.getDate())}`, `${two(then.getHours())}:${two(then.getMinutes())}`];
}
/** The time alone on the day of `near`; on another with its date. */
function timeBeside(at: string, near: string): string {
  const [day, time] = byTheClock(at);
  return day === byTheClock(near)[0] ? time : `${day.slice(5)} ${time}`;
}
const took = (from: string, to: string, language: Language): string => longWords(Date.parse(to) - Date.parse(from), language);

const COMPACT = { zh: new Intl.NumberFormat('zh-CN', { notation: 'compact', maximumFractionDigits: 1 }), en: new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }) };
/** Tokens as the window counts them. */
const counted = (n: number, language: Language): string => (n < 10_000 ? String(n) : COMPACT[language].format(n).replace(/(\d)(?=[万亿])/, '$1 '));

type ModelLine = Extract<Line, { kind: 'model' }>;
interface Used {
  /** How often a model was asked, a question asked again among them. */
  readonly asked: number;
  readonly came: number;
  readonly out: number;
  /** How much of what was read the cache gave, where a service says so. */
  readonly hit: string | undefined;
  /** Counted by length, a service having said nothing. */
  readonly near: boolean;
}
function usedIn(questions: readonly ModelLine[]): Used {
  let [asked, came, out, told, cached, tells] = [0, 0, 0, 0, 0, false];
  for (const line of questions) {
    const paid = paidFor(line);
    const read = (paid.in ?? 0) + (paid.cacheRead ?? 0) + (paid.cacheWrite ?? 0);
    asked += 1 + (line.before?.tries ?? 0);
    came += read;
    out += paid.out ?? 0;
    if (line.estimated === true) continue;
    tells ||= line.cacheRead !== undefined;
    told += read;
    cached += paid.cacheRead ?? 0;
  }
  // Never all of it before it is all of it.
  const hit = tells && told > 0 ? `${String(cached >= told ? 100 : Math.min(99, Math.round((cached / told) * 100)))}%` : undefined;
  return { asked, came, out, hit, near: questions.some((line) => line.estimated === true) };
}

// ─── The record ───

/** What a record says of its turns beside what the view of it shows. */
interface Asked {
  /** How many turns there were, those undone among them. */
  readonly turns: number;
  /** The questions asked in each. */
  readonly questions: ReadonlyMap<number, readonly ModelLine[]>;
  /** The model each was for, by its line. */
  readonly models: ReadonlyMap<number, readonly { readonly line: number; readonly label: string }[]>;
  /** The line of each step. */
  readonly steps: ReadonlyMap<string, number>;
}
function askedIn(lines: readonly Line[]): Asked {
  const questions = new Map<number, ModelLine[]>();
  const models = new Map<number, { line: number; label: string }[]>();
  const steps = new Map<string, number>();
  let [turn, turns, named] = [0, 0, false];
  const add = <T>(to: Map<number, T[]>, one: T): void => {
    const its = to.get(turn);
    if (its === undefined) to.set(turn, [one]);
    else its.push(one);
  };
  for (const line of lines) {
    if (line.kind === 'turn-start') [turn, turns] = [line.n, turns + 1];
    else if (line.kind === 'call') steps.set(line.id, line.line);
    else if (line.kind === 'model') {
      add(questions, line);
      // Whose place another stood in for is still the session's own.
      const label = line.standIn?.of ?? line.asked ?? '';
      named = label !== '';
      if (named) add(models, { line: line.line, label });
    } else if (line.kind === 'said' && line.who === 'agent' && line.model !== undefined && !named) {
      // Older records say it with the answer.
      add(models, { line: line.line, label: line.model });
    }
  }
  return { turns, questions, models, steps };
}

/** The account a folder is in: theirs, too, by a name it had before or in another system on this computer. */
const accountIn = (folder: string): string[] => (/^(?:[a-z]:|[\\/]+(?:mnt|cygdrive)[\\/]+[a-z])?[\\/]+(?:users|home)[\\/]+([^\\/]+)/i.exec(folder)?.slice(1) ?? []);

/**
 * Keys that nothing beside them tells, given where one was asked for: in words, by a question, by a field of a page, by
 * a prompt in a terminal. They are `known` from then on. What was typed where a password goes may be any word: that
 * is given back by the call that typed it.
 */
function* given(turns: readonly TurnView[], known: Set<string>): Generator<void, ReadonlyMap<string, string>> {
  const typed = new Map<string, string>();
  const learn = (asked: string, answer: unknown): void => {
    const key = typeof answer === 'string' ? keyGiven(asked, answer) : undefined;
    if (key !== undefined) known.add(key);
  };
  /** How what came before ended. */
  let last = '';
  for (const item of turns.flatMap((turn) => turn.items)) {
    if (item.kind === 'words' && item.who !== 'app') {
      const text = typedIn(item.parts);
      if (item.who === 'person') learn(last, text);
      last = lastLine(text);
    }
    for (const { id, tool, args, gate, result } of item.kind === 'work' ? item.calls.flatMap((call) => [...call.nested, call]) : []) {
      const { question, options, ref, text } = (args ?? {}) as Record<string, unknown>;
      const came = unframed(result?.text ?? '');
      if (tool === 'ask' && typeof question === 'string') learn(question, answersIn(came, options).words);
      if ((tool === 'browser.type' || tool === 'terminal.type') && typeof text === 'string' && text !== '') {
        const asked = tool === 'terminal.type' ? last : (gate?.about ?? '');
        // The page says it of a field, whatever it is called: `[e5 textbox "Name" value=(hidden)]`.
        const field = tool === 'browser.type' && typeof ref === 'string' ? came.split(`[${ref} `)[1]?.split(' value=')[1] : undefined;
        if (asksPassword(asked) || field?.startsWith('(hidden)') === true) typed.set(id, text);
        learn(typed.has(id) ? 'password' : asked, text);
      }
      last = lastLine(came);
      yield;
    }
  }
  return typed;
}

// ─── How a turn began ───

/** Why, in a few words; `aim`: what it was to do, where that stands only in what the program told the model, by what it is called here. */
interface Began {
  readonly why: string;
  readonly aim?: readonly [name: string, text: string];
}

/**
 * How a turn began that no words of a person or of the lead began: by what the record notes of it, and by the words of
 * the program that it began with (`session.ts`, `host.ts`, `goal.ts`, `crew.ts`, `hands/jobs.ts`).
 */
function beganBy({ by, again, continues, items }: TurnView, { words, hide }: Saying): Began | undefined {
  const { begins } = words;
  if (again !== undefined) return { why: begins.again(again) };
  if (by !== 'app' && by !== 'schedule') return undefined;
  // A conversation brought in from another app is handed over before them.
  const first = items.find((item) => item.kind !== 'words' || !textOf(item.parts).startsWith('A conversation brought in from '));
  const text = first?.kind === 'words' && first.who === 'app' ? textOf(first.parts) : '';
  const goal = /^The goal the person set: ([\s\S]*?)\nTurn \d+ of it\./.exec(text)?.[1];
  if (goal !== undefined) return { why: begins.goal(goalTurnOf(text)!), aim: [words.goal, hide(goal).trim()] };
  const task = /^A scheduled task(?: \([^)]*\))?\. No one is watching this run\. ([\s\S]*)$/.exec(text)?.[1];
  if (task !== undefined) return { why: begins.schedule, aim: [words.task, hide(task).trim()] };
  const check = /^A check of the server [^\n]*? No one is watching this run\. ([\s\S]*)$/.exec(text)?.[1];
  if (check !== undefined) return { why: begins.schedule, aim: [words.task, hide(check).trim()] };
  const gone = goneOnWith(text);
  if (gone !== undefined) return { why: begins[gone.set ? 'atTime' : 'goesOn'](gone.turn) };
  if (continues !== undefined) return { why: begins[/^sccode stopped at \S+ and started again at /.test(text) ? 'restarted' : 'goesOn'](continues) };
  if (text.startsWith('Background job ')) return { why: begins.job };
  const member = /^Member (.+?): \w/.exec(text)?.[1];
  return { why: member !== undefined ? begins.member(hide(member)) : by === 'schedule' ? begins.schedule : begins.itself };
}

// ─── What went with the words ───

/**
 * Someone's words, with what they brought along by its name, all of it in one line; texts among it stand under that, for
 * they are read nowhere else. What a name in the words stands for (`@…`) and what was noted of an element of a page are
 * for the model, and the picture of an element is told with it.
 */
function saidWith(parts: readonly Part[], { words, hide }: Saying): { readonly typed: string; readonly names: readonly string[]; readonly texts: readonly string[] } {
  const names: string[] = [];
  const texts: string[] = [];
  for (const [n, part] of parts.entries()) {
    if (part.type === 'file') names.push(inline(oneLine(hide(part.name || part.path.split(/[\\/]/).at(-1)!))));
    else if (part.type === 'image') {
      const before = parts[n - 1];
      if (before?.type === 'text' && before.name?.startsWith('element:') === true && /^element\.(?:png|jpg)$/.test(part.name ?? '')) continue;
      names.push(part.name ? inline(oneLine(hide(part.name))) : words.picture);
    } else if (part.type === 'text' && part.name !== undefined && !part.name.startsWith('@')) {
      const [, what, its] = /^element:(\S*) ?([\s\S]*)$/.exec(part.name) ?? [];
      if (what !== undefined) {
        names.push(plain(words.element(what, oneLine(hide(its!)))));
        continue;
      }
      const text = hide(unframed(part.text)).replace(/^(?:[ \t]*\n)+/, '').trimEnd();
      const [, kind, number] = /^(failed checks|review comments) #(\d+)$/.exec(part.name) ?? [];
      names.push(kind === undefined ? words.pasted(part.text.trim().split('\n').length) : `${words.handed[kind]!} · #${number!}`);
      if (text !== '') texts.push(text);
    }
  }
  return { typed: hide(typedIn(parts)).trim(), names, texts };
}

// ─── Steps ───

/** What all of an export is written with. Every text of the record goes through `hide` once, and before it is cut. */
interface Writing extends Saying {
  readonly person: Person;
  readonly known: ReadonlySet<string>;
  /** Passwords, by the call that typed each. */
  readonly typed: ReadonlyMap<string, string>;
}

/** What a call was on: a command, a file, code, a task; or its arguments. */
function onWhat({ id, args, argsText, nested }: CallView, { person, known, hide, typed }: Writing): string {
  const its = (args ?? {}) as Record<string, unknown>;
  if (typed.has(id)) return JSON.stringify({ ...its, text: MARK.key });
  // Typed by the calls of a script: in its code as well.
  const inside = nested.flatMap((call) => typed.get(call.id) ?? []);
  const out = inside.length === 0 ? hide : hidingOf(person, new Set([...known, ...inside]));
  for (const name of ['command', 'path', 'code', 'task', 'query', 'url', 'question']) if (typeof its[name] === 'string') return out(its[name]).trim();
  return out(argsText ?? JSON.stringify(its));
}

/** What came of something, to be shown; how far in its first line begins is kept. */
const outcomeIn = (text: string, { hide }: Writing, within = false): string => hide(withoutHalves(unframed(text), within)).replace(/^(?:[ \t]*\n)+/, '').trimEnd();
/** What came of it, as its hand said it. */
function saidOf({ tool, args, result }: CallView, writing: Writing): string {
  const { words } = writing;
  let text = result?.text ?? textOf(result?.parts);
  if (tool === 'ask' && result?.ok === true) {
    const { chosen, words: written } = answersIn(text, (args as { readonly options?: unknown } | undefined)?.options);
    text = [...chosen, written === ASK_SKIPPED ? words.skipped : written].filter((one) => one !== '').join('; ');
  } else if (text === ASK_NO_ONE) text = words.noOne;
  return outcomeIn(text, writing);
}

/** What came of something, for the line it is on; what is longer stands in a block under that. */
function cameTo({ end, text }: Came, words: Words, within: boolean): readonly [line: string, ...blocks: string[]] {
  const short = !text.includes('\n') && text.length <= WIDE;
  return [plain(short ? (end === undefined ? text.trim() : endSaid(end, words)) : (end?.what ?? '')), ...(short ? [] : [block(text, words, within)])];
}
/** A line for what was done and what came of it; what is longer than a line stands in blocks under it. */
function told(what: string, on: string, its: Came, words: Words, within: boolean): string {
  const long = on.includes('\n') || on.length > WIDE;
  const [outcome, ...more] = cameTo(its, words, within);
  const line = `${what}${on === '' ? '' : ` ${inline(long ? firstLine(on) : on)}`}${outcome === '' ? '' : ` — ${outcome}`}`;
  return [line, ...(long ? [block(on, words, within)] : []), ...more].join('\n\n');
}
/** The same in few words, for a line that is of something else too. */
const inShort = (what: string, on: string): string => (on === '' ? what : `${what} ${inline(cut(oneLine(firstLine(on)), ON))}`);

/** The to-do list as it was given: done, in progress, still to do. */
function listOf({ tool, args, result }: CallView, { words, hide }: Writing): string | undefined {
  const items = tool === 'todo' && result?.ok !== false ? itemsOf(eachIn(args, hide)) : undefined;
  if (items === undefined) return undefined;
  return items.length === 0 ? ` — ${words.cleared}` : items.map(({ text, state }) => `\n  - [${state === 'done' ? 'x' : ' '}] ${oneLine(text)}${state === 'doing' ? words.aside(words.going) : ''}`).join('');
}

/** A command the person ran themselves, as the steps are. */
function ran({ command, end }: OwnCommand, writing: Writing): string {
  const { words, hide } = writing;
  const text = hide(withoutHalves(end?.text ?? '')).trimEnd();
  const came = end === undefined ? { end: { what: words.nothing, why: '' }, text } : cameOf({ tool: 'shell', nested: [], result: { ok: end.ok, lost: end.lost === true, stopped: end.stopped !== undefined } }, text, writing, false);
  return told(`**${words.ran}${words.colon.trimEnd()}**`, hide(command).trim(), came, words, false);
}

// ─── The whole ───

/** The text of an export, written a little at a time: between two pieces of it whoever has it written may do something else. */
function* written(lines: readonly Line[], title: string, language: Language, about: ExportAbout): Generator<void, string> {
  const words = WORDS[language];
  const head = lines.find((line) => line.kind === 'session');
  const { turns } = transcript(lines);
  const own = commandsOn(lines);
  const asked = askedIn(lines);
  const endings = endingsIn(lines);

  const known = new Set<string>();
  const person: Person = { ...about.person, names: [...(about.person?.names ?? []), ...(head === undefined ? [] : accountIn(head.project))] };
  const hide = hidingOf(person, known);
  const writing: Writing = { words, person, known, hide, typed: yield* given(turns, known) };
  const model = (label: string): string => hide(modelSaid(label, words));

  /** The title, and what the session was done with, a line each. */
  const top = (): string[] => {
    const first = turns.flatMap((turn) => turn.items).find((item) => item.kind === 'words' && (item.who === 'person' || item.who === 'lead'));
    const from = head?.from ?? undefined;
    const said = first?.kind === 'words' ? saidWith(first.parts, { words, hide: (text) => text }) : undefined;
    const called = [
      // One that was cut short may end in the middle of a key.
      title.endsWith('…') ? title.replace(/[!-~]*…$/, '…').replace(/^…$/, '') : title,
      said?.typed ?? '',
      said?.texts[0] ?? '',
      from !== undefined && 'imported' in from ? (from.title ?? '') : '',
    ];
    const out = [`# ${called.map((one) => firstLine(hide(one))).find((one) => one !== '') ?? words.untitled}`, ''];
    const say = (name: string, value = ''): void => {
      if (value !== '') out.push(`- ${name}${words.colon}${value}`);
    };

    say(words.version, about.version === undefined ? undefined : `sccode ${about.version}`);
    const { system, arch, model: made, chip, memory } = about.machine ?? {};
    const runs = system === undefined ? arch : `${system}${arch === undefined ? '' : words.aside(arch)}`;
    say(words.system, [runs, made, chip, memory === undefined ? undefined : words.memory(memory)].filter((one) => one !== undefined).join(words.comma));
    if (about.model !== undefined && about.model !== '') say(words.model, about.host === undefined ? model(about.model) : words.on(model(about.model), hide(about.host)));
    say(words.mode, about.mode === undefined ? undefined : words.modes[about.mode]);
    if (head === undefined) return out;

    say(words.project, inline(hide(head.project)));
    const [day, time] = byTheClock(head.at);
    const last = turns.at(-1);
    const until = [...(last === undefined ? [] : [last.ended ?? lines.at(-1)!.at]), ...own.slice(-1).map((one) => one.end?.at ?? one.at)].sort().at(-1);
    const [untilDay, untilTime] = byTheClock(until ?? head.at);
    say(words.time, until === undefined ? `${day} ${time}` : words.span(`${day} ${time}`, untilDay === day ? untilTime : `${untilDay} ${untilTime}`, took(head.at, until, language)));
    if (turns.length > 0) {
      const used = usedIn(turns.flatMap(({ n }) => asked.questions.get(n) ?? []));
      const undone = asked.turns - turns.length;
      const all = [words.turns(turns.length), words.steps(turns.reduce((n, turn) => n + turn.steps, 0)), ...(used.came + used.out === 0 ? [] : [words.tokens(counted(used.came + used.out, language), used.near)]), ...(used.hit === undefined ? [] : [words.hit(used.hit)])];
      say(words.used, `${all.join(words.comma)}${undone > 0 ? words.aside(words.undone(undone)) : ''}`);
    }
    say(words.id, head.id);
    if (from !== undefined) say(words.from, 'imported' in from ? words.imported(hide(from.imported)) : words.forked(from.session, from.turn));
    return out;
  };

  /** What did not get done, then the turns. */
  function* body(): Generator<void, string[]> {
    const out: string[] = [];
    const undone: string[] = [];
    const from = head?.at ?? lines[0]?.at ?? '';
    const notDone = (where: string, at: string | undefined, what: string, end: End): void => void undone.push(row([where, at === undefined ? words.noTime : timeBeside(at, from), what, capital(end.what), plain(cut(end.why, WHY))]));

    /** The model last asked, for as far as it is written. */
    let had: string | undefined;
    const switched = (label: string): string[] => {
      const [was, now] = [had, model(label)];
      had = now;
      return was === undefined || was === now ? [] : [`*${words.switched(plain(was), plain(now))}*`, ''];
    };
    /** What there is to say of the models asked in a turn, up to a line of the record: that it is another than before, or stands in for the session's own. */
    const modelsOf = (n: number): ((line: number) => string[]) => {
      const notes = [
        ...(asked.models.get(n) ?? []).map(({ line, label }) => ({ line, said: () => switched(label) })),
        ...(asked.questions.get(n) ?? []).flatMap(({ line, standIn, finish }) => {
          // One that found the conversation too long answered nothing: the question after it says so.
          if (standIn?.error === undefined || finish === 'full') return [];
          const { of, by, why, error } = standIn;
          const said = words[UNANSWERED.has(finish) ? 'neither' : 'stoodIn'];
          return [{ line, said: () => [`*${said(plain(model(of)), plain(failureSaid(why, firstLine(hide(error)), words)), plain(model(by)))}*`, ''] }];
        }),
      ].sort((a, b) => a.line - b.line);
      return (line) => notes.splice(0, notes.filter((note) => note.line < line).length).flatMap((note) => note.said());
    };
    function* ownOf(n: number): Generator<void> {
      for (const one of own) {
        if (one.turn !== n) continue;
        out.push(ran(one, writing), '');
        yield;
      }
    }

    const nameOf = (tool: string): string => words.tools[tool] ?? inline(hide(tool));
    /** Under a step, how what it left at work ended; `named`: what that was, where it was not the step itself. */
    const endedLater = ({ call, at, how }: Ending, near: string, where: string, what: string, named: string | undefined): void => {
      const its = laterSaid(how, call.tool, how.end === 'failed' ? outcomeIn(how.text, writing, how.within) : '', words);
      const [outcome, ...more] = cameTo(its, words, true);
      const line = `- ${[...(at === undefined ? [] : [timeBeside(at, near)]), ...(named === undefined ? [] : [`${named} —`]), outcome].join(' ')}`;
      out.push([line, ...more].join('\n\n').split('\n').map((one) => (one === '' ? '' : `  ${one}`)).join('\n'));
      // What the agent ended itself it was done with.
      if (how.end !== 'done' && !(how.end === 'stopped' && how.by === 'agent')) notDone(where, at, named ?? what, its.end);
    };

    /** The goal as last told: it is the same from turn to turn. */
    let aimed: string | undefined;
    yield* ownOf(0);
    for (const turn of turns) {
      const goesOn = about.running !== false && turn === turns.at(-1) && turn.state === 'running';
      const modelsTo = modelsOf(turn.n);
      const { why, aim: [name, text] = [] } = beganBy(turn, writing) ?? {};
      out.push(`## ${[words.turn(turn.n), timeBeside(turn.started, from), ...(turn.ended === undefined ? [] : [took(turn.started, turn.ended, language)]), ...(why === undefined ? [] : [plain(why)])].join(' · ')}`, '');
      if (name !== undefined && text !== '' && text !== aimed) out.push(under(name, [closed(text!)], words), '');
      aimed = text ?? aimed;
      let k = 0;
      for (const item of turn.items) {
        if (item.kind === 'work') {
          for (const [n, call] of item.calls.entries()) {
            const said = modelsTo(asked.steps.get(call.id) ?? item.line);
            if (said.length > 0) out.push(...(n === 0 ? [] : ['']), ...said);
            k += 1;
            const [at, where] = [call.began ?? turn.started, words.at(turn.n, k)];
            const name = nameOf(call.tool);
            const [on, list, came] = [onWhat(call, writing), listOf(call, writing), cameOf(call, saidOf(call, writing), writing, goesOn)];
            const what = list === undefined ? inShort(name, on) : name;
            out.push(`- ${String(turn.n)}.${String(k)} ${timeBeside(at, turn.started)} ${list === undefined ? told(name, on, came, words, true) : `${name}${list}`}`);
            if (came.end !== undefined && came.end.open !== true) notDone(where, at, what, came.end);
            yield;
            for (const ending of endings.get(call.id) ?? []) {
              const { call: its } = ending;
              endedLater(ending, turn.started, where, what, its.id === call.id ? undefined : inShort(nameOf(its.tool), onWhat({ ...its, args: its.args, nested: [] }, writing)));
              yield;
            }
          }
          out.push('');
          continue;
        }
        out.push(...modelsTo(item.line));
        if (item.kind === 'handoff') out.push(`**${words.handoff}${words.colon.trimEnd()}**`, '', ...closed(hide(item.note).trim()).split('\n').map((line) => (line === '' ? '>' : `> ${line}`)), '');
        // A handoff still being written is no part of what was said.
        else if (item.kind === 'words' && item.who !== 'app' && item.handoff !== true) {
          const { typed, names, texts } = saidWith(item.parts, writing);
          const all = [...(typed === '' ? [] : [closed(typed)]), ...(names.length === 0 ? [] : [`*${words.attached}${words.colon}${names.join(words.and)}*`]), ...texts.map((text) => block(text, words, false))];
          if (all.length > 0) out.push(under(words[item.who], all, words), '');
        }
      }
      out.push(...modelsTo(Infinity));

      const end = turnEnd(turn, cut(oneLine(hide(turn.error ?? '')), WIDE), words, goesOn);
      if (end.open !== true && end.what !== words.done) notDone(words.turn(turn.n), turn.ended ?? turn.started, words.whole, end);
      const used = usedIn(asked.questions.get(turn.n) ?? []);
      const spent = [words.asked(used.asked), ...(used.came === 0 ? [] : [words.came(counted(used.came, language), used.near, used.hit)]), ...(used.out === 0 ? [] : [words.wrote(counted(used.out, language), used.near)])].join(words.comma);
      out.push(`*${[capital(plain(endSaid(end, words))), ...(used.asked === 0 ? [] : [spent])].join(words.stop)}*`, '');
      yield* ownOf(turn.n);
      yield;
    }
    // Changed since, and nothing asked of it yet.
    if (had !== undefined && about.model !== undefined && about.model !== '') out.push(...switched(about.model));
    return undone.length === 0 ? out : [`## ${words.notDone}`, '', row(words.heads), row(words.heads.map(() => '---')), ...undone, '', ...out];
  }

  const before = known.size;
  let [above, below] = [top(), yield* body()];
  // A key said by its name further on may stand alone before that: known by now, it is found there as well.
  if (known.size > before) [above, below] = [top(), yield* body()];

  const hidden = { key: 0, link: 0, ip: 0, name: 0 };
  /** With words in the place of what was taken out, which is counted: none of it goes on from one piece to the next. */
  const shown = (piece: string): string => {
    const its = readable(piece);
    for (const kind of Object.keys(hidden) as (keyof Hidden)[]) hidden[kind] += its.hidden[kind];
    return its.text;
  };
  const first = shown(above.join('\n'));
  const pieces: string[] = [];
  for (const piece of below) {
    pieces.push(shown(piece));
    yield;
  }
  const places = (Object.keys(words.kinds) as (keyof Hidden)[]).flatMap((kind) => (hidden[kind] === 0 ? [] : [words.places(words.kinds[kind], hidden[kind])]));
  return [first, `- ${words.hidden}${words.colon}${places.length === 0 ? words.noneHidden : `${places.join(words.comma)}${words.aside(words.byForm)}`}`, '', pieces.join('\n')].join('\n');
}

/** The session's record as Markdown, `# ` and its title on the first line; `title`: what it is listed as, else its first words. */
export function exportMarkdown(lines: readonly Line[], title = '', language: Language = 'en', about: ExportAbout = {}): string {
  const work = written(lines, title, language, about);
  for (;;) {
    const piece = work.next();
    if (piece.done === true) return piece.value;
  }
}

/** Lets whatever else waits have its turn. */
export const othersGoOn = (): Promise<void> => new Promise((done) => setImmediate(done));
/** So long at a time (ms): a long session takes seconds, and whoever writes it has others to answer. */
const SLICE_MS = 10;
/** The same text, `rest` waited for after each `slice` ms of the work. `lines` are to stay as they are until it is there. */
export async function exportInSlices(lines: readonly Line[], title = '', language: Language = 'en', about: ExportAbout = {}, rest = othersGoOn, slice = SLICE_MS): Promise<string> {
  const work = written(lines, title, language, about);
  let since = performance.now();
  for (;;) {
    const piece = work.next();
    if (piece.done === true) return piece.value;
    if (performance.now() - since < slice) continue;
    await rest();
    since = performance.now();
  }
}
