/**
 * The person's own rules: which of the lock's questions they need not be
 * asked again (`allow`), and which things are never done (`deny`). The person's: written when they say "from now on"
 * to a question, or by hand; no hand the agent has writes the home.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';

import type { Home } from './home.ts';
import { BadSettings } from './models.ts';
import { renameOver } from './over.ts';

/** What a rule is about: the kinds of the lock's actions that can be asked about or refused. */
export type RuleKind = 'run' | 'write' | 'service' | 'unattended' | 'browse' | 'fetch' | 'type' | 'read';

const KINDS: readonly RuleKind[] = ['run', 'write', 'service', 'unattended', 'browse', 'fetch', 'type', 'read'];

export type Rule = ({ readonly allow: RuleKind; readonly deny?: never } | { readonly deny: RuleKind; readonly allow?: never }) & {
  /** For `run`: how the command begins (for `type`: how the program typed into was started; every program without it); `unconfined`, run without the lock too (an allow without it covers shut-in runs only). */
  readonly command?: string;
  readonly unconfined?: boolean;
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

/** The rules, in their order; none when there is no file. A file that cannot be used says why. */
export function readRules(home: Home): Rule[] {
  if (!existsSync(file(home))) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file(home), 'utf8')) as unknown;
  } catch (error) {
    throw new BadSettings(`${file(home)} is not valid JSON: ${(error as Error).message}`);
  }
  const rules = (raw as { rules?: unknown } | null)?.rules;
  if (!Array.isArray(rules)) throw new BadSettings(`${file(home)} needs "rules": [ … ]`);
  return rules.map((entry, index) => ruleIn(entry, `${file(home)}: rule ${String(index + 1)}`));
}

/** An entry as a rule; throws, saying what is wrong with it and `where`. */
function ruleIn(entry: unknown, where: string): Rule {
  const rule = (entry ?? {}) as Record<string, unknown>;
  if ((rule['allow'] === undefined) === (rule['deny'] === undefined)) throw new BadSettings(`${where} is either allow or deny, not both or neither`);
  const kind = (rule['allow'] ?? rule['deny']) as RuleKind;
  if (!KINDS.includes(kind)) throw new BadSettings(`${where}: ${String(kind)} is not one of ${KINDS.join(', ')}`);
  if (kind === 'run' && (typeof rule['command'] !== 'string' || rule['command'].trim() === '')) throw new BadSettings(`${where} needs the command it is about`);
  if ((kind === 'write' || kind === 'read') && (typeof rule['path'] !== 'string' || !isAbsolute(rule['path']))) throw new BadSettings(`${where} needs the folder it is about, as an absolute path`);
  if (kind === 'service' && (typeof rule['tool'] !== 'string' || rule['tool'] === '')) throw new BadSettings(`${where} needs the service (or service.tool) it is about`);
  if (kind === 'fetch' && (typeof rule['host'] !== 'string' || rule['host'] === '')) throw new BadSettings(`${where} needs the site (host) it is about`);
  return rule as unknown as Rule;
}

function writeRules(home: Home, rules: readonly Rule[]): void {
  const partial = `${file(home)}.${String(process.pid)}.partial`;
  writeFileSync(partial, `${JSON.stringify({ rules }, null, 2)}\n`, { flush: true });
  renameOver(partial, file(home));
}

/** What a rule says, all but when and where it was added: two saying the same are one, whatever fields rules come to have. */
const saying = ({ at: _at, session: _session, ...rule }: Rule): string => JSON.stringify(Object.entries(rule).filter(([, value]) => value !== undefined).sort(([a], [b]) => a.localeCompare(b)));
const same = (a: Rule, b: Rule): boolean => saying(a) === saying(b);

/** Adds a rule, at the end or in place `at` (one taken away, put back); one saying the same is kept once. Says whether it was added. */
export function addRule(home: Home, rule: Rule, at?: number): boolean {
  const rules = readRules(home);
  // Checked before it is written: one bad rule in the file would make every other unusable.
  ruleIn(rule, 'the rule');
  if (rules.some((one) => same(one, rule))) return false;
  const place = Math.max(0, Math.min(at ?? rules.length, rules.length));
  writeRules(home, [...rules.slice(0, place), rule, ...rules.slice(place)]);
  return true;
}

/** Takes away the rule in place `index`; gives it, or undefined when there is none there. */
export function removeRule(home: Home, index: number): Rule | undefined {
  const rules = readRules(home);
  const gone = rules[index];
  if (gone === undefined) return undefined;
  writeRules(home, rules.filter((_, at) => at !== index));
  return gone;
}
