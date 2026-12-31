/**
 * What a command of a project on a server does beyond that project. Nothing shuts a command in there, and the machine is
 * mostly one that others depend on: work in the project's folder is the work, and what changes the machine itself (its
 * services, its packages, its containers, files elsewhere) is put to the person first. It goes by the text, like all
 * rules of this kind: a script that does such a thing inside is not seen.
 */

import { posix } from 'node:path';

import { assigned, MADE_THERE, valueOf } from './danger.ts';
import { fedBy, lineOf, looksFor, NO_ONES, runsFetched, runsHanded, startsForEach, textFor, workedOut } from './handed.ts';
import { asService, DATABASE, KEEPS_LOG, looksOnly, MACHINE, UNTOLD } from './looks.ts';
import { commandsIn, programOf, startedIn as begunIn, STARTERS_THERE, type Command, type Word } from './reading.ts';
import { holdsKeys, keysNamed, pathOf, THEIR_KEYS, type KeysNamed } from './secrets.ts';

export interface FarGround {
  /** The project's folder there, and where the command runs. */
  readonly project: string;
  readonly cwd: string;
  /** The account's own folder there, where it is known. */
  readonly user?: string;
}
interface Mark {
  readonly start: number;
  readonly end: number;
  /** All that is done elsewhere is to print a file that holds keys. */
  readonly keys?: true;
  /** It runs what is fetched on the same line: another thing the next time, it may be. */
  readonly fetched?: true;
}

/** Statements that only ask. */
const ASKS = /^\s*(?:select|show|describe|desc|explain|\\[dl]\S*)\b/i;
const REDIS_ASKS = /^\s*(?:info|ping|echo|keys|scan|exists|type|p?ttl|dbsize|m?get|strlen|llen|lrange|lindex|hget|hmget|hgetall|hkeys|hvals|hlen|hexists|hscan|scard|smembers|sismember|sscan|zcard|zrange|zrevrange|zscore|zcount|zscan|xlen|xrange|lastsave|role|memory\s+(?:usage|stats)|config\s+get|client\s+(?:list|info|getname)|slowlog\s+(?:get|len)|cluster\s+(?:info|nodes))\b/i;
const CHANGES = /;\s*(?!\s*(?:select|show|describe|desc|explain)\b)\S|\binto\s+(?:out|dump)file\b/i;
/** Those that put something where their last word says; of what comes before it they only take. */
const TO_LAST: ReadonlySet<string> = new Set(['cp', 'install', 'ln', 'rsync', 'scp']);
/** Those that write to each place they name, with their options that take a value. */
const TO_EACH: Readonly<Record<string, RegExp | undefined>> = { tee: undefined, touch: /^-[drt]$/, mkdir: /^-m$/, rmdir: undefined, truncate: /^-[rs]$/, rm: undefined, unlink: undefined };
const SHELLS: ReadonlySet<string> = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'ash']);
/** What only takes the files it names into the shell, or says something of them. */
const TAKES_ONLY: ReadonlySet<string> = new Set(['source', '.', 'export', 'local', 'readonly', 'declare', 'set', 'unset', 'echo', 'printf', 'test', '[', '[[', 'for', 'case', 'select', 'exit', 'return', 'wait', 'true', 'false']);
/** Options that say where a program writes, or in which folder it works: the path stands behind one in the same word, or is the next. */
const INTO: Readonly<Record<string, RegExp>> = {
  dd: /^of=(.*)$/s,
  curl: /^(?:-[#0-46afgGhiIjJklLMnNOpqRsSvVZ:]*[ocD]|--(?:cookie-jar|dump-header|trace|trace-ascii|stderr)(?:=|$))(.*)$/s,
  wget: /^(?:-(?:n[cdHpv]|[46bcdEFHkKLmNpqrSvx])*[OPoa]|--(?:append-output|save-cookies)(?:=|$))(.*)$/s,
  tar: /^(?:-[A-Za-z]*?C|-[A-Za-z]*c[A-Za-z]*f)(.*)$/s,
  unzip: /^-[A-Za-z]*?d(.*)$/s,
  sort: /^-[bdfghiMnrRsuVz]*o(.*)$/s,
  patch: /^-[do](.*)$/s,
  composer: /^(?:-d|--working-dir(?:=|$))(.*)$/s,
  cmake: /^-B(.*)$/s,
  mysqldump: /^-r(.*)$/s,
  pg_dump: /^(?:-f|--file(?:=|$))(.*)$/s,
  'ssh-keygen': /^-f(.*)$/s,
  ...Object.fromEntries(['cp', 'mv', 'install', 'ln'].map((program) => [program, /^-[abcCdDfiHlLnpPrRsuvxZT]*t(.*)$/s])),
  ...Object.fromEntries(['7z', '7za', '7zr', 'gcc', 'g++', 'cc', 'c++', 'clang', 'clang++', 'ld', 'rustc', 'go'].map((program) => [program, /^-o=?(.*)$/s])),
  ...Object.fromEntries(['make', 'gmake'].map((program) => [program, /^-C(.*)$/s])),
  ...Object.fromEntries(['npm', 'pnpm', 'yarn', 'bun'].map((program) => [program, /^(?:-C|--(?:prefix|cwd)(?:=|$))(.*)$/s])),
};
/** The names such options have in any program. */
const INTO_ANY = /^--(?:out(?:put)?(?:-?(?:file|dir|path|document|directory))?|dest(?:ination)?|dir|directory(?:-prefix)?|target-dir(?:ectory)?|install-dir|dist-dir|result-file|log-?file)(?:=(.*))?$/is;
const AS_KEEPER = /^(?:sudo|doas)$/;
/** Started by its path, a program is known by its name where programs are kept; of any other file, and of a script there, nothing is. */
const KEPT_PROGRAM = /\/(?:s?bin|\.bin|shims)\/[^/]+(?<!\.(?:sh|bash|py|pl|rb|php|js))$/i;
/** Of a command's variables, no more ways than these to stand together are gone through: with more, they are as unknown. */
const MOST_WAYS = 1_000;
/** What a package manager installs for everyone on the machine. */
const FOR_ALL = /^(?:-g|--global|--location=global)$/;

const startedIn = (words: readonly Word[], until?: RegExp): readonly Word[] => begunIn(words, until, STARTERS_THERE);
/** Whether a path there lies in another folder, or is it. */
const isIn = (path: string, folder: string): boolean => path === folder || path.startsWith(folder.endsWith('/') ? folder : `${folder}/`);

/** The account's own folder where that is not known: in no project all the same, as another's is. */
const SOMEWHERE = '/~';
/** Where a word leads there; undefined when only the shell there knows. */
const pathThere = (word: Pick<Word, 'text' | 'open' | 'tilde'>, cwd: string, user = SOMEWHERE): string | undefined => pathOf(word, cwd, user, true) ?? (word.open ? undefined : `/${word.text}`);

/** A line in which the programs of the machine that are started by their path stand by their name. */
function byName(line: string, ground: FarGround): string {
  let text = line;
  for (const { words } of [...(commandsIn(line) ?? [])].reverse()) {
    const [head] = AS_KEEPER.test(programOf(words[0]!.text)) ? startedIn(words) : words;
    const path = head === undefined || head.open || !head.text.includes('/') ? undefined : pathThere(head, ground.cwd, ground.user);
    const name = path === undefined || isIn(path, ground.project) || NO_ONES.test(path) ? undefined : /\/s?bin\/([^/]+)$/.exec(path)?.[1];
    if (name !== undefined) text = `${text.slice(0, head!.start)}${name}${text.slice(head!.end)}`;
  }
  return text;
}
const LOOKING = { cwd: '/', dialect: 'posix', user: '/', there: 'project' } as const;

/** Whether a line only looks there, and at no file that holds keys. `through`: it goes through folders, and prints of the files in them what it finds. */
export function looksFar(line: string, ground: FarGround): { readonly through: boolean } | undefined {
  const seen = looksOnly(byName(line, ground), LOOKING);
  if (seen === undefined) return undefined;
  // A folder of nothing but keys counts as well: a line may go there first.
  const kept = (word: string): boolean => holdsKeys(`/${word}`) || [word, `${word}/x`].some((one) => THEIR_KEYS.test(posix.resolve(ground.cwd, one)));
  if (line.split(/[\s'"=:]+/).some((word) => kept(word) || kept(word.replace(/[*?[\]]/g, '')))) return undefined;
  return { through: seen.unnamed.length > 0 };
}

/** The files holding keys that a command there would print by naming them, with the rights of its keeper or without. */
export function keysFar(line: string, ground: FarGround): readonly KeysNamed[] {
  let text = line;
  for (const { words } of commandsIn(line) ?? []) {
    const [head] = AS_KEEPER.test(programOf(words[0]!.text)) ? startedIn(words) : words;
    // What stands before it is left out; the rest stays where it is.
    if (head !== undefined) text = `${text.slice(0, words[0]!.start)}${' '.repeat(head.start - words[0]!.start)}${text.slice(head.start)}`;
  }
  return keysNamed(text, { cwd: ground.cwd, dialect: 'posix', user: ground.user ?? SOMEWHERE, there: true });
}

/**
 * Where a line changes something of the machine beyond the project; none when all it does is work in there. All of a line
 * that cannot be read. A variable is what the line itself says it is; where only the shell there knows, what is written to
 * it, gone to by it or started by it may be anywhere, and is taken to be elsewhere.
 */
export function beyondProject(line: string, ground: FarGround): readonly Mark[] {
  const found: Mark[] = [];
  const user = ground.user ?? SOMEWHERE;
  const outside = (path: string | undefined): boolean => path !== undefined && !isIn(path, ground.project) && !NO_ONES.test(path);
  /** What the line says of its variables: each value it sets one to, or each thing a loop goes through. */
  const values = new Map<string, readonly (string | undefined)[]>();
  /** The values that the variables of some words may have together, one way after the other. */
  const ways = (words: readonly Word[]): readonly Map<string, string>[] => {
    let all = [new Map<string, string>()];
    for (const name of new Set(words.flatMap(({ names }) => names))) {
      const may = values.get(name);
      if (may !== undefined) all = all.flatMap((one) => may.map((value) => (value === undefined ? one : new Map([...one, [name, value]]))));
      if (all.length > MOST_WAYS) return [new Map()];
    }
    return all;
  };

  /** What there is to say of a command that only looks: nothing, or that it prints keys; undefined when it does more. */
  const looked = (text: string, cwd: string, mark: Mark): readonly Mark[] | undefined => {
    const its = { ...ground, cwd };
    if (looksOnly(byName(text, its), LOOKING) === undefined) return undefined;
    return keysFar(text, its).length > 0 ? [{ ...mark, keys: true }] : [];
  };

  const run = (text: string, from: string, range: Mark | undefined, depth: number): boolean => {
    // As long, and known.
    const source = text.replaceAll('$(pwd)', '${PWD}');
    const line = lineOf(source);
    if (line === undefined) return false;
    const { all } = line;
    /** Where it stands, in this line and in each part of it that a shell of its own runs, and where it stood before that. */
    const stands = new Map<string, string>([['', from]]);
    const past = new Map<string, string>();
    /** The command whose words are read. */
    let judged: Command | undefined;
    /** What a word that stands there says as far as it is known; undefined when it begins with what only the shell there knows, or may lead out of the folder it begins with. */
    const begins = (from: number, to: number, known: Map<string, string>, cwd: string): string | undefined => {
      const names = judged === undefined ? undefined : workedOut(line, judged, from, to);
      const found = names === undefined ? undefined : foundIn(names, known, cwd);
      if (found !== undefined) return found;
      const value = (name: string): string | undefined => valueOf({ text: `\${${name}}`, open: true, only: true, names: [name], tilde: false }, { values: known, temporary: '/tmp' }, user, cwd);
      // A name alone (`${f##*/}`) has no folder; one whose end is cut off (`${f%.bak}`) begins as before.
      const put = source.slice(from, to).replace(/["'\\]/g, '').replace(/\$\{\w+##\*\/\}|\$\(basename [^()]*\)/g, UNTOLD).replace(/\$(?:\{(\w+)(?:%[^{}]*)?\}|(\w+))/g, (its, braced?: string, plain?: string) => value(braced ?? plain!) ?? its);
      const at = put.search(/[$`]/);
      const its = at < 0 ? put : `${put.slice(0, at)}${UNTOLD}`;
      if (at === 0 || /^~[^/]/.test(its) || (at > 0 && /(?:^|\/)\.\.(?:\/|$)/.test(put.slice(at)))) return undefined;
      return its.startsWith('~') ? `${user}${its.slice(1)}` : its;
    };
    /** Where a word leads there; undefined when that may be anywhere. */
    const leads = (word: Word, known: Map<string, string>, cwd: string): string | undefined => {
      const text = word.open ? begins(word.start, word.end, known, cwd) : undefined;
      return word.open && text === undefined ? undefined : pathThere(text === undefined ? word : { text, open: false, tilde: false }, cwd, user);
    };
    /**
     * Where the names lie that some commands put out: elsewhere when one of them looks there, else where they look; undefined
     * when the line does not say. `any`: what one reads elsewhere is taken for names of what is there as well.
     */
    const foundIn = (from: readonly Command[], known: Map<string, string>, cwd: string, any = false): string | undefined => {
      // Numbers are no names.
      if (from.some(({ words }) => /^(?:wc|\w+sum)$/.test(programOf(startedIn(words)[0]?.text ?? '')))) return undefined;
      let at = cwd;
      let its: string | undefined;
      for (const one of from) {
        const words = startedIn(one.words);
        const program = programOf(words[0]?.text ?? '');
        if (program === 'cd' || program === 'pushd') {
          at = words[1] === undefined ? user : (leads(words[1], known, at) ?? SOMEWHERE);
          continue;
        }
        const { at: named, names } = looksFor(words, (line.handed.get(one.start)?.by.length ?? 0) > 0);
        const paths = names && named.length === 0 ? [at] : named.map((word) => leads(word, known, at));
        // A file that holds keys is one by its name, whatever is handed on beside it.
        const kept = names || any ? paths.find((path) => outside(path) && isKeys(path!)) : undefined;
        if (kept !== undefined) return kept;
        const away = names || any ? paths.find(outside) : undefined;
        if (away !== undefined) return `${away}/${keysSought(words) ?? UNTOLD}`;
        if (names && paths.includes(undefined)) return undefined;
        if (names) its ??= `${paths[0]!}/${UNTOLD}`;
      }
      return its;
    };
    /** The same of the names on a command's input. */
    const handedIn = (command: Command, known: Map<string, string>, cwd: string, any = false): string | undefined => {
      const { said } = line.handed.get(command.start) ?? {};
      return said === undefined ? foundIn(fedBy(line, command), known, cwd, any) : leads(said, known, cwd);
    };
    const leaves = (word: Word, known: Map<string, string>, cwd: string): boolean => {
      const path = leads(word, known, cwd);
      return path === undefined || outside(path);
    };
    const beside = sentTo(besides(source, all), 0, source.length);
    /** What is sent to a file between two commands: by a whole loop, a shell of its own, or no program at all. */
    const sendsBetween = (after: number, before: number, stood: (start: number) => string): void => {
      for (const { word, start } of beside) if (start >= after && start < before && ways([word]).some((known) => leaves(word, known, stood(start)))) found.push(range ?? { start, end: word.end });
    };
    sendsBetween(0, all[0]?.start ?? source.length, () => from);
    for (const [at, command] of all.entries()) {
      const key = command.within.join('.');
      if (!stands.has(key)) stands.set(key, stands.get(command.within.slice(0, -1).join('.')) ?? from);
      const cwd = stands.get(key)!;
      const mark = range ?? { start: command.start, end: command.end };
      const fetched = runsFetched(line, command);
      judged = command;
      /** Those whose names or folders it is handed. */
      const others = command.words.some(({ open, only }) => open && !only) || /^(?:xargs|read)$/.test(programOf(startedIn(command.words)[0]?.text ?? '')) ? [...fedBy(line, command), ...all.filter(({ start }) => start > command.start && start < command.end)] : [];
      const sent = command.words.flatMap((word, n) => sentTo(source, word.end, command.words[n + 1]?.start ?? endOf(source, command))).map(({ word }) => word);
      /** Where it goes to, what it sets, and what it goes through: gathered over all the ways its variables may stand. */
      const goes: string[] = [];
      const sets = new Map<string, (string | undefined)[]>();
      for (const known of ways([...command.words, ...sent, ...others.flatMap(({ words }) => words)])) {
        const state = { values: known, temporary: '/tmp' };
        if (sent.some((word) => leaves(word, known, cwd))) found.push(mark);
        // One written without quotes may come to several words, or to none.
        const its = command.words.flatMap((word): readonly Word[] => {
          const value = word.open ? valueOf(word, state, user, cwd) : undefined;
          if (value === undefined) {
            const names = word.open && !word.only ? workedOut(line, command, word.start, word.end) : undefined;
            const path = names === undefined ? undefined : foundIn(names, known, cwd);
            return [path === undefined ? word : { ...word, text: path, open: false, tilde: false, bare: false }];
          }
          const quoted = /["'\\]/.test(source.slice(word.start, word.end));
          return (quoted ? [value] : value.split(/\s+/).filter((one) => one !== '')).map((one) => ({ ...word, text: one, open: false, only: false, names: [], tilde: false, bare: !quoted }));
        });
        const remember = (word: Word): void => {
          const set = assigned(word, state, user, cwd);
          if (set !== undefined) sets.set(set.name, [...(sets.get(set.name) ?? values.get(set.name) ?? []), MADE_THERE.test(source.slice(word.start + set.name.length + 1, word.end)) ? '/tmp/made' : (set.value ?? begins(word.start + set.name.length + 1, word.end, known, cwd))]);
        };
        if (fetched) {
          found.push({ ...mark, fetched });
          continue;
        }
        const keeper = startedIn(its, AS_KEEPER);
        if (AS_KEEPER.test(programOf(keeper[0]?.text ?? ''))) {
          // Asked with the keeper's rights, and only to look.
          const [client, ...asked] = startedIn(keeper).map(({ text: one }) => one);
          const asks = DATABASE.has(programOf(client ?? '')) && onlyAsks(programOf(client!), asked, textFor(line, command)?.text) && !asked.some((one) => /^(?:-[oL]|--(?:output|log-file|tee))/.test(one));
          if (!asks) found.push(...(looked(written(keeper, source), cwd, mark) ?? [mark]));
          continue;
        }
        const words = asService(startedIn(its));
        const [head, ...rest] = words;
        if (head === undefined) {
          command.words.forEach(remember);
          continue;
        }
        const path = /[/~]/.test(head.text) ? leads(head, known, cwd) : undefined;
        if (head.open || head.text.includes(UNTOLD) || (path !== undefined && outside(path) && !KEPT_PROGRAM.test(path))) {
          found.push(mark);
          continue;
        }
        const program = programOf(head.text);
        if (program === 'cd' || program === 'pushd') {
          const to = rest.find(({ text: one }) => !one.startsWith('-') || one === '-');
          goes.push(to === undefined ? user : to.text === '-' ? (past.get(key) ?? SOMEWHERE) : (leads(to, known, cwd) ?? SOMEWHERE));
          continue;
        }
        if (SHELLS.has(program) || program === 'eval') {
          const given = program === 'eval' ? rest : rest.slice(rest.findIndex(({ text: one }) => /^-[a-z]*c$/.test(one)) + 1).slice(0, 1);
          const says = program === 'eval' || rest.some(({ text: one }) => /^-[a-z]*c$/.test(one));
          const handed = says || !runsHanded(program, rest) ? undefined : textFor(line, command);
          const inner = says ? (given.some(({ open }) => open) ? undefined : given.map(({ text: one }) => one).join(' ')) : handed === undefined ? command.input : handed.open ? undefined : handed.text;
          if (inner !== undefined && depth < 3 && run(inner, cwd, mark, depth + 1)) {
            // Its `$0`, `$1` and `$@` are the words behind it.
            const behind = !says || program === 'eval' ? [] : rest.slice(rest.findIndex(({ text: one }) => /^-[a-z]*c$/.test(one)) + 2).filter((word, n) => n > 0 || !SHELLS.has(programOf(word.text)));
            for (const word of behind) {
              const path = leads(word, known, cwd);
              // Where the line only looks at it, it may still print keys.
              if (outside(path)) found.push(...(looked(inner.replace(/\$(?:[\d@*]|\{[\d@*]\})/g, () => path!), cwd, mark) ?? [mark]));
            }
            continue;
          }
          // What it is handed and does not stand on the line is not known.
          if (says || (runsHanded(program, rest) && (handed !== undefined || fedBy(line, command).length > 0))) {
            found.push(mark);
            continue;
          }
        }
        const seen = looked(written(its, source), cwd, mark);
        if (seen !== undefined) {
          found.push(...seen);
          continue;
        }
        if (program === 'for' || program === 'select') sets.set(rest[0]?.text ?? '', [...(sets.get(rest[0]?.text ?? '') ?? []), ...(rest[1]?.text === 'in' ? rest.slice(2).map((word) => valueOf(word, state, user, cwd) ?? (word.open ? begins(word.start, word.end, known, cwd) : undefined)) : [undefined])]);
        if (program === 'read') for (const { text: name } of rest) sets.set(name, [...(sets.get(name) ?? []), handedIn(command, known, cwd)]);
        if (/^(?:export|local|readonly|declare|typeset)$/.test(program)) command.words.forEach(remember);
        if (TAKES_ONLY.has(program)) continue;
        const texts = rest.map(({ text: one }) => one);
        if (depth < 3) {
          const searches = /^g?find$/.test(program) && !texts.some((one) => /^-(?:delete|fprint0?|fprintf|fls)$/.test(one));
          const name = program === 'xargs' ? handedIn(command, known, cwd, true) : searches ? foundIn([command], known, cwd) : undefined;
          const started = startsForEach(program, rest, name === undefined ? undefined : { ...head, text: name, open: false, only: false, names: [], tilde: false, pattern: false, bare: false });
          // `-execdir` starts it in the folder of each.
          const where = searches && texts.some((one) => /^-(?:exec|ok)dir$/.test(one)) ? (name === undefined ? SOMEWHERE : posix.dirname(name)) : cwd;
          for (const one of started) run(written(one, source, false), where, mark, depth + 1);
          // Of its own words none is written to: what it starts does that.
          if (started.length > 0 && (program === 'xargs' || searches)) continue;
        }
        if (MACHINE.has(program) || program.startsWith('mkfs') || programs(program, texts, source) || (program === 'journalctl' && texts.some((one) => KEEPS_LOG.test(one))) || (DATABASE.has(program) && !onlyAsks(program, texts, textFor(line, command)?.text))) {
          found.push(mark);
          continue;
        }
        const operands = rest.filter(({ text: one, bare }) => !(bare && one.startsWith('-')) && (!/^\w+:\/\//.test(one)));
        const into = intoOf(program, rest, source);
        const named = TO_LAST.has(program) ? (into.length > 0 ? into : operands.slice(-1)) : [...operands, ...into];
        // Where nothing is named, it works where it stands.
        if (outside(cwd) || named.some((word) => !word.open && (/^(?:\/|\.\.(?:\/|$))|\/\.\.(?:\/|$)/.test(word.text) || word.tilde) && leaves(word, known, cwd)) || (into.length > 0 ? into : writesIn(program, rest, operands)).some((word) => word.open && leaves(word, known, cwd))) found.push(mark);
      }
      for (const [name, may] of sets) values.set(name, may);
      if (goes.length > 0) {
        past.set(key, cwd);
        stands.set(key, goes.find(outside) ?? goes[0]!);
      }
      // Behind a shell of its own it stands where that one began.
      sendsBetween(command.start, all[at + 1]?.start ?? source.length, (start) => {
        const closed = source.slice(endOf(source, command), start).split(')').length - 1;
        return stands.get(command.within.slice(0, Math.max(0, command.within.length - closed)).join('.')) ?? from;
      });
    }
    return true;
  };
  if (!run(line, ground.cwd, undefined, 0)) return [{ start: 0, end: line.length }];
  // Of one part it is said once: that it changes something, before that it prints keys, and what is fetched before all.
  const weight = ({ keys, fetched }: Mark): number => (fetched === true ? 2 : keys === true ? 0 : 1);
  return found.filter((one, n) => !found.some((other, m) => other.start === one.start && other.end === one.end && (weight(one) === weight(other) ? m < n : weight(one) < weight(other))));
}

const plain = (text: string): string => text.replace(/[*?[\]]/g, '');
/** Whether a path is that of a file that holds keys, a pattern in it or not. */
const isKeys = (path: string): boolean => [path, plain(path)].some((one) => holdsKeys(one) || THEIR_KEYS.test(one));
/** The name of such a file, where a search is for one: of all others it finds the names are not known. */
const keysSought = (words: readonly Word[]): string | undefined => words.flatMap(({ text }, n) => (/^-i?name$/.test(words[n - 1]?.text ?? '') ? [plain(text)] : [])).find((name) => isKeys(`/${name}`));

/** What the options of a command say it writes to, or works in. */
const intoOf = (program: string, rest: readonly Word[], source: string): readonly Word[] =>
  rest.flatMap((word, n) => {
    // `tar czf a.tgz`: its first word is one of options, dash or not.
    const text = program === 'tar' && n === 0 && !word.text.startsWith('-') ? `-${word.text}` : word.text;
    const found = (Object.hasOwn(INTO, program) ? INTO[program]!.exec(text) : null) ?? INTO_ANY.exec(text);
    if (found === null) return [];
    const path = found[1] ?? '';
    if (path === '' && !word.open) return rest[n + 1] ?? [];
    const option = text.slice(0, text.length - path.length);
    const at = source.slice(word.start, word.end).indexOf(option);
    return { ...word, text: path, tilde: path.startsWith('~'), start: at < 0 ? word.start : word.start + at + option.length };
  });

/** Of a command's words, those it writes to. */
function writesIn(program: string, rest: readonly Word[], operands: readonly Word[]): readonly Word[] {
  if (TO_LAST.has(program) || program === 'mv') return operands.slice(-1);
  if (/^(?:chmod|chown|chgrp)$/.test(program)) return operands.slice(1);
  if (program === 'sed' || program === 'perl') {
    if (!rest.some(({ text }) => /^(?:-[A-Za-z]*i|--in-place)/.test(text))) return [];
    // What it does to them is no file: given by an option, or the first word.
    const given = rest.filter((_, n) => /^(?:-[A-Za-z]*[ef]|--(?:expression|file))$/.test(rest[n - 1]?.text ?? ''));
    const files = operands.filter((word) => (word.open || word.text !== '') && !given.includes(word));
    return given.length > 0 || rest.some(({ text }) => /^--(?:expression|file)=/.test(text)) ? files : files.slice(1);
  }
  return Object.hasOwn(TO_EACH, program) ? operands.filter((word) => TO_EACH[program]?.test(rest[rest.indexOf(word) - 1]?.text ?? '') !== true) : [];
}

/** Words as a line again, with their values in them; one that only the shell there knows is said to be that, or left as it is written. */
const written = (words: readonly Word[], source: string, untold = true): string =>
  words
    .map((word) => {
      if (word.open && !untold) return source.slice(word.start, word.end);
      const text = word.open ? `${word.text.replace(/\$\{[^}]*\}/g, UNTOLD)}${word.only ? '' : UNTOLD}` : word.text;
      if (word.tilde) return source.slice(word.start, word.end);
      return (word.pattern ? /^[\w@%+=:,./*?[\]{}-]+$/ : /^[\w@%+=:,./-]+$/).test(text) ? text : `'${text.replaceAll("'", "'\\''")}'`;
    })
    .join(' ');

const onlyAsks = (program: string, texts: readonly string[], input: string | undefined): boolean => {
  // `redis-cli -n 1 get x`: the statement is what stands after its options.
  const from = texts.findIndex((text, at) => !text.startsWith('-') && !/^-(?:h|p|s|a|u|n|r|i|d|x)$|^--(?:user|pass)$/.test(texts[at - 1] ?? ''));
  if (program === 'redis-cli') {
    const all = from >= 0 ? [texts.slice(from).join(' ')] : (input ?? '').split('\n').filter((row) => row.trim() !== '');
    // Its own searches print names and sizes.
    if (texts.some((text) => /^--(?:scan|bigkeys|memkeys|hotkeys)$/.test(text))) return !texts.includes('--eval');
    return all.length > 0 && all.every((one) => REDIS_ASKS.test(one));
  }
  const said = [...texts.filter((text, at) => !text.startsWith('-') && /^-(?:e|c|Q|q)$|^--(?:execute|command|query|eval)$/.test(texts[at - 1] ?? '')), ...texts.flatMap((text) => /^--(?:execute|command|query)=(.*)$/s.exec(text)?.[1] ?? []), ...(input === undefined ? [] : [input])];
  return said.length > 0 && said.every((one) => ASKS.test(one) && !CHANGES.test(one));
};
/** What of a package manager only tells of what is there. */
const TELLS = /^(?:ls|list|la|ll|root|bin|dir|prefix|outdated|view|info|show|why|explain|search|help)$/;
type Does = (words: readonly string[], has: (option: RegExp) => boolean) => boolean;
const KEEPS_VERSIONS: Does = ([does = '', what], has) => (/^(?:install|uninstall|update|upgrade)$/.test(does) && !has(/^(?:-l|-L|--list)$/)) || (/^(?:default|global|alias|self|toolchain|component|target)$/.test(does) && what !== undefined && !TELLS.test(what));
/** What installs or sets something for the whole account or machine, by program: told by its words without its options, and by those. */
const FOR_ACCOUNT: Readonly<Record<string, Does>> = {
  git: (words, has) => {
    const at = words.indexOf('config');
    const [does = '', ...more] = words.slice(at + 1);
    if (at < 0 || at > 1 || !has(/^--(?:global|system)$/) || has(/^(?:-l|--(?:get|list|show).*)$/) || /^(?:get|list)$/.test(does)) return false;
    // A name alone is asked for.
    return more.length > 0 || has(/^(?:-e|--(?:unset|remove|rename|edit).*)$/) || does === 'edit';
  },
  composer: (words, has) => (words[0] === 'global' && words[1] !== undefined && !/^(?:licenses|depends|about|status|diagnose|validate)$/.test(words[1]) && !TELLS.test(words[1])) || (words[0] === 'config' && has(/^(?:-g|--global)$/) && !has(/^(?:-l|--list)$/) && (words.length > 2 || has(/^--unset$/))) || /^self-?update$/.test(words[0] ?? ''),
  cargo: ([does = ''], has) => /^(?:install|uninstall)$/.test(does) && !has(/^--(?:list|root)(?:=|$)/),
  go: ([does, ...what], has) => (does === 'install' && what.some((one) => one.includes('@'))) || (does === 'env' && has(/^-[wu]$/)),
  gem: ([does = '']) => /^(?:install|uninstall|update)$/.test(does),
  pipx: ([does = '']) => /^(?:(?:re|un)?install|upgrade|(?:un)?inject|ensurepath)/.test(does),
  uv: ([does = '', what = ''], has) => (/^(?:tool|python)$/.test(does) && /^(?:install|uninstall|upgrade)$/.test(what)) || (does === 'self' && what === 'update') || (does === 'pip' && has(/^--system$/)),
  corepack: ([does = ''], has) => /^(?:enable|disable)$/.test(does) || has(/^--activate$/),
  ...Object.fromEntries(['nvm', 'fnm', 'volta', 'asdf', 'sdk', 'rbenv', 'pyenv', 'rustup'].map((program) => [program, KEEPS_VERSIONS])),
  hostname: ([name], has) => name !== undefined || has(/^(?:-[Fb]|--(?:file|boot))/),
  // `MMDDhhmm…` sets the clock, unless it is a moment to be written out.
  date: ([first = ''], has) => has(/^(?:-u?s|--set)(?:=|$)/) || (/^\d{8,12}(?:\.\d\d)?$/.test(first) && !has(/^-[rdfjv]/)),
  tmux: (words) => words.slice(0, 2).some((word) => word.startsWith('kill-')),
  screen: (_, has) => has(/^-X$/),
};
/** Package managers of a language and the like, where what they do is for the whole account or machine. */
function programs(program: string, texts: readonly string[], line: string): boolean {
  const words = texts.filter((text) => !text.startsWith('-'));
  const has = (option: RegExp): boolean => texts.some((text) => option.test(text));
  const sets = (from: readonly string[]): boolean => from[0] === 'config' && /^(?:set|unset|delete|rm|edit)$/.test(from[1] ?? '');
  const pip = /^pip[\d.]*$/.test(program) ? texts : /^python[\d.]*$/.test(program) && texts[0] === '-m' && /^pip$/.test(texts[1] ?? '') ? texts.slice(2) : undefined;
  if (pip !== undefined) return (/^(?:install|uninstall)$/.test(pip[0] ?? '') || sets(pip)) && !/(?:^|[/\s.])(?:\.?venv|env)\/bin\/|\bactivate\b/.test(line);
  if (['npm', 'pnpm', 'bun', 'yarn'].includes(program)) {
    const its = program === 'yarn' && words[0] === 'global' ? words.slice(1) : words;
    if (has(FOR_ALL) || its !== words) return !TELLS.test(its[0] ?? '') && !(its[0] === 'config' && /^(?:get|list|ls)$/.test(its[1] ?? ''));
    return (sets(words) || (program === 'npm' && words[0] === 'set')) ? !/--location[= ]project\b/.test(texts.join(' ')) : program === 'npm' && /^(?:link|ln)$/.test(words[0] ?? '');
  }
  return Object.hasOwn(FOR_ACCOUNT, program) && FOR_ACCOUNT[program]!(words, has);
}

/** One word as it is written, with the quotes and what is worked out in it. */
const WORD = /(?:'[^']*'|"(?:\\[^]|[^"\\])*"|\\[^]|\$\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)|`[^`]*`|[^\s;&|<>()'"`\\])+/.source;
/** Output sent to a file. `2>&1` names none. */
const SENT = String.raw`(?:>>|>\||>&(?![\d-])|<>|>)[ \t]*(${WORD})`;
/** What is redirected behind the words of a command. */
const REDIRECTED = String.raw`(?:(?:[ \t]|\\\n)*(?:\d+|&)?(?:<<<|<<-?|<&|<>|<|>>|>\||>&|>)[ \t]*${WORD})*`;

/** Where a command ends, with what is redirected behind its words. */
function endOf(source: string, { end }: Command): number {
  const redirected = new RegExp(REDIRECTED, 'y');
  redirected.lastIndex = end;
  return end + (redirected.exec(source)?.[0].length ?? 0);
}

/** The files that output is sent to in a stretch of the text that holds no quoted word, and where that is said. */
function sentTo(source: string, from: number, to: number): readonly { readonly word: Word; readonly start: number }[] {
  const found: { word: Word; start: number }[] = [];
  const sends = new RegExp(SENT, 'g');
  sends.lastIndex = from;
  for (let one = sends.exec(source); one !== null && one.index < to; one = sends.exec(source)) {
    const end = one.index + one[0].length;
    const word = commandsIn(`: ${one[1]!}`)?.[0]?.words[1];
    if (word !== undefined) found.push({ word: { ...word, start: end - one[1]!.length, end }, start: one.index });
  }
  return found;
}

/** The text without its commands, without what is given to them on their input and without its comments: as long, with spaces in their places. */
function besides(source: string, all: readonly Command[]): string {
  let text = source;
  const blank = (from: number, to: number): void => void (text = `${text.slice(0, from)}${' '.repeat(to - from)}${text.slice(to)}`);
  for (const command of all) {
    blank(command.start, endOf(source, command));
    const body = command.input === undefined || command.input === '' ? -1 : source.indexOf(command.input, command.end);
    if (body >= 0) blank(body, body + command.input!.length);
  }
  return text.replace(/(?<![^\s;&|(])#[^\n]*/g, (its) => ' '.repeat(its.length));
}
