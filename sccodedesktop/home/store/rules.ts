/**
 * The person's own rules: which of the lock's questions they need not be
 * asked again (`allow`), and which things are never done (`deny`). The person's: written when they say "from now on"
 * to a question, or by hand; no hand the agent has writes the home.
 */

import { lstatSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';

import type { Home } from './home.ts';
import { BadSettings, readJson } from './json.ts';
import { renameOver } from './over.ts';

/** What a rule is about: the kinds of the lock's actions that can be asked about or refused. */
export type RuleKind = 'run' | 'write' | 'service' | 'unattended' | 'browse' | 'fetch' | 'type' | 'read';

const KINDS: readonly RuleKind[] = ['run', 'write', 'service', 'unattended', 'browse', 'fetch', 'type', 'read'];

export type Rule = ({ readonly allow: RuleKind; readonly deny?: never } | { readonly deny: RuleKind; readonly allow?: never }) & {
  /** For `run`: how the command begins (for `type`: how the program typed into was started; every program without it); `unconfined`, run without the lock too (an allow without it covers shut-in runs only). */
  readonly command?: string;
  readonly unconfined?: boolean;
  /** For `run`: on this server of the person's, in a project that lies there. An allow without it is for this computer, a deny for both. */
  readonly on?: string;
  /** For `write`: the folder or file (absolute). For `read`: the folder or file; allowed, it is one that holds keys, since reading any other asks nothing. */
  readonly path?: string;
  /** For `write`: the folder is open to what commands run as well, as one asked for it to be; without it the rule is of files written by the hand alone. */
  readonly opens?: boolean;
  /** For `service`: `<service>.<tool>`, or a whole `<service>`. */
  readonly tool?: string;
  /** For `fetch`: the site (an address's host, lower case). */
  readonly host?: string;
  /** When it was made. */
  readonly at?: string;
  /** The session whose question it answered; absent for one the person added by hand. */
  readonly session?: string;
};

const file = (home: Home): string => join(home.root, 'rules.json');

/**
 * How an allow for a server is written, in the file and in the record of a session: under a name that a version without
 * servers does not know, and so does not use. As a `run` it would read it as leave for the same command on this computer.
 */
const ON_SERVER = 'run-on';
export const ruleKept = (rule: Rule): unknown => (rule.allow === 'run' && rule.on !== undefined ? { ...rule, allow: ON_SERVER } : rule);
/** An entry with the name rules go by here; one that says no server stays what it is, and is used for nothing. */
function asRule(entry: unknown): unknown {
  const { allow, on } = (entry ?? {}) as Record<string, unknown>;
  return allow === ON_SERVER && typeof on === 'string' && on !== '' ? { ...(entry as object), allow: 'run' } : entry;
}
/** The rules a session's record keeps for it (`set allowed`). */
export const rulesOfRecord = (kept: unknown): readonly Rule[] => (Array.isArray(kept) ? (kept.map(asRule) as Rule[]) : []);

/** An entry of the file that cannot be used: its place there, from 1, and why. */
export interface BadRule {
  readonly place: number;
  readonly why: string;
}

export interface RulesNow {
  /** The file. */
  readonly path: string;
  /** Those that can be used, in their order. */
  readonly rules: readonly Rule[];
  /** The others: they hold back none that can. */
  readonly bad: readonly BadRule[];
  /** Why none of the file can be read, naming it: what the person forbids is then not known. */
  readonly problem?: string;
}

/** The file as it is: all it holds, and each of its entries as a rule, or why it is none. A file that cannot be read throws, saying why. */
function read(home: Home): { readonly whole: object; readonly entries: readonly { readonly raw: unknown; readonly rule: Rule | string }[] } {
  // A link that leads nowhere now is a file that cannot be read, not none.
  if (lstatSync(file(home), { throwIfNoEntry: false }) === undefined) return { whole: {}, entries: [] };
  const whole = readJson(file(home));
  const rules = (whole as { rules?: unknown } | null)?.rules;
  if (!Array.isArray(rules)) throw new BadSettings(`${file(home)} needs "rules": [ … ]`);
  return { whole: whole as object, entries: rules.map((raw: unknown) => ({ raw, rule: ruleIn(raw) })) };
}

/** The rules as they stand, with what of the file cannot be used; none when there is no file. */
export function rulesNow(home: Home): RulesNow {
  try {
    const { entries } = read(home);
    return {
      path: file(home),
      rules: entries.flatMap(({ rule }) => (typeof rule === 'string' ? [] : [rule])),
      bad: entries.flatMap(({ rule }, at) => (typeof rule === 'string' ? [{ place: at + 1, why: rule }] : [])),
    };
  } catch (error) {
    return { path: file(home), rules: [], bad: [], problem: error instanceof Error ? error.message : String(error) };
  }
}

/** The rules that can be used, in their order; throws when the file cannot be read. */
export function readRules(home: Home): readonly Rule[] {
  const now = rulesNow(home);
  if (now.problem !== undefined) throw new BadSettings(now.problem);
  return now.rules;
}

/** An entry as a rule, or what is wrong with it. */
function ruleIn(entry: unknown): Rule | string {
  const rule = (asRule(entry) ?? {}) as Record<string, unknown>;
  if ((rule['allow'] === undefined) === (rule['deny'] === undefined)) return 'it is either allow or deny, not both or neither';
  if (rule['allow'] === ON_SERVER) return 'it needs the server it is about';
  const kind = (rule['allow'] ?? rule['deny']) as RuleKind;
  if (!KINDS.includes(kind)) return `${String(kind)} is not one of ${KINDS.join(', ')}`;
  if (kind === 'run' && (typeof rule['command'] !== 'string' || rule['command'].trim() === '')) return 'it needs the command it is about';
  if (kind === 'type' && rule['command'] !== undefined && typeof rule['command'] !== 'string') return 'its command is not text';
  if ((kind === 'write' || kind === 'read') && (typeof rule['path'] !== 'string' || !isAbsolute(rule['path']))) return 'it needs the folder it is about, as an absolute path';
  if (kind === 'service' && (typeof rule['tool'] !== 'string' || rule['tool'] === '')) return 'it needs the service (or service.tool) it is about';
  if (kind === 'fetch' && (typeof rule['host'] !== 'string' || rule['host'] === '')) return 'it needs the site (host) it is about';
  return rule as unknown as Rule;
}

/** The file with these entries; all else in it, and the entries that cannot be used, stay as they were written. */
function writeRules(home: Home, whole: object, rules: readonly unknown[]): void {
  const partial = `${file(home)}.${String(process.pid)}.partial`;
  writeFileSync(partial, `${JSON.stringify({ ...whole, rules }, null, 2)}\n`, { flush: true });
  renameOver(partial, file(home));
}

/** What a rule says, all but when and where it was added: two saying the same are one, whatever fields rules come to have. */
const saying = ({ at: _at, session: _session, ...rule }: Rule): string => JSON.stringify(Object.entries(rule).filter(([, value]) => value !== undefined).sort(([a], [b]) => a.localeCompare(b)));
const same = (a: Rule, b: Rule): boolean => saying(a) === saying(b);

/** Adds a rule, at the end or in place `at` of those that can be used (one taken away, put back); one saying the same is kept once. Says whether it was added. */
export function addRule(home: Home, rule: Rule, at?: number): boolean {
  const { whole, entries } = read(home);
  const wrong = ruleIn(rule);
  if (typeof wrong === 'string') throw new BadSettings(`the rule cannot be kept: ${wrong}`);
  if (entries.some((one) => typeof one.rule !== 'string' && same(one.rule, rule))) return false;
  const usable = entries.flatMap((one, place) => (typeof one.rule === 'string' ? [] : [place]));
  const place = usable[Math.max(0, at ?? entries.length)] ?? entries.length;
  writeRules(home, whole, entries.map(({ raw }) => raw).toSpliced(place, 0, ruleKept(rule)));
  return true;
}

/** Takes away the rule in place `index` of those that can be used; gives it, or undefined when there is none there. */
export function removeRule(home: Home, index: number): Rule | undefined {
  const { whole, entries } = read(home);
  const usable = entries.flatMap(({ rule }, place) => (typeof rule === 'string' ? [] : [{ rule, place }]));
  const gone = usable[index];
  if (gone === undefined) return undefined;
  writeRules(home, whole, entries.map(({ raw }) => raw).toSpliced(gone.place, 1));
  return gone.rule;
}
