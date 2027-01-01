/**
 * What a key asks for, read from the lock's own words (`hands/lock/lock.ts`, the reasons it gives; `hands/lock/rules.ts`,
 * `describeRule`), so the card in the input can say it in the window's language. Words it does not know
 * stay as the lock wrote them.
 */

import { tellingLine } from '@sccode/session/words';

export type KeyWhat = 'join' | 'server' | 'server-adds' | 'server-joins' | 'outward-there' | 'run' | 'unread' | 'read' | 'write' | 'write-outside' | 'write-folder' | 'seed' | 'note' | 'type' | 'outward' | 'unconfined' | 'unconfined-terminal' | 'page' | 'network' | 'unattended' | 'service-adds' | 'service-changes' | 'service-removes' | 'service' | 'services' | 'services-changed' | 'read-keys' | 'write-keys' | 'print-keys' | 'home' | 'other';

const REASONS: readonly (readonly [string, KeyWhat])[] = [
  ['write outside the project: ', 'write-outside'],
  ['write in a folder outside the project: ', 'write-folder'],
  ['change lines of your seed that the person wrote: ', 'seed'],
  ["let go of a note that is the person's: ", 'note'],
  ['type into a program: ', 'type'],
  ['reaches beyond this computer: ', 'outward'],
  ['reaches beyond the server: ', 'outward-there'],
  ['changes more of the server than the project: ', 'server'],
  ['run without the lock: ', 'unconfined'],
  ['open a terminal without the lock: ', 'unconfined-terminal'],
  ['run while read-only, and nothing would stop it writing: ', 'run'],
  ['cannot be taken back: ', 'run'],
  ['run: ', 'run'],
  ['run in a terminal, whose line does not show all that was typed: ', 'unread'],
  ['read: ', 'read'],
  ['read a file that holds keys: ', 'read-keys'],
  ['write a file that holds keys: ', 'write-keys'],
  ['print a file that holds keys: ', 'print-keys'],
  ["names sccode's own folder, and nothing would stop it there: ", 'home'],
  ['write: ', 'write'],
  ['act on a page: ', 'page'],
  ['reach the network: ', 'network'],
  ['set up work that runs when no one is watching: ', 'unattended'],
  ["start the outside services this project's .mcp.json names, changed since the person said yes: ", 'services-changed'],
  ["start the outside services this project's .mcp.json names: ", 'services'],
  ['add a server and join this session to it: ', 'server-adds'],
  ['join this session to a server: ', 'server-joins'],
  ['connect an outside service: ', 'service-adds'],
  ['change an outside service: ', 'service-changes'],
  ['remove an outside service with its keys: ', 'service-removes'],
  ['use an outside service, which may change things beyond this computer: ', 'service'],
  ['use an outside service: ', 'service'],
];

/** What is to be done, and to what; `servers`: those of the person's a yes joins the session to. */
export function keyOf(why: string): { readonly what: KeyWhat; readonly subject: string; readonly servers?: readonly string[] } {
  const joins = /^use a server this session is not joined to \(([^()]+)\): ([\s\S]*)$/.exec(why);
  if (joins !== null) return { what: 'join', subject: joins[2]!, servers: joins[1]!.split(', ') };
  const found = REASONS.find(([start]) => why.startsWith(start));
  return found === undefined ? { what: 'other', subject: why } : { what: found[1], subject: why.slice(found[0].length) };
}

const COMMANDS: ReadonlySet<KeyWhat> = new Set(['join', 'server', 'run', 'unread', 'outward', 'outward-there', 'unconfined', 'print-keys', 'home']);
/** What is asked for, where there is a line for it: of a command of several lines the one that does something. One of one line stays whole: the folder it goes to is asked for too. */
export function askedLine({ what, subject }: ReturnType<typeof keyOf>): string {
  const said = subject.trim();
  return COMMANDS.has(what) && said.includes('\n') ? tellingLine(said) : said.split('\n')[0]!;
}

/** What is typed, into which program of which terminal (`hands/terminal/hands.ts` says it so). */
export function intoTerminal(subject: string): { readonly program: string; readonly n: number; readonly keys: string } | undefined {
  const found = /^([\s\S]*?) \(terminal (\d+)\): ([\s\S]*)$/.exec(subject);
  return found === null ? undefined : { program: found[1]!, n: Number(found[2]), keys: found[3]! };
}

/** What is to be done on a page (`hands/browser.ts`, `asking`). */
export interface PageAct {
  readonly act: 'click' | 'hover' | 'drag' | 'type' | 'password' | 'choose' | 'press' | 'resend' | 'accept' | 'dismiss' | 'files' | 'script';
  /** The thing it is done to: its number, what it is, its own words. */
  readonly thing?: { readonly ref: string; readonly role: string; readonly name: string };
  /** The key, the choices, how many files. */
  readonly with?: string;
  readonly page: number;
  readonly address: string;
  /** What it brings there, whole: the text, the script, the files. */
  readonly shown?: string;
}

/** A server that is to be added: as ssh is given it, and the file of its key where one was named (`session/serverhands.ts` says it so). */
export function serverIn(subject: string): { readonly address: string; readonly key?: string } {
  const [address = '', key] = subject.split('\nthe file of its key: ');
  return { address, ...(key === undefined ? {} : { key }) };
}

/** What one of these may use; a part left out has no limit. */
export interface Uses {
  readonly tokens?: number;
  readonly turns?: number;
  readonly minutes?: number;
}
/** Work that goes on with no one there, a goal or a task set to a time (`session/goal.ts`, `session/schedule.ts`). */
export interface Unwatched {
  readonly kind: 'goal' | 'task';
  readonly project: string;
  /** What a task is called, where it was given a name. */
  readonly name?: string;
  /** What is to be done, in the agent's words. */
  readonly what: string;
  readonly uses: Uses;
  /** The command that says whether a goal is reached. */
  readonly check?: string;
  /** When a task runs, as the session says it (`every.ts` reads it). */
  readonly when?: string;
  /** The permission a task's runs have; a service from before it was said leaves it out. */
  readonly mode?: 'ask' | 'read-only';
  /** A task there is already: what it was until now. */
  readonly was?: { readonly name?: string; readonly what: string; readonly when: string; readonly uses: Uses; readonly paused: boolean };
}
const CHECKED = '\nIts check, run when it is said to be done: ';
const GOAL = /^a goal in (?<project>[^\n]+?), worked on until it is done(?:, with no limit| or (?<uses>[^\n:]+) are used): (?<what>[\s\S]*)$/;
const WHEN = String.raw`every [^\n]+? at \S+|once, at \S+ \S+|by the rule [^\n]+?`;
/** Words in quotes as JSON writes them, and no others: read back, they are always words. */
const QUOTED = String.raw`"(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[\da-fA-F]{4}))*"`;
const CALLED = String.raw`(?:, called (?<name>${QUOTED}))?`;
const TASK = new RegExp(String.raw`^(?<when>${WHEN}) in (?<project>[^\n]+?), each run (?:in (?<mode>auto|read-only) mode, )?spending at most (?<uses>\d+ tokens)${CALLED}: (?<what>[\s\S]*)$`);
const WAS = new RegExp(String.raw`^(?<what>[\s\S]*?) \([\w-]+, until now (?<paused>paused, )?(?<when>${WHEN}), at most (?<uses>\d+ tokens)${CALLED}: (?<had>[\s\S]*)\)$`);
const usesIn = (said: string | undefined): Uses => Object.fromEntries([...(said ?? '').matchAll(/([\d,]+) (token|turn|minute)s?/g)].map(([, n, what]) => [`${what!}s`, Number(n!.replaceAll(',', ''))]));

/** A goal or a task as its parts; undefined when it reads otherwise, and is then shown as it is. */
export function unwatched(subject: string): Unwatched | undefined {
  const goal = GOAL.exec(subject)?.groups;
  if (goal !== undefined) {
    const { project, what, uses } = goal as { project: string; what: string; uses?: string };
    const at = what.lastIndexOf(CHECKED);
    return { kind: 'goal', project, uses: usesIn(uses), ...(at < 0 ? { what } : { what: what.slice(0, at), check: what.slice(at + CHECKED.length) }) };
  }
  const task = TASK.exec(subject)?.groups as { when: string; project: string; mode?: string; uses: string; name?: string; what: string } | undefined;
  if (task === undefined) return undefined;
  const { when, project, mode, uses, name, what } = task;
  const was = WAS.exec(what)?.groups as { what: string; paused?: string; when: string; uses: string; name?: string; had: string } | undefined;
  const named = (said: string | undefined): { readonly name?: string } => (said === undefined ? {} : { name: JSON.parse(said) as string });
  return { kind: 'task', project, when, ...named(name), ...(mode === undefined ? {} : { mode: mode === 'auto' ? 'ask' : 'read-only' }), uses: usesIn(uses), what: was?.what ?? what, ...(was === undefined ? {} : { was: { ...named(was.name), what: was.had, when: was.when, uses: usesIn(was.uses), paused: was.paused !== undefined } }) };
}

const THING = String.raw`(?<ref>\S+) \((?<role>[\w-]*) (?<name>${QUOTED})\)`;
const ACTS: readonly (readonly [PageAct['act'], RegExp])[] = (
  [
    ['click', `click ${THING}`],
    ['hover', `rest the pointer on ${THING}`],
    ['drag', String.raw`drag ${THING} (?:onto \S+|\d[\w. ]*)`],
    ['type', `type into ${THING}`],
    ['password', `type a password into ${THING}`],
    ['choose', `choose (?<with>${QUOTED}(?:, ${QUOTED})*) in ${THING}`],
    ['press', String.raw`press (?<with>\S+(?: ×\d+)?)`],
    ['resend', 'load it again, sending again the form it is the answer to'],
    ['accept', 'answer its dialog with OK'],
    ['dismiss', 'answer its dialog with Cancel'],
    ['files', String.raw`give \S+ (?<with>\d+) files?`],
    ['script', 'run a script'],
  ] as const
).map(([act, said]) => [act, new RegExp(String.raw`^${said} on page (?<page>\d+), (?<address>\S*)(?:\n(?<shown>[\s\S]*))?$`)]);

/** The act as its parts; undefined when it reads otherwise, and is then shown as it is. A page's own words stand quoted, so none of them is taken for more. */
export function pageAct(subject: string): PageAct | undefined {
  for (const [act, form] of ACTS) {
    const its = form.exec(subject)?.groups;
    if (its === undefined) continue;
    const { ref, role, name, page, address, shown } = its;
    return {
      act,
      ...(ref === undefined ? {} : { thing: { ref, role: role ?? '', name: JSON.parse(name!) as string } }),
      ...(its['with'] === undefined ? {} : { with: act === 'choose' ? (JSON.parse(`[${its['with']}]`) as string[]).join(', ') : its['with'] }),
      page: Number(page),
      address: address ?? '',
      ...(shown === undefined ? {} : { shown }),
    };
  }
  return undefined;
}

export type RuleKindWords = 'command' | 'folder' | 'opened' | 'reading' | 'site' | 'pages' | 'service' | 'unattended' | 'typing' | 'other';

/** The rule a yes "for this session" or "always" would keep, as its parts; undefined when none is offered. */
export function ruleWords(rule: string | undefined): { readonly kind: RuleKindWords; readonly subject: string; readonly unconfined: boolean; readonly on?: string } | undefined {
  if (rule === undefined) return undefined;
  const command = /^commands beginning "(.*)"(, run without the lock)?(?:, on (\S+))?$/.exec(rule);
  if (command !== null) return { kind: 'command', subject: command[1]!, unconfined: command[2] !== undefined, ...(command[3] === undefined ? {} : { on: command[3] }) };
  const typing = /^typing into (.*) in its terminals$/.exec(rule);
  if (typing !== null) return { kind: 'typing', subject: typing[1]!, unconfined: false };
  const simple: readonly (readonly [string, RuleKindWords])[] = [
    ['writing in ', 'folder'],
    ['commands writing in ', 'opened'],
    ['reading in ', 'reading'],
    ['reading pages on ', 'site'],
    ['the outside service ', 'service'],
  ];
  const found = simple.find(([start]) => rule.startsWith(start));
  if (found !== undefined) return { kind: found[1], subject: rule.slice(found[0].length), unconfined: false };
  if (rule === 'acting on web pages') return { kind: 'pages', subject: '', unconfined: false };
  if (rule === 'setting up work that runs when no one is watching') return { kind: 'unattended', subject: '', unconfined: false };
  return { kind: 'other', subject: rule, unconfined: false };
}

/** The parts of a rule as it is kept (`home/store/rules.ts`), the same as those read from the lock's words. */
export function partsOfRule(rule: { readonly allow?: string; readonly deny?: string; readonly command?: string; readonly unconfined?: boolean; readonly path?: string; readonly opens?: boolean; readonly tool?: string; readonly host?: string; readonly on?: string }): NonNullable<ReturnType<typeof ruleWords>> {
  const unconfined = rule.unconfined === true;
  switch (rule.allow ?? rule.deny) {
    case 'run':
      return { kind: 'command', subject: rule.command ?? '', unconfined, ...(rule.on === undefined ? {} : { on: rule.on }) };
    case 'write':
      return { kind: rule.opens === true ? 'opened' : 'folder', subject: rule.path ?? '', unconfined: false };
    case 'read':
      return { kind: 'reading', subject: rule.path ?? '', unconfined: false };
    case 'fetch':
      return { kind: 'site', subject: rule.host ?? '', unconfined: false };
    case 'service':
      return { kind: 'service', subject: rule.tool ?? '', unconfined: false };
    case 'browse':
      return { kind: 'pages', subject: '', unconfined: false };
    case 'type':
      return { kind: 'typing', subject: rule.command ?? '', unconfined: false };
    case 'unattended':
      return { kind: 'unattended', subject: '', unconfined: false };
    default:
      return { kind: 'other', subject: rule.allow ?? rule.deny ?? '', unconfined: false };
  }
}
