/**
 * A command in plain words, for the row of a step: what is done (`运行测试`) and to what. Said only of a command that is
 * one thing: a few more joined to it, or anything that is not known here, is shown as it was given. What it was run
 * with (names given values, where its output goes, how much of it is shown) is left out of the row; opened, the step has
 * the command whole. Pure. It decides nothing, and nothing that asks the person for a yes reads it.
 */

import { telling } from '@sccode/hands/telling';

/** So much of a command is looked through. */
const LOOKED = 2000;

interface Word {
  readonly text: string;
  /** As it was written, with its quotes. */
  readonly raw: string;
  /** Not quoted: `|`, `&&`, `;`, `>` and the like stand alone. */
  readonly sign: boolean;
}

/** The words of a line, with what is quoted as one; undefined where it does not read as one. */
function wordsOf(line: string): Word[] | undefined {
  const words: Word[] = [];
  let text = '';
  let from = -1;
  const end = (at: number): void => {
    if (from >= 0) words.push({ text, raw: line.slice(from, at), sign: false });
    [text, from] = ['', -1];
  };
  for (let at = 0; at < line.length; at += 1) {
    const c = line[at]!;
    const begun = from < 0 ? at : from;
    if (/\s/.test(c)) end(at);
    // Before a letter it is part of a path of Windows, or of a pattern.
    else if (c === '\\' && /[\s'"`$|&;<>()]/.test(line[at + 1] ?? '')) [text, from, at] = [text + line[at + 1]!, begun, at + 1];
    else if (c === '\\' && line[at + 1] === c) [text, from, at] = [text + c + c, begun, at + 1];
    else if (c === "'" || c === '"') {
      const to = line.indexOf(c, at + 1);
      const said = line.slice(at + 1, to);
      if (to < 0 || (c === '"' && /\$\(|`/.test(said))) return undefined;
      [text, from, at] = [text + said, begun, to];
    } else if (c === '`' || (c === '$' && line[at + 1] === '(')) return undefined;
    else if (/[|&;<>]/.test(c)) {
      // `2>&1`, `&>file`, `>>`: the number before one is of it.
      const sign = /^(?:&>>?|[<>]&\d?-?|>>|<<<?-?|&&|\|\||[|&;<>])/.exec(line.slice(at))![0];
      if (/^\d$/.test(text) && /^[<>]/.test(sign)) [text, from] = ['', -1];
      end(at);
      words.push({ text: sign, raw: sign, sign: true });
      at += sign.length - 1;
    } else [text, from] = [text + c, begun];
  }
  end(line.length);
  return words;
}

/** What only shows less of what came before it in a pipe, or counts it. */
const LESS: ReadonlySet<string> = new Set(['head', 'tail', 'wc', 'sort', 'uniq', 'less', 'more', 'cat', 'nl', 'grep', 'column', 'cut', 'tr']);
const BEFORE: ReadonlySet<string> = new Set(['nohup', 'time', 'exec', 'command', 'builtin', 'env', 'nice', 'caffeinate']);

const nameOf = (program: string): string => program.split(/[\\/]/).at(-1)!.replace(/\.(?:exe|cmd|ps1)$/i, '');

/** One command of a line, its program by its name alone, without what it is run with and where its output goes (`writes`: into a file), and the same as it was written; undefined when the line is more than one. */
function oneOf(line: string): { readonly words: readonly string[]; readonly whole: string; readonly writes: boolean } | undefined {
  const words = wordsOf(line.slice(0, LOOKED));
  if (words === undefined) return undefined;
  const kept: Word[] = [];
  let [piped, writes] = [false, false];
  for (let at = 0; at < words.length; at += 1) {
    const { text, sign } = words[at]!;
    if (!sign) {
      if (!piped) kept.push(words[at]!);
      continue;
    }
    if (text === '|') {
      const next = words[at + 1];
      if (next === undefined || next.sign || !LESS.has(nameOf(next.text))) return undefined;
      piped = true;
    } else if (/^<</.test(text)) return undefined;
    else if (/^(?:&>>?|>>?|<)$/.test(text)) {
      at += 1;
      writes ||= text !== '<' && !/^(?:\/dev\/null|nul)$/i.test(words[at]?.text ?? '');
    } else if (/^[<>]&/.test(text)) continue;
    // What goes on by itself ends the line.
    else if (!(text === '&' || text === ';') || at < words.length - 1) return undefined;
  }
  // With options of its own (`command -v node`, `nice -n 10 …`) it is the command, and stands as it was given.
  while (kept.length > 1 && (/^[A-Za-z_]\w*=/.test(kept[0]!.text) || (BEFORE.has(kept[0]!.text) && !kept[1]!.text.startsWith('-')))) kept.shift();
  const [program, ...rest] = kept;
  if (program === undefined) return undefined;
  // Where a program lies says nothing of what is done; one of the project's own does.
  const far = /^(?:\/|~|[A-Za-z]:)|node_modules/.test(program.text);
  return { words: [nameOf(program.text), ...rest.map(({ text }) => text)], whole: [far ? nameOf(program.text) : program.raw, ...rest.map(({ raw }) => raw)].join(' '), writes };
}

/** What is said of a step: while it is done, and, where the language has one, of the past. */
export interface Saying {
  readonly zh: string;
  readonly en: string;
  readonly past: string;
}
const say = (zh: string, en: string, past: string): Saying => ({ zh, en, past });
const TESTS = say('运行测试', 'Running tests', 'Ran tests');
const BUILDS = say('构建', 'Building', 'Built');
const TYPES = say('检查类型', 'Checking types', 'Checked types');
const LINTS = say('检查代码', 'Checking code', 'Checked code');
const INSTALLS = say('安装依赖', 'Installing packages', 'Installed packages');
const SERVES = say('启动服务', 'Starting a server', 'Started a server');
const READS = say('读取', 'Reading', 'Read');
const LISTS = say('列出文件', 'Listing files', 'Listed files');
const SEARCHES = say('搜索', 'Searching for', 'Searched for');
const ASKS = say('请求', 'Requesting', 'Requested');
const GETS = say('下载', 'Downloading', 'Downloaded');
const WAITS = say('等待', 'Waiting', 'Waited');
const SCRIPT = say('运行脚本', 'Running a script', 'Ran a script');

const GIT: Readonly<Record<string, Saying>> = {
  status: say('查看改动', 'Looking at changes', 'Looked at changes'),
  diff: say('查看改动', 'Looking at changes', 'Looked at changes'),
  show: say('查看提交', 'Looking at a commit', 'Looked at a commit'),
  log: say('查看提交历史', 'Looking at history', 'Looked at history'),
  blame: say('查看提交历史', 'Looking at history', 'Looked at history'),
  commit: say('提交', 'Committing', 'Committed'),
  push: say('推送', 'Pushing', 'Pushed'),
  pull: say('拉取', 'Pulling', 'Pulled'),
  fetch: say('拉取', 'Fetching', 'Fetched'),
  clone: say('克隆仓库', 'Cloning', 'Cloned'),
};
/** With its output in a file, one of these is there to write it. */
const LOOKS: ReadonlySet<Saying | undefined> = new Set([READS, LISTS, SEARCHES, ASKS, ...['status', 'diff', 'show', 'log', 'blame'].map((name) => GIT[name])]);
const FILES: Readonly<Record<string, Saying>> = {
  mkdir: say('新建文件夹', 'Making a folder', 'Made a folder'),
  rm: say('删除', 'Deleting', 'Deleted'),
  cp: say('复制', 'Copying', 'Copied'),
  mv: say('移动', 'Moving', 'Moved'),
};
/** By what a script of a project is called, or the tool is. */
const SCRIPTS: readonly (readonly [RegExp, Saying])[] = [
  [/^(?:test|tests|vitest|jest|mocha|pytest|playwright|e2e)(?:$|[:_-])/, TESTS],
  [/^(?:typecheck|type-check|tsc|vue-tsc|tsgo|mypy|pyright)(?:$|:)/, TYPES],
  [/^(?:lint|eslint|biome|ruff|oxlint|stylelint)(?:$|:)/, LINTS],
  [/^build(?:$|[:_-])/, BUILDS],
  [/^(?:dev|start|serve|preview)(?:$|:)/, SERVES],
];
const byName = (name: string): Saying | undefined => SCRIPTS.find(([named]) => named.test(name))?.[1];
/** The same of a tool that does other things as well: what it is asked for (`playwright install`, `ruff format`) is not what it is known for. */
const byTool = (name: string, rest: readonly string[]): Saying | undefined => {
  const [asked] = given(rest);
  return (name === 'playwright' && asked !== 'test') || (/^(?:ruff|biome)$/.test(name) && asked === 'format') ? undefined : byName(name);
};
const MANAGERS: ReadonlySet<string> = new Set(['npm', 'pnpm', 'yarn', 'bun', 'npx', 'pnpx', 'bunx']);
const given = (words: readonly string[]): string[] => words.filter((word) => !word.startsWith('-'));

function sayingOf([program, ...rest]: readonly string[]): { readonly saying: Saying; /** What it is done to; else the command as it stands. */ readonly object?: string } | undefined {
  const name = program!;
  // Asked about itself, it does nothing else.
  if (rest.some((word) => word === '--help' || word === '--version')) return undefined;
  const plain = given(rest);
  const [first, second] = plain;
  if (MANAGERS.has(name)) {
    // `pnpm --filter web run build`: what an option is given is not what is run.
    const at = rest.findIndex((word, n) => !word.startsWith('-') && !['run', 'exec', 'dlx'].includes(word) && !/^(?:--filter|-F|-C|--dir|--prefix|-w|--workspace)$/.test(rest[n - 1] ?? ''));
    const script = at < 0 ? undefined : rest[at];
    if (script === undefined) return name === 'yarn' ? { saying: INSTALLS } : undefined;
    if (/^(?:install|i|ci|add)$/.test(script) && !rest.slice(0, at).includes('run')) return { saying: INSTALLS };
    if (script === 'vite' || script === 'next') return rest[at + 1] === 'build' ? { saying: BUILDS } : undefined;
    const saying = byTool(script, rest.slice(at + 1));
    return saying === undefined ? undefined : { saying };
  }
  if (name === 'git') {
    const at = rest.findIndex((word, n) => !word.startsWith('-') && !['-C', '-c'].includes(rest[n - 1] ?? ''));
    const saying = GIT[rest[at] ?? ''];
    const message = rest[at] === 'commit' ? rest[rest.findIndex((word) => /^(?:-[a-zA-Z]*m|--message)$/.test(word)) + 1 || rest.length] : undefined;
    return saying === undefined ? undefined : { saying, ...(message === undefined ? {} : { object: message }) };
  }
  if (/^(?:cargo|go|dotnet|swift|gradle|gradlew|mvn)$/.test(name)) return first === 'test' ? { saying: TESTS } : first === 'build' || first === 'package' ? { saying: BUILDS } : undefined;
  if (name === 'make') {
    const targets = rest.filter((word, n) => !/^-|=|^\d+$/.test(word) && !/^-[CfIo]$/.test(rest[n - 1] ?? ''));
    const saying = targets.length === 0 || targets[0] === 'all' ? BUILDS : targets.length === 1 ? byName(targets[0]!) : undefined;
    return saying === undefined ? undefined : { saying };
  }
  if (name === 'cmake') return rest.includes('--build') && !rest.some((word) => word === '--target' || word === '-t') ? { saying: BUILDS } : undefined;
  if (name === 'docker' && (first === 'build' || (first === 'buildx' && second === 'build'))) return { saying: BUILDS };
  if (name === 'pip' || name === 'pip3' || name === 'uv') return first === 'install' || first === 'sync' ? { saying: INSTALLS } : undefined;
  if (name === 'vite') return first === 'build' ? { saying: BUILDS } : undefined;
  const tool = byTool(name, rest);
  if (tool !== undefined && !/^(?:test|build|dev|start|serve|preview)/.test(name)) return { saying: tool };
  if (name === 'cat' || name === 'head' || name === 'tail' || name === 'less' || name === 'nl' || name === 'bat') {
    const files = plain.filter((word) => !/^\+?\d+$/.test(word));
    return files.length === 0 || rest.includes('-f') || rest.includes('-F') ? undefined : { saying: READS, object: files.join(' ') };
  }
  // With `-n` alone it prints lines of a file.
  if (name === 'sed') return rest[0] === '-n' && /^[\d,$p;\s]+$/.test(rest[1] ?? '') && rest.length > 2 && !rest.some((word) => /^(?:-i|--in-place)/.test(word)) ? { saying: READS, object: rest.slice(2).join(' ') } : undefined;
  if (name === 'ls' || name === 'tree' || name === 'du') return { saying: LISTS, object: plain.join(' ') };
  if (name === 'find' || name === 'fd') return rest.some((word) => /^-(?:delete|exec|execdir|ok|okdir|fprint.*|fls|x|X)$|^--exec/.test(word)) ? undefined : { saying: LISTS };
  if (name === 'rg' && rest.includes('--files')) return { saying: LISTS, object: plain.join(' ') };
  if (name === 'grep' || name === 'rg' || name === 'ag') return first === undefined || rest.some((word) => word === '-e' || word === '-f') ? undefined : { saying: SEARCHES, object: plain.join('  ') };
  if (name === 'curl' || name === 'wget') {
    const to = plain.findLast((word) => /^(?:https?:\/\/|localhost|127\.)/.test(word));
    const saved = rest.some((word, n) => /^(?:-[a-zA-Z]*O|--remote-name)$/.test(word) || (/^(?:-[a-zA-Z]*o|--output)$/.test(word) && rest[n + 1] !== '/dev/null'));
    return to === undefined ? undefined : { saying: saved || name === 'wget' ? GETS : ASKS, object: to };
  }
  if (name === 'sleep') return first === undefined || !/^\d+(?:\.\d+)?s?$/.test(first) ? undefined : { saying: WAITS, object: `${first.replace(/s$/, '')} s` };
  if ((name === 'node' || name === 'python' || name === 'python3' || name === 'bash' || name === 'sh' || name === 'zsh') && first !== undefined && /\.\w+$/.test(rest[0]!)) return { saying: byName(nameOf(first)) ?? SCRIPT };
  const does = FILES[name];
  return does === undefined || plain.length === 0 ? undefined : { saying: does, object: plain.join(name === 'cp' || name === 'mv' ? ' → ' : ' ') };
}

export interface Plainly {
  /** Undefined: it is run, and that is all that is known of it. */
  readonly saying?: Saying;
  readonly object: string;
  /** The command by itself, without what it was run with: what it is known by where no row says what is done. */
  readonly whole: string;
}

/** Python or Node given on the line itself, or after it: known by the line of it that does something. */
function written(line: string, whole: string): Plainly | undefined {
  const here = /^\s*(?:[\w./-]*\/)?(python3?|node)\s+(?:-\s*)?<<-?\s*(['"]?)(\w+)\2/.exec(line);
  const code = here !== null ? whole.slice(whole.indexOf('\n') + 1).split(new RegExp(`\n\\s*${here[3]!}\\s*(?:\n|$)`))[0]! : undefined;
  if (code === undefined || !whole.includes('\n')) return undefined;
  const name = here![1] === 'node' ? 'Node' : 'Python';
  return { saying: say(`运行 ${name}`, `Running ${name}`, `Ran ${name}`), ...both(telling(code).split('\n')[0]!.trim()) };
}

const both = (line: string): Pick<Plainly, 'object' | 'whole'> => ({ object: line, whole: line });

/** A command as a row says it. */
export function plainly(command: string): Plainly {
  const told = telling(command);
  const line = told.split('\n')[0]!.trim();
  const code = written(line, told);
  if (code !== undefined) return code;
  const one = told.trim().includes('\n') ? undefined : oneOf(line);
  if (one === undefined) return both(line);
  const its = sayingOf(one.words);
  // What is there to write a file does not read as a look.
  if (one.writes && (its === undefined || LOOKS.has(its.saying))) return both(line);
  return its === undefined ? both(one.whole) : { saying: its.saying, object: its.object ?? one.whole, whole: one.whole };
}
