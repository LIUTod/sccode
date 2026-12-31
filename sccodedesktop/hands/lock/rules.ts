/**
 * The person's rules, held against the lock's actions.
 * An allow answers for the person in place of asking; a deny refuses. A command is allowed by how it begins; several
 * joined on a line, only when each has a rule and would run unasked by itself, so nothing rides on another's rule. An
 * allow for this computer is none for a server, nor one for a server for another (`on`). A command is refused wherever
 * the words come in it, in its text or as the shell reads it.
 */

import { dirname, relative, isAbsolute } from 'node:path';

import type { Rule } from '@sccode/home/store';

import type { Action } from './lock.ts';
import { MACHINE } from './looks.ts';
import { isOwn } from './opened.ts';
import { inside, real } from './places.ts';
import { commandsIn, plainly, programOf, type Command, type Dialect } from './reading.ts';
import { holding, holdsKeys } from './secrets.ts';

type Run = Extract<Action, { kind: 'run' }>;

/** What joins commands, or runs one inside another; a line typed in a terminal is entered by `\r` too. */
const CHAINED = /[;&|`\r\n]|\$\(/;

/**
 * Programs that run another command named in their words or handed to them, and builtins that change what a later
 * command of the line is: a line they are joined into is not judged command by command.
 */
const REACHES_FURTHER: ReadonlySet<string> = new Set([
  'sh', 'bash', 'zsh', 'dash', 'ksh', 'ash', 'fish', 'csh', 'tcsh', 'pwsh', 'powershell', 'cmd',
  'eval', 'exec', 'source', '.', 'command', 'builtin', 'coproc', 'noglob', 'nocorrect', 'function', 'repeat',
  'env', 'xargs', 'parallel', 'sudo', 'doas', 'su', 'nohup', 'setsid', 'nice', 'ionice', 'stdbuf', 'unbuffer', 'script', 'time', 'timeout', 'gtimeout', 'caffeinate', 'watch', 'entr', 'chroot',
  'alias', 'unalias', 'export', 'declare', 'typeset', 'local', 'readonly', 'unset', 'set', 'setopt', 'unsetopt', 'shopt', 'emulate', 'hash', 'enable', 'disable', 'trap', 'autoload', 'zmodload', 'bindkey',
]);
/** Options that name a command to run for what a search finds. */
const RUNS_FOR_EACH = /^(?:-exec|-execdir|-ok|-okdir|-x|-X|--exec|--exec-batch)$/;
/** Interpreters: what a pipe hands them may be a program. */
const INTERPRETER = /^(?:python|pypy|node|nodejs|deno|bun|ruby|perl|php|lua|tclsh|osascript|r|rscript|awk|gawk|mawk|make|gmake|ninja|at|batch|crontab)[\d.]*$/;

/**
 * Programs that only pass on what a pipe hands them, as long as they are given no file: which options leave it so
 * (`flags`), which take the next word (`takes`), and how many words more they need (a pattern).
 */
const FILTERS: Readonly<Record<string, { readonly flags: RegExp; readonly takes?: RegExp; readonly words?: number }>> = {
  head: { flags: /^-(?:\d+|[nc][+-]?\d+|q)$/, takes: /^-[nc]$/ },
  tail: { flags: /^-(?:\d+|[nc][+-]?\d+|q)$/, takes: /^-[nc]$/ },
  wc: { flags: /^-[lwmc]+$/ },
  sort: { flags: /^-(?:[bdfginruV]+|k[\d.,]+[bdfginr]*|t.)$/, takes: /^-[kt]$/ },
  uniq: { flags: /^-[cdiu]+$/ },
  cut: { flags: /^-[dfcb].+$/, takes: /^-[dfcb]$/ },
  tr: { flags: /^-[cdsC]+$/, words: 2 },
  cat: { flags: /^-[nbs]+$/ },
  grep: { flags: /^-(?:[EFPiovwcnxhqs]+|[ABCm]\d+)$/, takes: /^-[ABCm]$/, words: 1 },
  egrep: { flags: /^-(?:[iovwcnxhqs]+|[ABCm]\d+)$/, takes: /^-[ABCm]$/, words: 1 },
};

/**
 * A command that does nothing of its own beside the others of its line, so it needs no rule of its own: going to a
 * folder named outright (a command may be started in any folder, `shell.ts`), and passing on what a pipe hands over.
 */
function alongside({ words }: Command, before: Command | undefined): boolean {
  const [program, ...rest] = words;
  if (program === undefined || words.some((word) => word.open || word.pattern)) return false;
  if (program.text === 'cd') return rest.length === 1 && !rest[0]!.text.startsWith('-');
  const filter = Object.hasOwn(FILTERS, program.text) ? FILTERS[program.text] : undefined;
  if (filter === undefined || before?.then !== '|') return false;
  let given = 0;
  for (let at = 0; at < rest.length; at += 1) {
    const { text, bare, tilde } = rest[at]!;
    if (bare && filter.takes?.test(text) === true) at += 1;
    else if (!(bare && filter.flags.test(text))) {
      given += 1;
      // A word that only looks like an option of another kind is one: not known, not vouched for.
      if (tilde || (bare && text.startsWith('-'))) return false;
    }
  }
  return given <= (filter.words ?? 0);
}

/** A wait of a said length, and a word printed: beside other commands they do nothing at all. */
const idles = ({ words: [program, ...rest] }: Command): boolean =>
  program!.bare && !rest.some((word) => word.open) && (program!.text === 'echo' || (program!.text === 'sleep' && rest.length === 1 && /^\d*\.?\d+[smh]?$/.test(rest[0]!.text)));

/**
 * Whether a line only asks things of sccode's library (`sccode call …`, `sccode list …`): the hand behind each call asks
 * by its own rules, and beside the calls stands only what does nothing of its own.
 */
export function onlyCalls(line: string, dialect: Dialect | undefined): boolean {
  const calls = ({ words: [program, does] }: Command): boolean => program!.bare && program!.text === 'sccode' && does?.bare === true && (does.text === 'call' || does.text === 'list');
  const commands = plainly(line, dialect, true) ?? [];
  return commands.some(calls) && commands.every((one, index) => calls(one) || idles(one) || alongside(one, commands[index - 1]));
}

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Whether one path is another, or in it, the two written alike. */
const isIn = (path: string, folder: string): boolean => {
  const to = relative(folder, path);
  return to === '' || (!to.startsWith('..') && !isAbsolute(to));
};

/** Programs that only read or say something: what follows them is a file or a pattern, not a subcommand. */
const ONLY_LOOKS: ReadonlySet<string> = new Set(['ls', 'cat', 'head', 'tail', 'wc', 'grep', 'egrep', 'fgrep', 'rg', 'diff', 'tree', 'stat', 'file', 'du', 'df', 'echo', 'printf', 'which']);

/** Whether a command's output goes to a file: what stands between its words, without the other stream and `/dev/null`. */
function intoFile(line: string, { words }: Command): boolean {
  let between = '';
  let from = 0;
  for (const word of words) {
    between += `${line.slice(from, word.start)} `;
    from = word.end;
  }
  return (between + line.slice(from)).replace(/>&\d|>>?\s*\/dev\/null(?=\s|$)/g, '').includes('>');
}

/** An address's host, lower case; '' when it is not an address. */
function hostOf(url: string): string {
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return '';
  }
}

/**
 * Whether words come one after another in a command of a line, as the shell gives them: whatever the spaces and quotes
 * between them, wherever the program is, and with its options before a subcommand passed over (`git -C web push`).
 */
function names(action: Run, wanted: readonly string[]): boolean {
  if (action.shell === undefined) return false;
  return (commandsIn(action.command, action.shell.dialect) ?? []).some(({ words }) => {
    const texts = words.map(({ text }) => text);
    return texts.some((text, at) => {
      const program = (text.split(/[\\/]/).at(-1) ?? '').replace(/\.exe$/i, '');
      const after = (from: number): boolean => wanted.slice(1).every((word, n) => texts[from + n] === word);
      return (text === wanted[0] || (program === wanted[0] && (at === 0 || wanted.length > 1))) && (after(at + 1) || (HAS_COMMANDS.has(program) && after(past(texts, at + 1))));
    });
  });
}

/** Whether a rule speaks of this action. */
function speaksOf(rule: Rule, action: Action, effect: 'allow' | 'deny'): boolean {
  const kind = rule.allow ?? rule.deny;
  if (kind !== action.kind) return false;
  switch (action.kind) {
    case 'run': {
      const begins = (rule.command ?? '').trim();
      if (rule.on !== undefined && rule.on !== action.on) return false;
      // Allowed, it is by all its commands together (`allowing`).
      return effect === 'deny' && begins !== '' && (names(action, begins.split(/\s+/)) || new RegExp(`(?:^|[\\s;&|(\`])${escape(begins)}(?:\\s|$|[;&|)\`])`).test(action.command.trim()));
    }
    case 'write':
    case 'read': {
      if (rule.path === undefined) return false;
      // Both as the disk has them: a rule may name a folder by a link to it, or in another case. What is not there yet is
      // only known as it is written: where the system usually takes two cases for one, what is refused is refused in both.
      const [path, its] = [real(action.path), real(rule.path)];
      if (!(effect === 'deny' ? inside(path, its) : isIn(path, its))) return false;
      // Leave for files to be written in a folder is not leave for whatever a command runs to write there.
      if (effect === 'allow' && action.kind === 'write' && action.folder === true && rule.opens !== true) return false;
      // Leave given for a folder is not leave for the keys in it: a file that holds some has only a rule of its own.
      return effect === 'deny' || relative(its, path) === '' || !holding(path);
    }
    case 'service': {
      const tool = rule.tool ?? '';
      return action.server !== undefined && (tool === action.server || tool === `${action.server}.${action.tool ?? ''}`);
    }
    case 'type': {
      // A program is known by how it was started; one not known only a rule about them all speaks of.
      const begins = (rule.command ?? '').trim();
      return begins === '' || action.program === begins || action.program?.startsWith(`${begins} `) === true;
    }
    case 'unattended':
    case 'browse':
      return true;
    case 'fetch':
      return rule.host !== undefined && hostOf(action.url) === rule.host;
    default:
      return false;
  }
}

/**
 * Text handed over by a here-document (`"$(cat <<'EOF' … )"`) whose mark is quoted, or in which nothing is filled in, is
 * text and no more; and the name of the branch or commit stood on is one word. A whole word in quotes, neither is an
 * option or a command more: a message or a branch written so leaves a command as plain as any.
 */
const TEXTS: readonly RegExp[] = [
  /^((?:-{0,2}[\w-]+=)?)"\$\(cat <<-?[ \t]*(['"])(\w+)\2\n(?:(?![ \t]*\3\n)[^\n]*\n)*[ \t]*\3\n[ \t]*\)"$/,
  /^((?:-{0,2}[\w-]+=)?)"\$\(cat <<-?[ \t]*(\w+)\n(?:(?![ \t]*\2\n)[^\n$`\\]*\n)*[ \t]*\2\n[ \t]*\)"$/,
  /^((?:-{0,2}[\w-]+=)?)"\$\(git (?:branch --show-current|rev-parse(?: --[\w-]+)* HEAD)\)"$/,
];
function asText(line: string): string {
  if (!line.includes('"$(')) return line;
  // From the last on, so the places of those before stay as they were read.
  const words = (commandsIn(line) ?? []).flatMap((command) => command.words).filter((word) => word.open).sort((a, b) => b.start - a.start);
  return words.reduce((text, { start, end }) => {
    const found = TEXTS.map((one) => one.exec(line.slice(start, end))).find((one) => one !== null);
    return found === undefined ? text : `${text.slice(0, start)}${found![1]!}"text"${text.slice(end)}`;
  }, line);
}

/**
 * The commands of a line, each as a rule is held against it: the line itself when it is one command alone, each of them
 * when they are only joined, without those that do nothing of their own beside them (`alongside`). Undefined when the
 * line does anything else (`plainly`), or one of them alone would not be a command a rule can speak of.
 */
function commandsOf(action: Run): readonly string[] | undefined {
  const line = action.shell?.dialect === 'posix' ? asText(action.command.trim()) : action.command.trim();
  // A process as a file (`<(…)`), a pattern that runs something (zsh), a call in parentheses (PowerShell, fish) is a
  // command more, joined by none of these; a line that cannot be read may have one.
  if (!CHAINED.test(line)) {
    if (action.shell === undefined) return [line];
    if (action.shell.dialect === 'powershell' && /[(){}]/.test(line)) return undefined;
    const [one, ...more] = commandsIn(line, action.shell.dialect) ?? [];
    if (one === undefined || more.length > 0) return undefined;
    // Leave to look at things or say something is not leave to write a file with it (`echo … > src/a.ts`).
    return ONLY_LOOKS.has(one.words[0]!.text) && intoFile(line, one) ? undefined : [line];
  }
  const read = plainly(line, action.shell?.dialect, true);
  if (read === undefined) return undefined;
  const found: string[] = [];
  const whole: string[] = [];
  for (const [index, one] of read.entries()) {
    const { words } = one;
    const program = (words[0]!.text.split(/[\\/]/).at(-1) ?? '').replace(/\.exe$/i, '').toLowerCase();
    if (REACHES_FURTHER.has(program) || words.some((word) => RUNS_FOR_EACH.test(word.text))) return undefined;
    if (read[index - 1]?.then === '|' && INTERPRETER.test(program)) return undefined;
    const command = words.map((word) => line.slice(word.start, word.end)).join(' ');
    if (CHAINED.test(command)) return undefined;
    whole.push(command);
    if (!alongside(one, read[index - 1])) found.push(command);
  }
  return found.length === 0 ? whole : found;
}

const beginsAs = (command: string, rule: Rule): boolean => {
  const begins = (rule.command ?? '').trim();
  return begins !== '' && (command === begins || command.startsWith(`${begins} `));
};

/** The rules about commands that answer for this one: run without the lock, only those that say so. */
const aboutRuns = (rules: readonly Rule[], action: Run): readonly Rule[] => rules.filter((rule) => rule.allow === 'run' && rule.on === action.on && (!action.unconfined || rule.unconfined === true));

/** The rules under which an action is done without asking: one, or for a line of commands each one's. None: it is asked. */
function allowing(rules: readonly Rule[], action: Action): readonly Rule[] {
  if (action.kind !== 'run') return rules.filter((rule) => rule.allow !== undefined && speaksOf(rule, action, 'allow')).slice(0, 1);
  const mine = aboutRuns(rules, action);
  const found = commandsOf(action)?.map((command) => mine.find((rule) => beginsAs(command, rule))) ?? [];
  return found.includes(undefined) ? [] : [...new Set(found as Rule[])];
}

/** The rules that decide this action, and how: a deny before any allow. Undefined when none speaks of it. */
export function ruling(rules: readonly Rule[], action: Action): { readonly rules: readonly Rule[]; readonly effect: 'allow' | 'deny' } | undefined {
  const denied = rules.find((rule) => rule.deny !== undefined && speaksOf(rule, action, 'deny'));
  if (denied !== undefined) return { rules: [denied], effect: 'deny' };
  const allowed = allowing(rules, action);
  return allowed.length === 0 ? undefined : { rules: allowed, effect: 'allow' };
}

/** Programs whose first word is what they do; the rest are known by their name and, when a plain word follows, that. */
const HAS_COMMANDS: ReadonlySet<string> = new Set(['git', 'npm', 'pnpm', 'yarn', 'bun', 'cargo', 'go', 'docker', 'kubectl', 'gh', 'uv', 'poetry', 'dotnet', 'terraform', 'helm', 'brew']);
/** Their options before it that take the next word. */
const TAKES_WORD = /^(?:-[CcFwn]|--(?:filter|prefix|cwd|dir|workspace|context|namespace|git-dir|work-tree))$/;
/** Where the options that begin there end. */
function past(words: readonly string[], from: number): number {
  let at = from;
  while (words[at]?.startsWith('-') === true) at += TAKES_WORD.test(words[at]!) ? 2 : 1;
  return at;
}
/** Programs that run the script they are given; and their options that hand them the code itself. */
const RUNS_SCRIPT = /^(?:sh|bash|zsh|dash|ksh|ash|fish|pwsh|powershell|(?:python|pypy|node|nodejs|deno|bun|ruby|perl|php|lua|tclsh|osascript|rscript)[\d.]*)$/;
const CODE = /^(?:-|-[a-zA-Z]*[ecpC]|--(?:eval|print|command)|-command)$/;
/** Subcommands that run what the next word names. */
const RUNS_NAMED: ReadonlySet<string> = new Set(['run', 'exec', 'x', 'dlx', 'compose']);

/** A program and, when a plain word follows it, that. */
const nameOf = ([head, next]: readonly string[]): string | undefined => (head === undefined || head === '' ? undefined : next !== undefined && /^[a-z][\w-]*$/.test(next) ? `${head} ${next}` : head);

/**
 * How a command is named in a rule: its first word, and the next when it is a subcommand (`git -C web status` and
 * `npm run build` whole). One that runs a script, with the script: a rule for `node` alone would be one for anything.
 * Undefined when it is given code to run, or runs another command (`env`, `xargs`): nothing shorter than itself names it.
 */
function headOf(command: string): string | undefined {
  const words = command.trim().split(/\s+/);
  const [head = '', next] = words;
  // Another machine, whatever is run there: what cannot be taken back is asked about all the same.
  if (head === 'ssh') {
    let at = 1;
    while (words[at]?.startsWith('-') === true) at += /^-[iloPp]$/.test(words[at]!) ? 2 : 1;
    return words[at] === undefined ? undefined : words.slice(0, at + 1).join(' ');
  }
  if (next === undefined || ONLY_LOOKS.has(head)) return nameOf([head]);
  if (HAS_COMMANDS.has(head)) {
    const at = past(words, 1);
    // An option alone (`npm --version`) is what it does. Leave to open a pull request is not leave to merge one.
    return words.slice(0, RUNS_NAMED.has(words[at] ?? '') || (head === 'gh' && words[at] !== 'api') ? past(words, at + 1) + 1 : at + 1).join(' ');
  }
  if (RUNS_SCRIPT.test(head)) {
    let at = 1;
    for (; words[at]?.startsWith('-') === true; at += 1) {
      if (words[at] === '-m') return words.slice(0, at + 2).join(' ');
      if (CODE.test(words[at]!)) return undefined;
    }
    return words.slice(0, at + 1).join(' ');
  }
  const name = nameOf(words);
  return name === head && REACHES_FURTHER.has(head) ? undefined : name;
}

/** Programs about a machine whose name is what they do. */
const DOES_ITSELF = /^(?:su|runuser|pkexec|visudo|pkill|killall|reboot|shutdown|halt|poweroff|mysqld|redis-server|mongod|haproxy|a2(?:en|dis)(?:site|mod)|add-apt-repository|installer|at|batch|(?:user|group)(?:add|del|mod)|(?:add|del)user|passwd|chpasswd|chsh|iptables-restore|modprobe|insmod|rmmod|setenforce|ldconfig|mount|umount|swapon|swapoff|mkswap|lv(?:extend|remove|create)|vgextend|resize2fs|fsck)$/;
/** Those that are told it by an option, or by a word behind something else: what they are given, as far as that. */
const DOES_BY: Readonly<Record<string, RegExp>> = {
  ...Object.fromEntries(['service', 'rc-service', 'invoke-rc.d', 'update-rc.d', 'chkconfig'].map((program) => [program, /^(?:--(?:status-all|list)|[\w@.:-]+ [a-z][\w-]*)(?= |$)/])),
  ...Object.fromEntries(['iptables', 'ip6tables'].map((program) => [program, /^(?:-t \S+ |-w (?:\d+ )?|-[46] )*(?:-[ADIRLFZNXPESC]|--(?:append|delete|insert|replace|list|flush|zero|new-chain|delete-chain|policy|rename-chain|list-rules|check))(?= |$)/])),
  ...Object.fromEntries(['apachectl', 'apache2ctl', 'httpd'].map((program) => [program, /^(?:-k \w+|-[tSvVlLM]|[a-z][\w-]*)(?= |$)/])),
  ...Object.fromEntries(['dpkg', 'rpm', 'pacman', 'fuser', 'pfctl', 'networksetup', 'softwareupdate', 'update-alternatives'].map((program) => [program, /^--?[A-Za-z][\w-]*(?= |$)/])),
  ...Object.fromEntries(['init', 'telinit'].map((program) => [program, /^\w(?= |$)/])),
  kill: /^(?:-[sn] \w+|-\w+)(?= |$)/,
  nginx: /^(?:-[cp] \S+ )*(?:-s \w+|-[tTvV])(?= |$)/,
  crontab: /^(?:-u \S+ )?-[elr]?(?= |$)/,
  sysctl: /^(?:-[wpa]|--(?:write|load|system|all))(?= |$)/,
  'firewall-cmd': /^(?:--(?:permanent|quiet|zone=\S+) )*--(?:add|remove|list|get|set|query|reload|complete-reload|state|runtime-to-permanent)[\w-]*(?:=\S+)?(?= |$)/,
  ifconfig: /^[\w.:-]+ (?:up|down)(?= |$)/,
  pg_ctlcluster: /^\S+ \S+ [a-z]+(?= |$)/,
  // Told in a way of their own, or in what they ask next.
  fdisk: /^-l(?= |$)/,
  parted: /^-l(?= |$)/,
  dscl: /^$/,
  semanage: /^$/,
};
/** Words that only say what of it the next one is about (`docker container rm`, `ip link set`). */
const ABOUT = /^(?:(?:docker|podman|nerdctl) (?:compose|container|image|volume|network|system|builder|buildx|context|service|stack|swarm|node|secret|config|plugin|manifest)|kubectl (?:rollout|config|set|create|auth|certificate)|helm (?:repo|plugin|registry|dependency)|brew services|(?:ip|nmcli) \S+|lxc (?:network|profile|storage|config|image|remote)|ctr \S+|(?:k3s|microk8s|minikube) (?:kubectl|ctr|crictl|docker)|ufw (?:route|app))$/;
/** Options before it that stand alone, and those that take the next word. */
const STANDS_ALONE = /^(?:-[yqv]+|--(?:yes|assume-yes|assumeyes|quiet|verbose|now|user|system|force|no-pager|no-block|no-cache|noconfirm|non-interactive|[\w-]+=\S*))$/;
const TAKES_NEXT = /^(?:-[cfpHDMn]|--(?:file|project-name|project-directory|profile|env-file|context|host|machine|config|configuration|kubeconfig|namespace|root|pgdata))$/;

/**
 * How a command on a server is named in a rule. One about the machine itself, as far as what it does: `service nginx`
 * alone would be leave to stop it, `iptables` alone to drop all it holds. Undefined when no word of it says that.
 */
function headThere(command: string): string | undefined {
  const words = command.trim().split(/\s+/);
  let at = 0;
  if (/^(?:sudo|doas|setsid)$/.test(words[0]!)) for (at = 1; words[at]?.startsWith('-') === true; ) at += /^-[ugUhpCrtTD]$/.test(words[at]!) ? 2 : 1;
  const program = programOf(words[at] ?? '');
  const script = /\/(?:init|rc)\.d\//.test(words[at] ?? '');
  if (script) return /^[a-z][\w-]*$/.test(words[at + 1] ?? '') ? words.slice(0, at + 2).join(' ') : undefined;
  if (!MACHINE.has(program) || DOES_ITSELF.test(program)) return headOf(command);
  if (Object.hasOwn(DOES_BY, program)) {
    const does = DOES_BY[program]!.exec(words.slice(at + 1).join(' '))?.[0];
    return does === undefined || does === '' ? undefined : [...words.slice(0, at + 1), does].join(' ');
  }
  /** The place of the next word that is no option; undefined where one of the options before it is not known here. */
  const next = (from: number): number | undefined => {
    let to = from;
    while (words[to]?.startsWith('-') === true) {
      if (!STANDS_ALONE.test(words[to]!) && !TAKES_NEXT.test(words[to]!)) return undefined;
      to += TAKES_NEXT.test(words[to]!) ? 2 : 1;
    }
    return /^[a-z][\w:-]*$/i.test(words[to] ?? '') ? to : undefined;
  };
  const first = next(at + 1);
  const does = first !== undefined && ABOUT.test(`${program} ${words[first]!}`) ? next(first + 1) : first;
  if (does === undefined) return undefined;
  return words.slice(0, /^(?:run|exec)$/.test(words[does]!) ? past(words, does + 1) + 1 : does + 1).join(' ');
}

/** As many rules as one yes makes: more could not be read at a glance. */
const AT_ONCE = 3;

/**
 * The rules offered when the person says yes "from now on" (or "for this session"): a command's first word, and the
 * next when it is a subcommand, one for each command of a line that has none; the folder a file is written in, or the
 * file alone (`alone`: it is outside the project, where a folder may be the person's whole home); the service's tool. None for what is not asked, and when they, beside those there are (`rules`), would not have answered
 * this very question.
 */
export function offersFor(action: Action, rules: readonly Rule[] = [], alone = false): readonly Rule[] {
  if (action.kind === 'run') {
    const mine = aboutRuns(rules, action);
    const heads = new Set((commandsOf(action) ?? []).filter((command) => !mine.some((rule) => beginsAs(command, rule))).map(action.on === undefined ? headOf : headThere));
    if (heads.has(undefined)) return [];
    const offers = [...heads].map((command): Rule => ({ allow: 'run', command: command!, ...(action.unconfined ? { unconfined: true } : {}), ...(action.on === undefined ? {} : { on: action.on }) }));
    return offers.length <= AT_ONCE && allowing([...rules, ...offers], action).length > 0 ? offers : [];
  }
  const offer = offerOf(action, alone);
  return offer === undefined ? [] : [offer];
}

function offerOf(action: Exclude<Action, Run>, alone: boolean): Rule | undefined {
  switch (action.kind) {
    case 'type': {
      const command = nameOf((action.program ?? '').trim().split(/\s+/));
      return command === undefined ? undefined : { allow: 'type', command };
    }
    case 'read':
      // Asked about only when it holds keys: a yes is for that file, not for its folder.
      return holdsKeys(action.path) ? { allow: 'read', path: action.path } : undefined;
    case 'write':
      // A folder is opened to all that runs: for longer than once only when it is a program's own.
      if (action.folder === true) return isOwn(action.path) ? { allow: 'write', path: action.path, opens: true } : undefined;
      return { allow: 'write', path: alone || holdsKeys(action.path) ? action.path : dirname(action.path) };
    case 'service':
      return action.server === undefined ? undefined : { allow: 'service', tool: action.tool === undefined ? action.server : `${action.server}.${action.tool}` };
    case 'unattended':
      return { allow: 'unattended' };
    case 'browse':
      return { allow: 'browse' };
    case 'fetch': {
      const host = hostOf(action.url);
      return host === '' ? undefined : { allow: 'fetch', host };
    }
    default:
      return undefined;
  }
}

/** A rule in words: what it is about (without whether it allows or refuses). */
export function describeRule(rule: Rule): string {
  switch (rule.allow ?? rule.deny) {
    case 'run':
      return `commands beginning "${rule.command ?? ''}"${rule.unconfined === true ? ', run without the lock' : ''}${rule.on === undefined ? '' : `, on ${rule.on}`}`;
    case 'write':
      return `${rule.opens === true ? 'commands ' : ''}writing in ${rule.path ?? ''}`;
    case 'read':
      return `reading in ${rule.path ?? ''}`;
    case 'service':
      return `the outside service ${rule.tool ?? ''}`;
    case 'unattended':
      return 'setting up work that runs when no one is watching';
    case 'browse':
      return 'acting on web pages';
    case 'type':
      return `typing into ${rule.command ?? 'programs'} in its terminals`;
    case 'fetch':
      return `reading pages on ${rule.host ?? ''}`;
    default:
      return 'nothing it can be about';
  }
}
