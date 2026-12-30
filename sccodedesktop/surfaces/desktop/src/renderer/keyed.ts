/**
 * What a key asks for, read from the lock's own words (`hands/lock/lock.ts`, the reasons it gives; `hands/lock/rules.ts`,
 * `describeRule`), so the card in the input can say it in the window's language. Words it does not know
 * stay as the lock wrote them.
 */

import { tellingLine } from '@sccode/session/words';

export type KeyWhat = 'run' | 'unread' | 'read' | 'write' | 'write-outside' | 'write-folder' | 'seed' | 'note' | 'type' | 'outward' | 'unconfined' | 'unconfined-terminal' | 'page' | 'network' | 'unattended' | 'service-adds' | 'service-changes' | 'service-removes' | 'service' | 'services' | 'services-changed' | 'read-keys' | 'write-keys' | 'print-keys' | 'home' | 'other';

const REASONS: readonly (readonly [string, KeyWhat])[] = [
  ['write outside the project: ', 'write-outside'],
  ['write in a folder outside the project: ', 'write-folder'],
  ['change lines of your seed that the person wrote: ', 'seed'],
  ["let go of a note that is the person's: ", 'note'],
  ['type into a program: ', 'type'],
  ['reaches beyond this computer: ', 'outward'],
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
  ['connect an outside service: ', 'service-adds'],
  ['change an outside service: ', 'service-changes'],
  ['remove an outside service with its keys: ', 'service-removes'],
  ['use an outside service, which may change things beyond this computer: ', 'service'],
  ['use an outside service: ', 'service'],
];

/** What is to be done, and to what. */
export function keyOf(why: string): { readonly what: KeyWhat; readonly subject: string } {
  const found = REASONS.find(([start]) => why.startsWith(start));
  return found === undefined ? { what: 'other', subject: why } : { what: found[1], subject: why.slice(found[0].length) };
}

const COMMANDS: ReadonlySet<KeyWhat> = new Set(['run', 'unread', 'outward', 'unconfined', 'print-keys', 'home']);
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

const QUOTED = String.raw`"(?:[^"\\]|\\.)*"`;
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
export function ruleWords(rule: string | undefined): { readonly kind: RuleKindWords; readonly subject: string; readonly unconfined: boolean } | undefined {
  if (rule === undefined) return undefined;
  const command = /^commands beginning "(.*)"(, run without the lock)?$/.exec(rule);
  if (command !== null) return { kind: 'command', subject: command[1]!, unconfined: command[2] !== undefined };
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
export function partsOfRule(rule: { readonly allow?: string; readonly deny?: string; readonly command?: string; readonly unconfined?: boolean; readonly path?: string; readonly opens?: boolean; readonly tool?: string; readonly host?: string }): { readonly kind: RuleKindWords; readonly subject: string; readonly unconfined: boolean } {
  const unconfined = rule.unconfined === true;
  switch (rule.allow ?? rule.deny) {
    case 'run':
      return { kind: 'command', subject: rule.command ?? '', unconfined };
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
