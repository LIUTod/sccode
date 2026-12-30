/**
 * Which commands change something beyond this computer, or send it something in the person's name. One that only looks
 * there is no more than an address read: what a pull request says, how a rollout stands, a log on another machine. A
 * command that cannot be told to only look counts as one that changes.
 */

import { looksOnly } from './looks.ts';
import type { Word } from './reading.ts';
import { holdsKeys } from './secrets.ts';

/** What `gh` changes there, by the thing and what is done with it. */
const GH_THINGS: ReadonlySet<string> = new Set(['pr', 'issue', 'release', 'repo', 'gist', 'label', 'project', 'secret', 'variable', 'workflow', 'run', 'cache', 'ssh-key', 'gpg-key', 'codespace']);
const GH_CHANGES = /^(?:create|edit|merge|close|reopen|comment|review|ready|lock|unlock|delete|transfer|pin|unpin|upload|delete-asset|rename|archive|unarchive|fork|sync|set|remove|run|rerun|cancel|enable|disable|add|develop|update-branch|revert|copy|link|unlink|(?:item|field)-(?:add|create|edit|delete|archive))$/;
const KUBECTL_CHANGES: ReadonlySet<string> = new Set(['apply', 'delete', 'scale', 'rollout', 'patch', 'replace']);

/** The value of an option in one of its forms: `-X POST`, `-XPOST`, `--method=POST`. */
function valuesOf(args: readonly string[], short: string, long: string): string[] {
  return args.flatMap((arg, i) => (arg === short || arg === long ? [args[i + 1] ?? ''] : arg.startsWith(`${long}=`) ? [arg.slice(long.length + 1)] : arg.startsWith(short) && !arg.startsWith('--') && arg.length > 2 ? [arg.slice(2)] : []));
}

/** `gh api`: read with GET, unless it is given fields; a query is asked with fields, too. */
function apiReads(args: readonly string[], words: readonly Word[]): boolean {
  // A word only the shell knows, at its beginning, may be an option.
  if (words.some((word) => word.open && (word.text === '' || word.text.startsWith('${')))) return false;
  if (args.some((arg) => arg === '--input' || arg.startsWith('--input='))) return false;
  const method = valuesOf(args, '-X', '--method').at(-1);
  if (method !== undefined) return /^(?:GET|HEAD)$/i.test(method);
  const fields = [...valuesOf(args, '-f', '--raw-field'), ...valuesOf(args, '-F', '--field')];
  if (fields.length === 0) return true;
  const query = fields.filter((field) => field.startsWith('query='));
  return args.includes('graphql') && query.length === 1 && /^query=\s*(?:query\b|\{)/.test(query[0]!) && !/\b(?:mutation|subscription)\b|\$\{/.test(query[0]!);
}

/** Options of `ssh` and `scp` that only say how to get there. One that names a program to run, a file of settings, or a way for others to come through is none of them. */
const ON_THE_WAY = /^-(?:[46CnTtqv]+|p\d+)$/;
const ON_THE_WAY_TAKES = /^-[pPil]$/;
const ON_THE_WAY_SAID = /^(?:ConnectTimeout|ConnectionAttempts|BatchMode|ServerAlive(?:Interval|CountMax)|LogLevel|StrictHostKeyChecking|IdentitiesOnly)=[\w-]+$/i;
/** What is left of the words after those options; undefined when there is another. */
function afterOptions(words: readonly Word[], alone: RegExp = ON_THE_WAY): readonly Word[] | undefined {
  let at = 0;
  for (; words[at]?.text.startsWith('-') === true; at += 1) {
    const { text } = words[at]!;
    if (text === '-o' || ON_THE_WAY_TAKES.test(text)) {
      at += 1;
      if (words[at] === undefined || (text === '-o' && !ON_THE_WAY_SAID.test(words[at]!.text))) return undefined;
    } else if (!alone.test(text) && !(text.startsWith('-o') && ON_THE_WAY_SAID.test(text.slice(2)))) return undefined;
  }
  return words.slice(at);
}

/** Files that whoever signs in there as its keeper can read, and no one can here: the passwords of its accounts, and what each program was started with. */
export const THEIR_KEYS = /(?:^|\/)g?shadow-?$|^\/proc\/.*\/environ$/;
/** A command given to another machine that only looks there, at files it names, none of which holds keys. `reads`: how that is told where the machine is no kind of Unix. */
export function looksThere(words: readonly Word[], reads?: (line: string) => boolean): boolean {
  const [host] = afterOptions(words) ?? [];
  const line = runThere(words);
  if (host === undefined || host.open || line === undefined) return false;
  if (reads !== undefined) return reads(line);
  const seen = looksOnly(line, { cwd: '/', dialect: 'posix', user: '/', there: true });
  return seen !== undefined && seen.unnamed.length === 0 && !line.split(/[\s'"]+/).some((word) => holdsKeys(`/${word}`) || THEIR_KEYS.test(word));
}

/** Which of the words after `ssh` is the host, whatever the options are: the first that is none, nor the value of one. */
export function hostAt(words: readonly Word[]): number {
  let at = 0;
  while (words[at]?.text.startsWith('-') === true) at += /^-[46AaCfGgKkMNnqsTtVvXxYy]*[BbcDEeFIiJLlmOoPpQRSWw]$/.test(words[at]!.text) ? 2 : 1;
  return at;
}

/** What is run on the other machine, as a line of its own; undefined when it is not said, or cannot be told. */
export function runThere(words: readonly Word[]): string | undefined {
  const rest = words.slice(hostAt(words) + 1);
  return rest.length === 0 || rest.some((word) => word.open) ? undefined : rest.map(({ text }) => text).join(' ');
}

const ELSEWHERE = /^[^/]*:/;
/** Files brought here from another machine: the last word says where to, and none of them holds keys. */
function bringsHere(words: readonly Word[] | undefined): boolean {
  if (words === undefined || words.length < 2 || words.some((word) => word.open || word.text.startsWith('-'))) return false;
  const texts = words.map(({ text }) => text);
  return !ELSEWHERE.test(texts.at(-1)!) && !texts.some((text) => holdsKeys(`/${text.replace(ELSEWHERE, '')}`));
}

/** Whether a command changes something beyond this computer. `first`, `second`: its words that are no options. */
export function reachesOut(program: string, words: readonly Word[], [first, second]: readonly string[]): boolean {
  const args = words.map(({ text }) => text);
  const has = (...names: readonly string[]): boolean => args.some((arg) => names.includes(arg));
  switch (program) {
    case 'git':
      return first === 'push' && !has('--dry-run') && !args.some((arg) => /^-[a-z]*n[a-z]*$/.test(arg));
    case 'npm':
    case 'pnpm':
    case 'yarn':
    case 'bun':
      return (first === 'publish' || first === 'unpublish' || (first === 'npm' && second === 'publish')) && !has('--dry-run');
    case 'gh':
      return first === 'api' ? !apiReads(args, words) : GH_THINGS.has(first ?? '') && GH_CHANGES.test(second ?? '');
    case 'docker':
      return first === 'push';
    case 'kubectl':
      return KUBECTL_CHANGES.has(first ?? '') && !(first === 'rollout' && /^(?:status|history)$/.test(second ?? '')) && !has('--dry-run=client', '--dry-run=server');
    case 'terraform':
      return first === 'apply' || first === 'destroy';
    case 'ssh':
      return !looksThere(words);
    case 'scp':
      return !bringsHere(afterOptions(words, /^-[346Cpqrv]+$/));
    case 'sftp':
      return true;
    case 'rsync': {
      if (!args.some((arg) => ELSEWHERE.test(arg) && !arg.startsWith('-'))) return false;
      // `-e`, a server's program, or files taken away where they come from: more than bringing them.
      const plain = args.every((arg) => !arg.startsWith('-') || /^-[avzhPrltuxHnciSq]+$|^--(?:archive|compress|progress|stats|dry-run|partial|human-readable|verbose|(?:in|ex)clude=.*)$/.test(arg));
      return !(plain && bringsHere(words.filter((word) => !word.text.startsWith('-'))));
    }
    default:
      return false;
  }
}

/** Between the words of a command as code writes them: spaces, or the quotes and commas of a list. */
const SEP = String.raw`["'\`,\s]+`;
/** Where a command begins in code: a string, a line of a script in one, after what joins commands. */
const FROM = String.raw`(?:["'\`]|[;&|(]\s*|^[ \t]*!?|\bsudo\s+)`;
const inCode = (text: string): RegExp => new RegExp(`${FROM}${text}`, 'm');
/**
 * The same in code of another kind (Python), gone by its text: a command it starts is a string or a list of them. Words
 * in a comment, or a name that is spelled like a program's, are none.
 */
export const OUTWARD_IN_CODE: readonly RegExp[] = [
  inCode(String.raw`git\b[^;&|\n]{0,120}?["'\s]push\b(?!["'\`,\s]+(?:--dry-run|-n\b))`),
  inCode(String.raw`(?:npm|pnpm|yarn|bun)\b[^;&|\n]{0,120}?["'\s]publish\b(?!["'\`,\s]+--dry-run)`),
  inCode(String.raw`gh${SEP}(?:${[...GH_THINGS].join('|')})${SEP}${GH_CHANGES.source.replace(/^\^|\$$/g, '')}\b`),
  inCode(String.raw`gh${SEP}api\b(?=[^\n]*(?:["'\s]-[XfF]|--(?:method|field|raw-field|input)\b))(?![^\n]*(?:-X|--method)["'\`,\s=]*GET\b)`),
  inCode(String.raw`docker${SEP}push\b`),
  inCode(String.raw`kubectl${SEP}(?:apply|delete|scale|patch|replace|rollout\b(?!["'\`,\s]+(?:status|history)\b))`),
  inCode(String.raw`terraform${SEP}(?:apply|destroy)\b`),
  inCode(String.raw`(?:ssh|scp|sftp)(?:["'\`]\s*,|[ \t]+(?![=.,:)])\S)`),
  inCode(String.raw`rsync["'\`\s][^\n]*:`),
];
