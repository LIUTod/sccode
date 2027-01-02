/**
 * What the program says to the model when it asks for a handoff (`session.ts`): when working memory is nearly full, and
 * when the person asks for it now. Here on their own, so a face can tell such a request in the record (`transcript.ts`).
 * And what stands beside the handoff from the record itself (`carried`): what a retelling loses.
 */

import type { Line, Message, Part, Source } from '@sccode/home/format';

import { itemsOf } from './todo.ts';
import { messageTokens, roughTokens } from './tokens.ts';
import { chainOf } from './undo.ts';
import { ASK_SKIPPED } from './words.ts';

/** Before the next question once so much of the window is used: never earlier than at this share of it, never later than at that, and in between so that there is room left to go on in. */
const [EARLIEST, LATEST, LEFT] = [0.8, 0.9, 32_768];
/** The tokens at which the model is asked for a handoff. */
export const roomIn = (window: number): number => Math.round(Math.max(window * EARLIEST, Math.min(window * LATEST, window - LEFT)));

const NEARLY_FULL =
  'Your working memory is nearly full. Write a handoff for yourself to carry on from: what the person asked, what was decided, what you have done and found, what did not work, what is left, and anything you would need to know. Answer with the handoff only, without calling tools. ';
/** What the program says to the model when its working memory is nearly full. */
export const HANDOFF = `${NEARLY_FULL}What the person said and the last steps stay beside it word for word, as far as there is room; everything else before it will be set aside. The whole record stays on disk, and recall finds anything in it.`;
/** The same in older records, from when the person's words were not named, and from when no step was kept. */
const HANDOFFS_BEFORE = ['Everything before it but the last steps, where they are short, will be set aside', 'Everything before it will be set aside'].map((what) => `${NEARLY_FULL}${what}; the whole record stays on disk, and recall finds anything in it.`);

/** What the program says to the model when the person asks for its working memory to be set aside now. */
const ASKED =
  'The person asked for your working memory to be set aside now. Write a handoff for yourself to carry on from: what the person asked, what was decided, what you have done and found, what did not work, what is left, and anything you would need to know. ' +
  'Answer with the handoff only, without calling tools. ';
export const HANDOFF_ASKED = `${ASKED}What the person said stays beside it word for word, as far as there is room; everything else before it will be set aside. The whole record stays on disk, and recall finds anything in it.`;
/** The same in older records. */
const ASKED_BEFORE = `${ASKED}Everything before it will be set aside; the whole record stays on disk, and recall finds anything in it.`;

/** The same in older records, from when a model whose window the conversation was over was taken only after the one before had written this. */
export const HANDOFF_SMALLER =
  'The person chose another model to go on from here, and this conversation is too long for it. Write a handoff for it to carry on from: what the person asked, what was decided, what you have done and found, what did not work, what is left, and anything it would need to know. ' +
  'Answer with the handoff only, without calling tools. Everything before it but the last steps, where they are short, will be set aside; the whole record stays on disk, and recall finds anything in it.';

/** The same, with what the person said to keep: their words, given as theirs. */
export const handoffAsked = (words?: string): string => (words === undefined || words.trim() === '' ? HANDOFF_ASKED : `${HANDOFF_ASKED}\nThe person said of it: ${words.trim()}`);

/** As older records have it, from when neither what was decided nor what did not work was named. */
const asBefore = (request: string): string => request.replace('what was decided, ', '').replace('what did not work, ', '');
/** Whether the program's words are the request made when another model was chosen. */
export const forSmaller = (text: string): boolean => text === HANDOFF_SMALLER || text === asBefore(HANDOFF_SMALLER);
/** Whether the program's words are such a request, and why it asked. */
export const handoffRequest = (text: string): 'full' | 'asked' | undefined => {
  const is = (request: string): boolean => text === request || text === asBefore(request);
  const asked = [HANDOFF_ASKED, ASKED_BEFORE];
  return [HANDOFF, ...HANDOFFS_BEFORE].some(is) ? 'full' : asked.some(is) || forSmaller(text) || asked.flatMap((request) => [request, asBefore(request)]).some((request) => text.startsWith(`${request}\n`)) ? 'asked' : undefined;
};

/** What was done last stays word for word beside a handoff, within this many tokens and this part of the window. */
const KEPT_TOKENS = 20_000;
const KEPT_PART = 8;

/**
 * Where the messages kept as they are begin: whole steps from the end (what the model said, its calls and their
 * results), or what was said between them, never the program's words first. `since`: only those after it are this
 * stretch's own. `pictures`: false where they may be what did not fit. Undefined when even the last step is larger.
 */
export function keptFrom(messages: readonly Message[], window: number, since: Source | undefined, session: string, pictures: boolean): number | undefined {
  let left = Math.min(KEPT_TOKENS, window / KEPT_PART);
  let from: number | undefined;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i]!;
    const { source } = message;
    if (source.session !== session || (since?.session === session && source.line <= since.line)) break;
    left -= messageTokens(message);
    if (left < 0 || (!pictures && message.parts.some((part) => part.type === 'image'))) break;
    if (message.role === 'assistant' || (message.role === 'user' && message.who !== 'app')) from = source.line;
  }
  return from;
}

/** Results the model has not answered to yet may take this part of the window: set aside, it would only ask for them again. */
const UNANSWERED_PART = 4;

/**
 * The last step, where its results are too large to be kept among the last steps and the model has not answered to
 * them yet: from where it is kept, and which of its results there is no room for (`without`). In the order of the
 * calls, each whole or not at all. `keptFrom` says the rest. Undefined when there is no such step, or when its words
 * and its calls alone leave no room.
 */
export function unanswered(messages: readonly Message[], window: number, since: Source | undefined, session: string, pictures: boolean): { readonly from: number; readonly without: readonly Result[] } | undefined {
  const at = messages.findLastIndex((message) => message.role === 'assistant');
  const [asked, ...after] = messages.slice(Math.max(at, 0));
  const results = after.filter((message) => message.role === 'tool');
  if (asked?.role !== 'assistant' || results.length === 0) return undefined;
  const from = asked.source.line;
  if (asked.source.session !== session || (since?.session === session && from <= since.line)) return undefined;
  if ((keptFrom(messages, window, since, session, pictures) ?? Infinity) <= from) return undefined;
  let left = window / UNANSWERED_PART - messageTokens(asked) - after.reduce((sum, message) => sum + (message.role === 'tool' ? 0 : messageTokens(message)), 0);
  if (left < 0) return undefined;
  const without = results.filter((result) => {
    const size = messageTokens(result);
    if (size > left || (!pictures && result.parts.some((part) => part.type === 'image'))) return true;
    left -= size;
    return false;
  });
  return { from, without };
}

type Result = Extract<Message, { role: 'tool' }>;

/** What stands in the place of a result there was no room for; `records`: the record it is in, its lines counted from one as files are read. */
export function setAsideHere(result: Result, records: string): string {
  const files = result.parts.flatMap((part) => (part.type === 'image' || part.type === 'file' ? [part.path] : []));
  return `[Set aside with what came before, for there was no room for it here: this result, about ${Math.ceil(messageTokens(result)).toLocaleString('en-US')} tokens. It is whole in line ${String(result.source.line + 1)} of ${records}${files.length === 0 ? '' : `; its files: ${files.join(', ')}`}.]`;
}

/** What the program says when the answer to it held a call: the words beside one are most often what it was about to do. */
export const NO_HANDOFF = 'There is no handoff yet: that answer held a call, which was not run. The handoff is the whole of your answer to this; nothing you said of it before is kept.';

/** Of the conversation told in short: a call's arguments and a result, each at most this many characters. */
const CALL_CHARACTERS = 500;
const RESULT_CHARACTERS = 2_000;
/** Never half of a character that takes two. */
const wholeCharacters = (text: string): string => text.replace(/^[\udc00-\udfff]|[\ud800-\udbff]$/g, '');
/** A text whole, or its start and its end, with how much is between them. */
const ends = (text: string, most: number): string => (text.length <= most ? text : `${wholeCharacters(text.slice(0, most * 0.7))}\n[… ${(text.length - most).toLocaleString('en-US')} characters …]\n${wholeCharacters(text.slice(-most * 0.3))}`);
const SAID_BY = { person: 'the person', lead: 'the lead agent', app: 'sccode' } as const;
/** What was said, pictures and files by name; no thinking. */
export const inWords = (parts: readonly Part[]): string => parts.flatMap((part) => (part.type === 'text' ? [part.text] : part.type === 'think' ? [] : [`[${part.type}: ${part.name ?? part.path}]`])).join('\n').trim();

/** One message in short, or undefined when nothing of it is left. */
function inShort(message: Message): string | undefined {
  const text = inWords(message.parts);
  if (message.role === 'user') return text === '' ? undefined : `[${SAID_BY[message.who]}] ${text}`;
  if (message.role === 'tool') return `[result${message.ok ? '' : ', failed'}] ${ends(text, RESULT_CHARACTERS)}`;
  const said = [...(text === '' ? [] : [`[you] ${text}`]), ...message.calls.map((call) => `[you called ${call.tool}] ${ends(call.argsText ?? JSON.stringify(call.args ?? {}), CALL_CHARACTERS)}`)];
  return said.length === 0 ? undefined : said.join('\n');
}

/**
 * The conversation in short, within `most` tokens, for a handoff to be written of one that no longer fits: the words
 * of both, each call and its result cut, no thinking, pictures and files by name. The oldest is left out first, and
 * that is said; `noted`: the first message is the handoff before this one, which holds all before it, and stays.
 */
export function retold(messages: readonly Message[], most: number, noted = false): string {
  const short = messages.flatMap((message) => inShort(message) ?? []).map((text) => shortened(text, most / ONE_PART));
  const first = noted ? short.slice(0, 1) : [];
  const rest = short.slice(first.length);
  let left = most - first.reduce((sum, text) => sum + roughTokens(text), 0);
  let from = rest.length;
  while (from > 0 && (left -= roughTokens(rest[from - 1]!) + 1) >= 0) from -= 1;
  const without = from === 0 ? '' : ` ${noted ? 'After the first, the' : 'The'} oldest ${from.toLocaleString('en-US')} of its ${short.length.toLocaleString('en-US')} messages are left out.`;
  return [`The conversation so far, in short: as it stands it no longer fits. Thinking is left out, arguments and results are cut, pictures and files stand by name.${without}`, ...first, ...rest.slice(from)].join('\n\n');
}

/** Of the words of a turn, at most this many characters are told again, in a window too small for that fewer, and never fewer than the least: of what began it the start, and of what came after it the newest, each at most a part of them. */
const [WORDS_LEAST, WORDS_CHARACTERS] = [4_000, 16_000];
const WORDS_PART = 8;
const LATER_PART = 4;
const charactersOfTurn = (window: number): number => Math.round(Math.max(WORDS_LEAST, Math.min(WORDS_CHARACTERS, window / WORDS_PART)));

/**
 * What the person said in the turns before it is told again within this many tokens, and within this part of the
 * model's window: a conversation goes on for months, and each handoff is written from the one before it, while these
 * are their own words every time. Each question until the next handoff carries them, from the service's cache.
 */
export const SAID_TOKENS = 20_000;
const SAID_PART = 12;
const roomForSaid = (window: number): number => Math.min(SAID_TOKENS, window / SAID_PART);
/** One message takes at most this part of that; of a longer one, the start. And of what there is no room for, the first ones stay, within this part: what it all began with. */
const ONE_SAID = 10;
const FIRST_SAID = 8;

/** In a telling of other things, one of them takes at most this part of the room; of a longer one, the start. */
export const ONE_PART = 4;

/** Words said to the model in a turn by someone: the person, a lead agent, the program. */
interface Words {
  readonly turn: number;
  readonly at: string;
  readonly who: string;
  readonly text: string;
  /** Said with an answer: to a question of the model's, or with a no to a call. */
  readonly answer?: true;
}

/** What was said to the model in these turns, in order. */
function heardIn(lines: readonly Line[], turns: readonly number[]): Words[] {
  const heard: Words[] = [];
  const calls = new Map<string, { readonly tool: string; readonly args?: unknown }>();
  let turn: number | undefined;
  let led = false;
  for (const line of lines) {
    if (line.kind === 'turn-start') [turn, led] = [line.n, line.by === 'lead'];
    if (line.kind === 'call') calls.set(line.id, line);
    // What the person decided on a card is theirs as much as what they typed. In a member's session the words told again are its lead's.
    if (turn !== undefined && turns.includes(turn) && !led) {
      const call = line.kind === 'result' || line.kind === 'gate' ? calls.get(line.call) : undefined;
      if (line.kind === 'result' && call?.tool === 'ask' && line.ok && line.text !== undefined && line.text !== ASK_SKIPPED) heard.push({ turn, at: line.at, who: 'person', text: `(asked: ${String((call.args as { question?: unknown } | undefined)?.question ?? '')}) ${line.text}`, answer: true });
      if (line.kind === 'gate' && call !== undefined && line.by === 'person' && line.words !== undefined && line.words.trim() !== '') heard.push({ turn, at: line.at, who: 'person', text: `(${line.allow ? 'allowing' : 'refusing'} ${call.tool} ${ends(JSON.stringify(call.args ?? {}), ABOUT_CHARACTERS)}) ${line.words.trim()}`, answer: true });
    }
    if (line.kind !== 'said' || line.who === 'agent' || turn === undefined || !turns.includes(turn)) continue;
    const text = (line.text ?? (line.parts ?? []).flatMap((part) => (part.type === 'text' ? [part.text] : 'path' in part ? [`[${part.type}: ${part.path}]`] : [])).join('\n')).trim();
    if (text !== '') heard.push({ turn, at: line.at, who: line.who, text });
  }
  return heard;
}

/** Whose words these are: a member's session has its lead's. */
const whose = (words: readonly Words[]): string => (words.some((one) => one.who === 'person') ? 'the person' : 'the lead agent');

/** What was said in one turn, in order: whole, or within `most` characters what began it by its start, and the newest of what came after. */
function toldOfTurn(words: readonly Words[], most: number): string {
  const whole = words.map((one) => one.text).join('\n\n');
  const [first, ...later] = words.map((one) => one.text);
  if (first === undefined || later.length === 0 || whole.length <= most) return whole.slice(0, most);
  const part = most / LATER_PART;
  const cut = (text: string, most: number): string => (text.length <= most ? text : `${wholeCharacters(text.slice(0, most))}\n[… ${(text.length - most).toLocaleString('en-US')} more characters; recall finds the rest]`);
  const kept: string[] = [];
  let left = most - Math.min(first.length, part);
  for (const text of later.toReversed()) {
    const its = cut(text, part);
    if (its.length > left) break;
    left -= its.length;
    kept.unshift(its);
  }
  const between = later.length - kept.length;
  return [cut(first, Math.min(first.length, part) + left), ...(between === 0 ? [] : [`[… ${String(between)} more messages; recall finds them]`]), ...kept].join('\n\n');
}

/** A message whole, or its start when it takes more than `most` tokens, and how much more there is. */
export function shortened(text: string, most: number): string {
  if (roughTokens(text) <= most) return text;
  let start = '';
  let size = 0;
  for (const character of text) {
    size += roughTokens(character);
    if (size > most) break;
    start += character;
  }
  return `${start}\n[… ${(text.length - start.length).toLocaleString('en-US')} more characters; recall finds the rest]`;
}

/** Of the call a no was said to, so many characters. */
const ABOUT_CHARACTERS = 160;
/** So many of the skills it had read are named after a handoff. */
const SKILLS_TOLD = 3;

/** The day it was here when something was said. */
const dayOf = (at: string): string => new Date(at).toLocaleDateString('sv');
/** Whether they were said on more days than one (`today` counts as one). */
const ofMoreDays = (words: readonly Words[], today: string): boolean => words.some((one) => dayOf(one.at) !== today);
/** Each with its turn, a day's under its date where they are of more than one. */
const byDay = (words: readonly Words[], today: string, told: (one: Words) => string): string[] => {
  const dated = ofMoreDays(words, today);
  return words.map((one, i) => `${dated && (i === 0 || dayOf(words[i - 1]!.at) !== dayOf(one.at)) ? `${dayOf(one.at)}\n` : ''}[turn ${String(one.turn)}] ${told(one)}`);
};

/**
 * Of what was said in earlier turns, what fits within `most` tokens: the first ones and the newest, in the order they
 * were said, with how many are between them and the file that has every one of them (`all`). Undefined when none fits.
 */
function earlierWords(words: readonly Words[], most: number, today: string, all: string | undefined): string | undefined {
  const told = byDay(words, today, (one) => shortened(one.text, most / ONE_SAID));
  const size = told.map(roughTokens);
  let left = most;
  const take = (i: number, room: number): boolean => {
    if (size[i]! > Math.min(left, room)) return false;
    left -= size[i]!;
    return true;
  };
  let first = 0;
  let last = told.length;
  if (size.reduce((sum, one) => sum + one, 0) <= most) first = last;
  // The one it all began with has the room of any; those after it stay while they are short.
  else if (take(0, most)) for (first = 1; first < last && take(first, left - most * (1 - 1 / FIRST_SAID)); ) first += 1;
  while (last > first && take(last - 1, left)) last -= 1;
  const without = last - first;
  if (without === told.length) return undefined;
  const cut = words.some((one) => roughTokens(one.text) > most / ONE_SAID);
  const where = all === undefined ? 'recall finds the others' : `every one of them, whole, is in ${all}`;
  const head = without > 0 ? ` (${String(told.length - without)} of ${String(told.length)} messages; ${where})` : cut && all !== undefined ? ` (each whole in ${all})` : '';
  // The one its day stands over may be among those left out.
  const day = (i: number): string => dayOf(words[i]!.at);
  if (without > 0 && last < told.length && ofMoreDays(words, today) && day(last - 1) === day(last) && (first === 0 || day(first - 1) !== day(last))) told[last] = `${day(last)}\n${told[last]!}`;
  const between = without > 0 && first > 0 ? [`[… ${String(without)} more, turns ${String(words[first]!.turn)} to ${String(words[last - 1]!.turn)} …]`] : [];
  return `What ${whose(words)} said in earlier turns, word for word${head}:\n${[...told.slice(0, first), ...between, ...told.slice(last)].join('\n\n')}`;
}

/** Every word said to the model by the person (or its lead) in the turns the conversation stands on, for a file it can read; '' when there is none. */
export function allSaid(lines: readonly Line[]): string {
  const start = lines.findLast((line) => line.kind === 'turn-start');
  const words = start?.kind !== 'turn-start' ? [] : heardIn(lines, chainOf(lines, start.n)).filter((one) => one.who !== 'app');
  return words.length === 0 ? '' : `${byDay(words, '', (one) => one.text).join('\n\n')}\n`;
}

/**
 * What the model goes on with besides its handoff, told from the record when its memory was set aside, for a handoff
 * retells it: what the person said in earlier turns, the newest of it; the words the turn is about, exactly as they were
 * said (with them goes the language they were in, and what was asked for in passing); and the steps it last showed the
 * person, when some are left. Worked out from the whole record each time, so that nothing is told twice or lost at the
 * handoff after this one. `until`: the lines before it are set aside; what stands after them is not told again.
 * `all`: the file with every word of the person's (`allSaid`).
 * Undefined when there is none of these.
 */
export function carried(lines: readonly Line[], until: number, window = Infinity, all?: string): string | undefined {
  const aside = lines.filter((line) => line.line < until);
  const start = lines.findLast((line) => line.kind === 'turn-start');
  if (start?.kind !== 'turn-start') return undefined;
  // A turn that carries on another, or asks it again, is about the words of that one.
  const about = [start.n, ...[start.continues, start.again].filter((n) => n !== undefined)];
  const heard = heardIn(aside, about);
  const theirs = heard.filter((one) => one.who !== 'app');
  // A turn no one spoke in (a schedule, a goal) is about the program's words that began it.
  const began = !theirs.some((one) => one.answer !== true) && (start.by === 'schedule' || start.by === 'app') ? heard.filter((one) => one.who === 'app').slice(0, 1) : [];
  const parts: string[] = [];
  const before = heardIn(aside, chainOf(lines, start.n).filter((n) => !about.includes(n))).filter((one) => one.who !== 'app');
  const earlier = before.length === 0 ? undefined : earlierWords(before, roomForSaid(window), dayOf(start.at), all);
  if (earlier !== undefined) parts.push(earlier);
  for (const [what, words] of [['What this turn began with', began], [`What ${whose(theirs)} said in this turn before that`, theirs]] as const) {
    if (words.length === 0) continue;
    const most = charactersOfTurn(window);
    const cut = words.length === 1 && words[0]!.text.length > most;
    parts.push(`${what}, word for word${cut ? ` (its first ${most.toLocaleString('en-US')} characters; ${all === undefined || words === began ? 'recall finds the rest' : `the whole is in ${all}`})` : ''}:\n${toldOfTurn(words, most)}`);
  }
  const shown = lines.findLast((line) => line.kind === 'call' && line.tool === 'todo' && itemsOf(line.args) !== undefined);
  const items = (shown?.kind === 'call' && (shown.line < until || shown.parent !== undefined) ? itemsOf(shown.args) : undefined) ?? [];
  if (items.some((item) => item.state !== 'done')) parts.push(`The steps as you last showed them to the person (todo):\n${items.map((item) => `- ${item.state}: ${item.text}`).join('\n')}`);
  const skills = skillsReadIn(aside, lines);
  if (skills.length > 0) parts.push(`Skills you had read: ${skills.join(', ')}`);
  return parts.length === 0 ? undefined : parts.join('\n\n');
}

/** The skills read lately in what is set aside, and not again after it: their files, which say the rest. */
function skillsReadIn(aside: readonly Line[], lines: readonly Line[]): readonly string[] {
  const read = (from: readonly Line[]): string[] =>
    from.flatMap((line) => {
      const path = line.kind === 'call' && line.tool === 'read' ? (line.args as { path?: unknown } | undefined)?.path : undefined;
      return typeof path === 'string' && /[\\/]SKILL\.md$/i.test(path) ? [path] : [];
    });
  const still = new Set(read(lines.slice(aside.length)));
  return [...new Set(read(aside).toReversed())].filter((path) => !still.has(path)).slice(0, SKILLS_TOLD);
}
